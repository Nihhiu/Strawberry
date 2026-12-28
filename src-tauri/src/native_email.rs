// Strawberry — Email nativo Rust in-process (M5b).
//
// Espelha bridges/email/server.mjs + lib.mjs (IMAPFlow/mailparser/
// nodemailer no Node) na mesma forma JSON do contrato, para o
// BridgeAdapter stdio do frontend não notar a diferença: é uma thread
// de polling IMAP dentro do processo principal (0 runtime Node), em
// vez de um processo filho por stdio. Kill-switch:
// STRAWBERRY_NATIVE=0 volta ao caminho Node em lib.rs.
//
// Estado só em memória, como o bridge Node: conversas por
// correspondente, últimas 100 mensagens/conversa e headers
// (Message-Id/assunto) por mensagem para threading no envio.
//
// Divergência aceite (como Telegram/Matrix): sem configuração IMAP o
// Node sai com exit(1); aqui o poller fica inativo com log no ficheiro
// da bridge e o dispatch continua a responder (health ok).

use std::collections::HashMap;
use std::io::Write as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::net::TcpStream;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Local, TimeZone as _};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

pub const PROVIDER_ID: &str = "com.strawberry.email";
const CAPABILITIES: [&str; 3] = ["sendText", "media", "reply"];
fn self_name(account: &str) -> String {
    account
        .split('@')
        .next()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Eu")
        .to_string()
}

// ------------------------------------------------------------ configuração

#[derive(Clone)]
struct EmailConfig {
    imap_host: String,
    imap_port: u16,
    imap_user: String,
    imap_pass: String,
    box_name: String,
    smtp_host: String,
    smtp_port: u16,
    smtp_secure: bool,
    smtp_user: String,
    smtp_pass: String,
    fetch_limit: u32,
    poll_ms: u64,
}

fn env_str(key: &str) -> String {
    std::env::var(key).unwrap_or_default()
}

fn env_num<T: std::str::FromStr + Default>(key: &str, fallback: T) -> T {
    std::env::var(key)
        .ok()
        .and_then(|v| v.trim().parse::<T>().ok())
        .unwrap_or(fallback)
}

impl EmailConfig {
    fn from_env() -> Self {
        let imap_host = env_str("IMAP_HOST");
        let imap_user = env_str("IMAP_USER");
        let imap_pass = env_str("IMAP_PASS");
        Self {
            smtp_host: {
                let v = env_str("SMTP_HOST");
                if v.is_empty() { imap_host.clone() } else { v }
            },
            smtp_user: {
                let v = env_str("SMTP_USER");
                if v.is_empty() { imap_user.clone() } else { v }
            },
            smtp_pass: {
                let v = env_str("SMTP_PASS");
                if v.is_empty() { imap_pass.clone() } else { v }
            },
            imap_host,
            imap_port: env_num("IMAP_PORT", 993),
            imap_user,
            imap_pass,
            box_name: {
                let v = env_str("IMAP_BOX");
                if v.is_empty() { "INBOX".to_string() } else { v }
            },
            smtp_port: env_num("SMTP_PORT", 587),
            smtp_secure: env_str("SMTP_SECURE") == "true",
            fetch_limit: env_num("EMAIL_FETCH_LIMIT", 30),
            poll_ms: env_num("EMAIL_POLL_MS", 60000),
        }
    }

    fn configured(&self) -> bool {
        !self.imap_host.is_empty() && !self.imap_user.is_empty() && !self.imap_pass.is_empty()
    }
}

// ------------------------------------------------------------ estado

#[derive(Clone)]
struct ConvRec {
    external_id: String,
    title: String,
    ts: i64,
    preview: String,
    unread: u32,
}

#[derive(Clone)]
struct HeaderMeta {
    message_id: Option<String>,
    subject: String,
}

pub struct EmailState {
    cfg: EmailConfig,
    conversations: Vec<ConvRec>,
    messages: HashMap<String, Vec<Value>>,
    headers_by_msg: HashMap<String, HeaderMeta>,
    first_sync_done: bool,
}

impl Default for EmailState {
    fn default() -> Self {
        Self::new()
    }
}

impl EmailState {
    pub fn new() -> Self {
        Self {
            cfg: EmailConfig::from_env(),
            conversations: Vec::new(),
            messages: HashMap::new(),
            headers_by_msg: HashMap::new(),
            first_sync_done: false,
        }
    }
}

// ------------------------------------------------------------ helpers (espelho do normalize.mjs / telegram)

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn tone_for(seed: &str) -> &'static str {
    const TONES: [&str; 5] = ["peach", "berry", "plum", "mint", "sky"];
    let mut h: u32 = 0;
    for b in seed.bytes() {
        h = h.wrapping_mul(31).wrapping_add(b as u32);
    }
    TONES[(h % TONES.len() as u32) as usize]
}

fn initials_of(name: &str) -> String {
    let words: Vec<&str> = name.split_whitespace().collect();
    match words.len() {
        0 => "?".to_string(),
        1 => words[0].chars().take(2).collect::<String>().to_uppercase(),
        _ => {
            let a = words[0].chars().next().unwrap_or('?');
            let b = words[words.len() - 1].chars().next().unwrap_or('?');
            format!("{}{}", a.to_uppercase(), b.to_uppercase())
        }
    }
}

fn local_dt(ts: i64) -> Option<DateTime<Local>> {
    Local.timestamp_millis_opt(ts).single()
}

fn time_label(ts: i64) -> String {
    local_dt(ts)
        .map(|d| d.format("%H:%M").to_string())
        .unwrap_or_else(|| "--:--".to_string())
}

fn group_label_for(ts: i64) -> &'static str {
    let (Some(d), today) = (local_dt(ts), Local::now().date_naive()) else {
        return "Earlier";
    };
    let date = d.date_naive();
    if date >= today {
        "Today"
    } else if date >= today.pred_opt().unwrap_or(today) {
        "Yesterday"
    } else {
        "Earlier"
    }
}

fn last_at_label_for(ts: i64) -> String {
    let today = Local::now().date_naive();
    let Some(d) = local_dt(ts) else {
        return time_label(ts);
    };
    if d.date_naive() >= today {
        return time_label(ts);
    }
    if d.date_naive() >= today.pred_opt().unwrap_or(today) {
        return "Yesterday".to_string();
    }
    let diff_days = (now_ms() - ts) as f64 / 86_400_000.0;
    if diff_days < 7.0 {
        d.format("%a").to_string()
    } else {
        d.format("%d %b").to_string()
    }
}

/// formatAttachmentMeta(contentType, size) do normalize.mjs.
fn format_attachment_meta(mime: Option<&str>, size: u64) -> String {
    let kind = mime
        .unwrap_or("ficheiro")
        .rsplit('/')
        .next()
        .unwrap_or("ficheiro")
        .to_uppercase();
    if size > 0 {
        format!("{kind} · {} KB", (size as f64 / 1024.0).round().max(1.0) as u64)
    } else {
        kind
    }
}

fn as_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        _ => String::new(),
    }
}

fn param_str(params: &Value, key: &str) -> String {
    params.get(key).map(as_string).unwrap_or_default()
}

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn encode_base64(data: &[u8]) -> String {
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(B64[(n >> 18) as usize & 63] as char);
        out.push(B64[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { B64[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { B64[n as usize & 63] as char } else { '=' });
    }
    out
}

fn log_line(msg: &str) {
    if let Ok(root) = crate::app_data_root() {
        if let Some(mut f) = crate::open_bridge_log(&root, PROVIDER_ID) {
            let _ = writeln!(f, "{msg}");
        }
    }
}

// ------------------------------------------------------------ parsing de email (espelho de lib.mjs)

struct ParsedEmail {
    external_id: String,
    title: String,
    side: String,
    seen: bool,
    ts: i64,
    subject: String,
    message_id_header: Option<String>,
    message: Value,
}

fn header_value(mail: &mailparse::ParsedMail, name: &str) -> Option<String> {
    mail.headers
        .iter()
        .find(|h| h.get_key().eq_ignore_ascii_case(name))
        .map(|h| h.get_value().trim().to_string())
}

/// cleanSubject do lib.mjs: remove prefixos (re|fw|enc): repetidos.
fn clean_subject(subject: &str) -> String {
    let mut rest = subject;
    loop {
        let trimmed = rest.trim_start();
        let lower = trimmed.to_ascii_lowercase();
        // índice do ':' inicial do prefixo, se houver (re|fw|enc) + ':'
        let idx = ["re", "fw", "enc"].iter().find_map(|pre| {
            if !lower.starts_with(pre) {
                return None;
            }
            let after = trimmed[pre.len()..].trim_start();
            after.strip_prefix(':').map(|tail| trimmed.len() - tail.len())
        });
        match idx {
            Some(i) => rest = &trimmed[i..],
            None => break,
        }
    }
    rest.trim().to_string()
}

fn thread_subject(subject: &str) -> String {
    let clean = clean_subject(subject);
    if clean.is_empty() {
        "Re: (sem assunto)".to_string()
    } else {
        format!("Re: {clean}")
    }
}

/// bodyText fallback do lib.mjs: texto grosseiro do HTML.
fn strip_html(html: &str) -> String {
    fn remove_block(s: &str, tag: &str) -> String {
        let lower = s.to_ascii_lowercase();
        let open = format!("<{tag}");
        let close = format!("</{tag}");
        let mut out = String::with_capacity(s.len());
        let mut i = 0;
        while i < s.len() {
            if let Some(start) = lower[i..].find(&open) {
                let start = i + start;
                out.push_str(&s[i..start]);
                let Some(gt) = s[start..].find('>') else { break };
                let after_open = start + gt + 1;
                match lower[after_open..].find(&close) {
                    Some(c) => {
                        let cstart = after_open + c;
                        match s[cstart..].find('>') {
                            Some(gt2) => i = cstart + gt2 + 1,
                            None => break,
                        }
                    }
                    None => break,
                }
            } else {
                out.push_str(&s[i..]);
                break;
            }
        }
        out
    }
    let no_style = remove_block(html, "style");
    let no_script = remove_block(&no_style, "script");
    let mut text = String::with_capacity(no_script.len());
    let mut in_tag = false;
    for ch in no_script.chars() {
        match ch {
            '<' => {
                in_tag = true;
                text.push(' ');
            }
            '>' => in_tag = false,
            _ if !in_tag => text.push(ch),
            _ => {}
        }
    }
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_date_ms(value: &str) -> Option<i64> {
    // remove comentário final "(UTC)" etc. e colapsa espaços
    let no_comment = match value.find('(') {
        Some(i) => value[..i].trim(),
        None => value.trim(),
    };
    let collapsed = no_comment.split_whitespace().collect::<Vec<_>>().join(" ");
    if let Ok(dt) = DateTime::parse_from_rfc2822(&collapsed) {
        return Some(dt.timestamp_millis());
    }
    for fmt in [
        "%a, %d %b %Y %H:%M:%S %z",
        "%d %b %Y %H:%M:%S %z",
        "%a, %d %b %Y %H:%M %z",
        "%d %b %Y %H:%M %z",
    ] {
        if let Ok(dt) = DateTime::parse_from_str(&collapsed, fmt) {
            return Some(dt.timestamp_millis());
        }
    }
    None
}

/// ("endereco@x", "Nome") — parser simples de Address headers, com
/// vírgulas dentro de aspas/<> protegidas.
fn parse_address_list(value: &str) -> Vec<(String, String)> {
    let mut boxes: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut in_quote = false;
    let mut in_angle = false;
    let mut prev_backslash = false;
    for ch in value.chars() {
        if prev_backslash {
            cur.push(ch);
            prev_backslash = false;
            continue;
        }
        match ch {
            '\\' if in_quote => {
                prev_backslash = true;
                cur.push(ch);
            }
            '"' => {
                in_quote = !in_quote;
                cur.push(ch);
            }
            '<' if !in_quote => {
                in_angle = true;
                cur.push(ch);
            }
            '>' if !in_quote => {
                in_angle = false;
                cur.push(ch);
            }
            ',' if !in_quote && !in_angle => {
                boxes.push(cur.clone());
                cur.clear();
            }
            _ => cur.push(ch),
        }
    }
    if !cur.trim().is_empty() {
        boxes.push(cur);
    }
    let mut out = Vec::new();
    for b in boxes {
        let b = b.trim();
        if b.is_empty() {
            continue;
        }
        let (name, addr) = if let (Some(lt), Some(gt)) = (b.find('<'), b.find('>')) {
            if lt < gt {
                let mut name = b[..lt].trim().trim_matches('"').to_string();
                name = name.replace("\\\"", "\"").replace("\\\\", "\\");
                (name, b[lt + 1..gt].trim().to_string())
            } else {
                (b.to_string(), b.to_string())
            }
        } else {
            (b.trim_matches('"').to_string(), b.to_string())
        };
        let addr = addr.to_lowercase();
        if addr.is_empty() || !addr.contains('@') {
            continue;
        }
        let name = if name.is_empty() { addr.clone() } else { name };
        out.push((addr, name));
    }
    out
}

fn content_type_of(mail: &mailparse::ParsedMail) -> String {
    header_value(mail, "Content-Type")
        .map(|v| v.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "text/plain".to_string())
}

fn disposition_of(mail: &mailparse::ParsedMail) -> String {
    header_value(mail, "Content-Disposition")
        .map(|v| v.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
        .unwrap_or_default()
}

fn header_param(mail: &mailparse::ParsedMail, header: &str, param: &str) -> Option<String> {
    let value = header_value(mail, header)?;
    for part in value.split(';').skip(1) {
        let part = part.trim();
        if let Some((k, v)) = part.split_once('=') {
            if k.trim().eq_ignore_ascii_case(param) {
                return Some(v.trim().trim_matches('"').to_string());
            }
        }
    }
    None
}

fn collect_leaves<'a>(
    mail: &'a mailparse::ParsedMail<'a>,
    out: &mut Vec<&'a mailparse::ParsedMail<'a>>,
) {
    if mail.subparts.is_empty() {
        out.push(mail);
    } else {
        for s in &mail.subparts {
            collect_leaves(s, out);
        }
    }
}

fn is_attachment(mail: &mailparse::ParsedMail) -> bool {
    let ctype = content_type_of(mail);
    if disposition_of(mail) == "attachment" {
        return true;
    }
    if header_param(mail, "Content-Disposition", "filename").is_some()
        || header_param(mail, "Content-Type", "name").is_some()
    {
        return true;
    }
    !(ctype.is_empty()
        || ctype.starts_with("text/")
        || ctype.starts_with("multipart/")
        || ctype == "message/rfc822")
}

fn build_message_email(
    id: &str,
    external_id: &str,
    side: &str,
    author_name: &str,
    text: &str,
    ts: i64,
    attachments: Option<Value>,
) -> Value {
    let at_label = if side == "out" {
        format!("{} · Delivered", time_label(ts))
    } else {
        format!("{} · Email", time_label(ts))
    };
    let mut o = json!({
        "id": id,
        "conversationId": format!("{PROVIDER_ID}:{external_id}"),
        "side": side,
        "authorName": author_name,
        "text": text,
        "atLabel": at_label,
        "status": if side == "out" { "delivered" } else { "received" },
    });
    if let Some(a) = attachments {
        o["attachments"] = a;
    }
    o
}

/// normalizeEmail do lib.mjs.
fn parse_email(
    bytes: &[u8],
    uid: u32,
    seen: bool,
    account_address: &str,
) -> Option<ParsedEmail> {
    let parsed = mailparse::parse_mail(bytes).ok()?;
    let account = account_address.to_lowercase();

    let from_list = header_value(&parsed, "From")
        .map(|v| parse_address_list(&v))
        .unwrap_or_default();
    let to_list: Vec<(String, String)> = header_value(&parsed, "To")
        .map(|v| parse_address_list(&v))
        .unwrap_or_default();
    let from = from_list.first().cloned();

    // counterpartOf: remetente se não for a conta; senão o primeiro
    // destinatário que não seja a conta; senão o que houver.
    let counterpart = match &from {
        Some(f) if f.0 != account => Some(f.clone()),
        _ => to_list
            .iter()
            .find(|t| t.0 != account)
            .cloned()
            .or_else(|| from.clone())
            .or_else(|| to_list.first().cloned()),
    }?;
    let (external_id, counterpart_name) = counterpart;

    let outgoing = from.as_ref().is_some_and(|f| f.0 == account);
    let side = if outgoing { "out" } else { "in" };
    let ts = header_value(&parsed, "Date")
        .and_then(|d| parse_date_ms(&d))
        .unwrap_or_else(now_ms);
    let subject_raw = header_value(&parsed, "Subject").unwrap_or_default();
    let subject = clean_subject(&subject_raw);
    let message_id_header = header_value(&parsed, "Message-Id").filter(|v| !v.is_empty());

    let mut leaves: Vec<&mailparse::ParsedMail> = Vec::new();
    collect_leaves(&parsed, &mut leaves);

    let text_plain = leaves
        .iter()
        .filter(|m| content_type_of(m) == "text/plain" && !is_attachment(m))
        .map(|m| m.get_body().unwrap_or_default())
        .find(|b| !b.trim().is_empty())
        .unwrap_or_default();
    let text = if !text_plain.trim().is_empty() {
        text_plain.trim().to_string()
    } else {
        let html = leaves
            .iter()
            .filter(|m| content_type_of(m) == "text/html" && !is_attachment(m))
            .map(|m| m.get_body().unwrap_or_default())
            .find(|b| !b.trim().is_empty())
            .unwrap_or_default();
        strip_html(&html)
    };

    let attachments: Vec<Value> = leaves
        .iter()
        .filter(|m| is_attachment(m))
        .map(|m| {
            let name = header_param(m, "Content-Disposition", "filename")
                .or_else(|| header_param(m, "Content-Type", "name"))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "anexo".to_string());
            let body = m.get_body().unwrap_or_default();
            json!({
                "name": name,
                "meta": format_attachment_meta(Some(&content_type_of(m)), body.len() as u64),
            })
        })
        .collect();

    let author = if outgoing {
        self_name(&account)
    } else {
        from.map(|f| f.1).unwrap_or_else(|| counterpart_name.clone())
    };
    let message = build_message_email(
        &format!("email-uid-{uid}"),
        &external_id,
        side,
        &author,
        &text,
        ts,
        if attachments.is_empty() { None } else { Some(Value::Array(attachments)) },
    );
    let title = if counterpart_name != external_id {
        counterpart_name
    } else {
        external_id.clone()
    };

    Some(ParsedEmail {
        external_id,
        title,
        side: side.to_string(),
        seen,
        ts,
        subject,
        message_id_header,
        message,
    })
}

// ------------------------------------------------------------ IMAP fetch + sync (espelho de fetchRecent/syncNow)

fn fetch_recent(cfg: &EmailConfig) -> Result<Vec<ParsedEmail>, String> {
    let stream = TcpStream::connect((cfg.imap_host.as_str(), cfg.imap_port))
        .map_err(|e| e.to_string())?;
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let config = rustls::ClientConfig::builder()
        .with_root_certificates(roots)
        .with_no_client_auth();
    let server_name = rustls::pki_types::ServerName::try_from(cfg.imap_host.clone())
        .map_err(|e| e.to_string())?;
    let conn = rustls::ClientConnection::new(Arc::new(config), server_name)
        .map_err(|e| e.to_string())?;
    let tls_stream = rustls::StreamOwned::new(conn, stream);
    let client = imap::Client::new(tls_stream);
    let mut session = client
        .login(&cfg.imap_user, &cfg.imap_pass)
        .map_err(|(e, _client)| e.to_string())?;
    let mailbox = session.select(&cfg.box_name).map_err(|e| e.to_string())?;
    let mut results = Vec::new();
    if mailbox.exists > 0 {
        let start = mailbox
            .exists
            .saturating_sub(cfg.fetch_limit.saturating_sub(1))
            .max(1);
        let fetches = session
            .fetch(format!("{start}:*"), "UID FLAGS BODY.PEEK[]")
            .map_err(|e| e.to_string())?;
        for f in fetches.iter() {
            let uid = f.uid.unwrap_or(0);
            let seen = f.flags().iter().any(|fl| matches!(fl, imap::types::Flag::Seen));
            if let Some(body) = f.body() {
                let bytes: Vec<u8> = body.to_vec();
                if let Some(p) = parse_email(&bytes, uid, seen, &cfg.imap_user) {
                    results.push(p);
                }
            }
        }
    }
    let _ = session.logout();
    Ok(results)
}

fn sync_now(state: &Arc<Mutex<EmailState>>, app: Option<&AppHandle>) -> Result<(), String> {
    let cfg = {
        let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        st.cfg.clone()
    };
    let items = fetch_recent(&cfg)?;
    let mut new_incoming: Vec<(String, Value)> = Vec::new();
    {
        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        let was_done = st.first_sync_done;
        for item in &items {
            let id = item.message.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let list = st.messages.entry(item.external_id.clone()).or_default();
            let is_new = !list
                .iter()
                .any(|m| m.get("id").and_then(|v| v.as_str()) == Some(id.as_str()));
            if is_new {
                list.push(item.message.clone());
            }
            let len = list.len();
            if len > 100 {
                list.drain(..len - 100);
            }
            st.headers_by_msg.insert(
                id,
                HeaderMeta {
                    message_id: item.message_id_header.clone(),
                    subject: item.subject.clone(),
                },
            );
            let idx = match st.conversations.iter().position(|c| c.external_id == item.external_id) {
                Some(i) => i,
                None => {
                    st.conversations.push(ConvRec {
                        external_id: item.external_id.clone(),
                        title: item.title.clone(),
                        ts: 0,
                        preview: String::new(),
                        unread: 0,
                    });
                    st.conversations.len() - 1
                }
            };
            {
                let conv = &mut st.conversations[idx];
                conv.title = item.title.clone();
                if item.ts >= conv.ts {
                    conv.ts = item.ts;
                    conv.preview = item.message.get("text").and_then(|v| v.as_str()).unwrap_or("").to_string();
                }
                if is_new && !item.seen && item.side == "in" {
                    conv.unread += 1;
                }
            }
            if is_new && item.side == "in" && was_done {
                new_incoming.push((item.external_id.clone(), item.message.clone()));
            }
        }
        st.first_sync_done = true;
    }
    if let Some(app) = app {
        for (external_id, message) in new_incoming {
            let _ = app.emit(
                &crate::bridge_event_name(PROVIDER_ID),
                json!({
                    "type": "message.created",
                    "conversationId": external_id,
                    "message": message,
                }),
            );
        }
    }
    Ok(())
}

fn build_conversation(c: &ConvRec) -> Value {
    let ts = if c.ts == 0 { now_ms() } else { c.ts };
    json!({
        "id": format!("{PROVIDER_ID}:{}", c.external_id),
        "providerId": PROVIDER_ID,
        "externalId": c.external_id,
        "platformId": "email",
        "platformName": "Email",
        "title": c.title,
        "initials": initials_of(&c.title),
        "tone": tone_for(&c.external_id),
        "subtitle": "Email",
        "online": false,
        "kind": "dm",
        "unread": c.unread,
        "priority": false,
        "archived": false,
        "groupLabel": group_label_for(ts),
        "lastPreview": c.preview,
        "lastAtLabel": last_at_label_for(ts),
        "sortKey": ts,
        "encryptionNote": "Via IMAP/SMTP",
    })
}

pub fn poll_loop(app: AppHandle, state: Arc<Mutex<EmailState>>, stop: Arc<AtomicBool>) {
    let configured = {
        match state.lock() {
            Ok(st) => st.cfg.configured(),
            Err(_) => false,
        }
    };
    if !configured {
        log_line("configuração IMAP em falta (IMAP_HOST/IMAP_USER/IMAP_PASS) — poller inativo.");
        while !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(500));
        }
        return;
    }
    let poll_ms = {
        match state.lock() {
            Ok(st) => st.cfg.poll_ms.max(1000),
            Err(_) => 60000,
        }
    };
    loop {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        if let Err(e) = sync_now(&state, Some(&app)) {
            log_line(&format!("polling IMAP falhou: {e}"));
        }
        // dorme poll_ms em fatias, interrompível pelo stop
        let mut slept = 0u64;
        while slept < poll_ms && !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(500));
            slept += 500;
        }
    }
}

// ------------------------------------------------------------ SMTP send (espelho do handler send do Node)

fn sanitize_header(s: &str) -> String {
    s.replace(['\r', '\n'], " ")
}

fn encode_header_word(s: &str) -> String {
    let clean = sanitize_header(s);
    if clean.is_ascii() && clean.chars().all(|c| !c.is_control()) {
        clean
    } else {
        format!("=?UTF-8?B?{}?=", encode_base64(clean.as_bytes()))
    }
}

fn smtp_send(
    cfg: &EmailConfig,
    to: &str,
    subject: &str,
    text: &str,
    in_reply_to: &Option<String>,
    message_id: &str,
) -> Result<(), String> {
    use lettre::address::{Address, Envelope};
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{SmtpTransport, Transport as _};

    let to_clean = sanitize_header(to);
    let from_addr: Address = cfg
        .imap_user
        .parse()
        .map_err(|e| format!("SMTP falhou: {e}"))?;
    let to_addr: Address = to_clean
        .parse()
        .map_err(|e| format!("SMTP falhou: {e}"))?;
    let envelope = Envelope::new(Some(from_addr), vec![to_addr])
        .map_err(|e| format!("SMTP falhou: {e}"))?;

    let body_b64 = encode_base64(text.as_bytes());
    let mut body_wrapped = String::new();
    let mut i = 0;
    while i < body_b64.len() {
        let end = (i + 76).min(body_b64.len());
        body_wrapped.push_str(&body_b64[i..end]);
        body_wrapped.push_str("\r\n");
        i = end;
    }

    let mut raw = String::new();
    raw.push_str(&format!("From: {} <{}>\r\n", sanitize_header(&self_name(&cfg.imap_user)), sanitize_header(&cfg.imap_user)));
    raw.push_str(&format!("To: {to_clean}\r\n"));
    raw.push_str(&format!("Subject: {}\r\n", encode_header_word(subject)));
    if let Some(irt) = in_reply_to {
        let v = sanitize_header(irt);
        raw.push_str(&format!("In-Reply-To: {v}\r\n"));
        raw.push_str(&format!("References: {v}\r\n"));
    }
    raw.push_str(&format!("Message-ID: {}\r\n", sanitize_header(message_id)));
    raw.push_str("MIME-Version: 1.0\r\n");
    raw.push_str("Content-Type: text/plain; charset=utf-8\r\n");
    raw.push_str("Content-Transfer-Encoding: base64\r\n");
    raw.push_str("\r\n");
    raw.push_str(&body_wrapped);

    let builder = if cfg.smtp_secure {
        SmtpTransport::relay(&cfg.smtp_host).map_err(|e| format!("SMTP falhou: {e}"))?
    } else {
        SmtpTransport::starttls_relay(&cfg.smtp_host).map_err(|e| format!("SMTP falhou: {e}"))?
    };
    let builder = builder.port(cfg.smtp_port);
    let builder = if cfg.smtp_user.is_empty() {
        builder
    } else {
        builder.credentials(Credentials::new(cfg.smtp_user.clone(), cfg.smtp_pass.clone()))
    };
    let transport = builder.build();
    transport
        .send_raw(&envelope, raw.as_bytes())
        .map_err(|e| format!("SMTP falhou: {e}"))?;
    Ok(())
}

fn send_native(state: &Arc<Mutex<EmailState>>, params: &Value) -> Result<Value, String> {
    let to = param_str(params, "conversationId").trim().to_string();
    let text = param_str(params, "text").trim().to_string();
    if to.is_empty() || text.is_empty() {
        return Err("Destinatário ou texto vazio.".to_string());
    }

    // Threading do Node: pelo texto/autor do replyTo (não usa o id aqui).
    let (cfg, meta) = {
        let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        let meta = params.get("replyTo").and_then(|rt| {
            if !rt.is_object() {
                return None;
            }
            let rt_text = rt.get("text").map(as_string).unwrap_or_default();
            let rt_author = rt.get("author").map(as_string).unwrap_or_default();
            let list = st.messages.get(&to)?;
            let target = list
                .iter()
                .rev()
                .find(|m| {
                    m.get("text").and_then(|v| v.as_str()).unwrap_or("") == rt_text
                        && m.get("authorName").and_then(|v| v.as_str()).unwrap_or("") == rt_author
                })?;
            let tid = target.get("id").and_then(|v| v.as_str())?;
            st.headers_by_msg.get(tid).cloned()
        });
        (st.cfg.clone(), meta)
    };

    let mut subject = "Strawberry".to_string();
    let mut in_reply_to: Option<String> = None;
    if let Some(meta) = &meta {
        if !meta.subject.is_empty() {
            subject = thread_subject(&meta.subject);
        }
        in_reply_to = meta.message_id.clone();
    }

    let now = now_ms();
    let message_id = format!("<strawberry-{now}@strawberry.local>");
    smtp_send(&cfg, &to, &subject, &text, &in_reply_to, &message_id)?;

    let mut message = build_message_email(
        &format!("email-out-{now}"),
        &to,
        "out",
        &self_name(&cfg.imap_user),
        &text,
        now,
        None,
    );
    if let Some(rt) = params.get("replyTo") {
        if rt.is_object() {
            message["replyTo"] = rt.clone();
        }
    }

    {
        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        st.headers_by_msg.insert(
            message.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            HeaderMeta {
                message_id: Some(message_id),
                subject: subject.clone(),
            },
        );
        let list = st.messages.entry(to.clone()).or_default();
        list.push(message.clone());
        let len = list.len();
        if len > 100 {
            list.drain(..len - 100);
        }
        match st.conversations.iter().position(|c| c.external_id == to) {
            Some(i) => {
                st.conversations[i].ts = now;
                st.conversations[i].preview = text.clone();
            }
            None => {
                st.conversations.push(ConvRec {
                    external_id: to.clone(),
                    title: to.clone(),
                    ts: now,
                    preview: text.clone(),
                    unread: 0,
                });
            }
        }
    }
    Ok(message)
}

// ------------------------------------------------------------ dispatch (mesmos métodos do harness)

pub fn dispatch(state: &Arc<Mutex<EmailState>>, method: &str, params: Value) -> Result<Value, String> {
    let params = if params.is_null() { json!({}) } else { params };
    match method {
        "health" => Ok(json!({ "ok": true })),
        "capabilities" => Ok(json!({ "capabilities": CAPABILITIES })),
        "conversations" => {
            let host = {
                let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                st.cfg.imap_host.clone()
            };
            sync_now(state, None).map_err(|e| format!("IMAP inacessível ({host}): {e}"))?;
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            Ok(Value::Array(st.conversations.iter().map(build_conversation).collect()))
        }
        "messages" => {
            let external_id = param_str(&params, "conversationId");
            let has = {
                let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                st.messages.contains_key(&external_id)
            };
            if !has {
                let _ = sync_now(state, None);
            }
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            Ok(Value::Array(
                st.messages.get(&external_id).cloned().unwrap_or_default(),
            ))
        }
        "send" => send_native(state, &params),
        "edit" => Err("Email não suporta editar mensagens enviadas.".to_string()),
        "react" => Err("Email não suporta reações.".to_string()),
        "delete" => Err("delete não implementado nesta bridge".to_string()),
        "search" => Err("search não implementado nesta bridge".to_string()),
        "hide" => Err("hide não implementado nesta bridge".to_string()),
        "getMedia" => Err("media não suportado nesta bridge".to_string()),
        "authStatus" | "authQr" | "authCookie" | "authLogout" => {
            Err("not found: auth".to_string())
        }
        _ => Err(format!("método desconhecido: {method}")),
    }
}

// ------------------------------------------------------------ testes

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> Arc<Mutex<EmailState>> {
        Arc::new(Mutex::new(EmailState::new()))
    }

    const INCOMING: &str = "From: João Silva <joao@exemplo.pt>\r\n\
To: maria@exemplo.pt\r\n\
Subject: Re: Almoço\r\n\
Date: Mon, 15 Dec 2025 10:30:00 +0000\r\n\
Message-ID: <abc123@exemplo.pt>\r\n\
Content-Type: text/plain; charset=utf-8\r\n\
\r\n\
Olá Maria,\r\nvemos-nos às 12h.\r\n";

    #[test]
    fn clean_and_thread_subject() {
        // paridade com o regex do Node: "Fwd:" não casa (re|fw|enc)\s*:
        assert_eq!(clean_subject("Re: Fwd:  Olá "), "Fwd:  Olá");
        assert_eq!(clean_subject("Re: Re: Olá"), "Olá");
        assert_eq!(clean_subject("Re:Re: x"), "x");
        assert_eq!(clean_subject("sem prefixo"), "sem prefixo");
        assert_eq!(clean_subject(""), "");
        assert_eq!(thread_subject("Almoço"), "Re: Almoço");
        assert_eq!(thread_subject(""), "Re: (sem assunto)");
        assert_eq!(thread_subject("Re: Almoço"), "Re: Almoço");
    }

    #[test]
    fn parse_incoming_email() {
        let p = parse_email(INCOMING.as_bytes(), 7, false, "maria@exemplo.pt").unwrap();
        assert_eq!(p.external_id, "joao@exemplo.pt");
        assert_eq!(p.title, "João Silva");
        assert_eq!(p.side, "in");
        assert!(!p.seen);
        assert_eq!(p.subject, "Almoço");
        assert_eq!(p.message_id_header.as_deref(), Some("<abc123@exemplo.pt>"));
        assert_eq!(p.message["id"], "email-uid-7");
        assert_eq!(p.message["side"], "in");
        assert_eq!(p.message["authorName"], "João Silva");
        assert_eq!(p.message["status"], "received");
        assert!(p.message["text"].as_str().unwrap().contains("vemos-nos"));
        assert_eq!(p.message["conversationId"], "com.strawberry.email:joao@exemplo.pt");
    }

    #[test]
    fn parse_outgoing_email() {
        let raw = "From: maria@exemplo.pt\r\n\
To: João <joao@exemplo.pt>\r\n\
Subject: Olá\r\n\
Content-Type: text/plain; charset=utf-8\r\n\
\r\n\
Resposta enviada.\r\n";
        let p = parse_email(raw.as_bytes(), 9, true, "maria@exemplo.pt").unwrap();
        assert_eq!(p.side, "out");
        assert_eq!(p.external_id, "joao@exemplo.pt");
        assert_eq!(p.message["authorName"], "maria");
        assert_eq!(p.message["status"], "delivered");
    }

    #[test]
    fn html_fallback_and_attachment() {
        let raw = "From: ana@exemplo.pt\r\n\
To: maria@exemplo.pt\r\n\
Subject: Doc\r\n\
MIME-Version: 1.0\r\n\
Content-Type: multipart/mixed; boundary=\"B\"\r\n\
\r\n\
--B\r\n\
Content-Type: text/html; charset=utf-8\r\n\
\r\n\
<style>.x{color:red}</style><p>Olá <b>mundo</b></p>\r\n\
--B\r\n\
Content-Type: image/png; name=\"foto.png\"\r\n\
Content-Disposition: attachment; filename=\"foto.png\"\r\n\
Content-Transfer-Encoding: base64\r\n\
\r\n\
aGVsbG8=\r\n\
--B--\r\n";
        let p = parse_email(raw.as_bytes(), 3, true, "maria@exemplo.pt").unwrap();
        assert_eq!(p.message["text"], "Olá mundo");
        let atts = p.message["attachments"].as_array().unwrap();
        assert_eq!(atts.len(), 1);
        assert_eq!(atts[0]["name"], "foto.png");
        assert!(atts[0]["meta"].as_str().unwrap().starts_with("PNG"), "meta={}", atts[0]["meta"]);
    }

    #[test]
    fn dispatch_honest_errors() {
        let st = state();
        assert_eq!(
            dispatch(&st, "edit", json!({})).unwrap_err(),
            "Email não suporta editar mensagens enviadas."
        );
        assert_eq!(dispatch(&st, "react", json!({})).unwrap_err(), "Email não suporta reações.");
        assert_eq!(
            dispatch(&st, "delete", json!({})).unwrap_err(),
            "delete não implementado nesta bridge"
        );
        assert_eq!(
            dispatch(&st, "hide", json!({})).unwrap_err(),
            "hide não implementado nesta bridge"
        );
        assert_eq!(
            dispatch(&st, "getMedia", json!({})).unwrap_err(),
            "media não suportado nesta bridge"
        );
        assert_eq!(dispatch(&st, "authStatus", json!({})).unwrap_err(), "not found: auth");
        assert_eq!(
            dispatch(&st, "método-xyz", json!({})).unwrap_err(),
            "método desconhecido: método-xyz"
        );
        assert_eq!(dispatch(&st, "health", json!({})).unwrap(), json!({ "ok": true }));
    }

    #[test]
    fn send_validation_without_network() {
        let st = state();
        assert_eq!(
            dispatch(&st, "send", json!({"conversationId": "", "text": "oi"})).unwrap_err(),
            "Destinatário ou texto vazio."
        );
        assert_eq!(
            dispatch(&st, "send", json!({"conversationId": "a@b.pt", "text": "  "})).unwrap_err(),
            "Destinatário ou texto vazio."
        );
    }

    #[test]
    fn base64_encode_known_values() {
        assert_eq!(encode_base64(b"hello"), "aGVsbG8=");
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
    }

    #[test]
    fn date_parsing() {
        let ms = parse_date_ms("Mon, 15 Dec 2025 10:30:00 +0000").unwrap();
        assert_eq!(ms, 1765794600000);
        assert!(parse_date_ms("Mon, 15 Dec 2025 10:30:00 +0000 (UTC)").is_some());
        assert!(parse_date_ms("lixo").is_none());
    }
}
