// Strawberry — Telegram nativo Rust in-process (M5a).
//
// Espelha bridges/telegram-bot/server.mjs + o dispatch do harness
// (bridges/common/bridge-server.mjs) na mesma forma JSON, para o
// BridgeAdapter stdio do frontend não notar a diferença: é uma thread
// de polling getUpdates dentro do processo principal (0 runtime Node),
// em vez de um processo filho por stdio. Kill-switch: STRAWBERRY_NATIVE=0
// volta ao caminho Node em lib.rs.
//
// Estado só em memória, como o bridge Node: chats vistos em updates,
// últimas 100 mensagens/chat, índice id normalizado -> (chat, msg id).

use std::collections::HashMap;
use std::io::Write as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Local, TimeZone as _};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use reqwest::blocking::multipart::{Form, Part};
use reqwest::blocking::Client;

pub const PROVIDER_ID: &str = "com.strawberry.telegram";
const CAPABILITIES: [&str; 7] = [
    "sendText", "media", "reactions", "reply", "edit", "delete", "groups",
];
const DEFAULT_API_BASE: &str = "https://api.telegram.org";
const SELF_NAME: &str = "Eu";

#[derive(Clone)]
struct ChatRec {
    external_id: String,
    title: String,
    subtitle: String,
    kind: String,
    ts: i64,
    preview: String,
    unread: u32,
}

#[derive(Default)]
pub struct BotState {
    chats: Vec<ChatRec>,
    messages: HashMap<String, Vec<Value>>,
    index: HashMap<String, (String, i64)>,
}

// ---------------------------------------------------------------- helpers JS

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

fn format_attachment_meta(mime: Option<&str>) -> String {
    // formatAttachmentMeta(mimeType, undefined) do normalize.mjs.
    let kind = mime.unwrap_or("ficheiro");
    kind.rsplit('/').next().unwrap_or(kind).to_uppercase()
}

/// String(m.valor ?? "") à maneira do JS, para escalares.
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

fn id_string(v: &Value) -> String {
    as_string(v)
}

/// chat_id JSON como Number(chatId) do Node (NaN -> null no JSON.stringify).
fn chat_id_json(s: &str) -> Value {
    s.parse::<i64>().map(Value::from).unwrap_or(Value::Null)
}

fn full_conv_id(chat_id: &str) -> String {
    format!("{PROVIDER_ID}:{chat_id}")
}

fn author_name(from: Option<&Value>) -> String {
    let Some(from) = from else { return "Telegram".to_string() };
    let joined = [from.get("first_name"), from.get("last_name")]
        .iter()
        .filter_map(|v| v.and_then(|x| x.as_str()))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if !joined.is_empty() {
        return joined;
    }
    from.get("username")
        .and_then(|u| u.as_str())
        .filter(|u| !u.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| "Telegram".to_string())
}

// ------------------------------------------------------------ normalização

fn attachment_of(message: &Value) -> Option<Value> {
    let att = |name: &str, mime: &str, kind: Option<&str>, duration_ms: Option<i64>| {
        let mut o = json!({
            "name": name,
            "meta": format_attachment_meta(Some(mime)),
            "mimeType": mime,
        });
        if let Some(k) = kind {
            o["kind"] = json!(k);
        }
        if let Some(d) = duration_ms {
            o["durationMs"] = json!(d);
        }
        o
    };
    if let Some(doc) = message.get("document") {
        let mime = doc
            .get("mime_type")
            .and_then(|m| m.as_str())
            .unwrap_or("application/octet-stream");
        let name = doc
            .get("file_name")
            .and_then(|n| n.as_str())
            .unwrap_or("documento");
        let kind = if mime.starts_with("audio/") { "audio" } else { "file" };
        return Some(att(name, mime, Some(kind), None));
    }
    if message
        .get("photo")
        .and_then(|p| p.as_array())
        .is_some_and(|a| !a.is_empty())
    {
        return Some(att("Foto", "image/jpeg", Some("image"), None));
    }
    if let Some(video) = message.get("video") {
        let name = video
            .get("file_name")
            .and_then(|n| n.as_str())
            .unwrap_or("vídeo");
        return Some(att(name, "video/mp4", None, None));
    }
    if let Some(voice) = message.get("voice") {
        let mime = voice
            .get("mime_type")
            .and_then(|m| m.as_str())
            .unwrap_or("audio/ogg");
        let dur = voice.get("duration").and_then(|d| d.as_i64()).map(|d| d * 1000);
        return Some(att("Mensagem de voz", mime, Some("voice"), dur));
    }
    if let Some(audio) = message.get("audio") {
        let name = audio
            .get("title")
            .or_else(|| audio.get("file_name"))
            .and_then(|n| n.as_str())
            .unwrap_or("áudio");
        let mime = audio
            .get("mime_type")
            .and_then(|m| m.as_str())
            .unwrap_or("audio/mpeg");
        let dur = audio.get("duration").and_then(|d| d.as_i64()).map(|d| d * 1000);
        return Some(att(name, mime, Some("audio"), dur));
    }
    None
}

fn build_message(
    id: &str,
    conversation_id: &str,
    side: &str,
    author_name: &str,
    text: &str,
    ts: i64,
    edited: bool,
    reply_to: Option<Value>,
    attachments: Option<Value>,
) -> Value {
    let at_label = if side == "out" {
        format!("{} · Delivered", time_label(ts))
    } else {
        format!("{} · Telegram", time_label(ts))
    };
    let mut o = json!({
        "id": id,
        "conversationId": conversation_id,
        "side": side,
        "authorName": author_name,
        "text": text,
        "atLabel": at_label,
        "status": if side == "out" { "delivered" } else { "received" },
    });
    if edited {
        o["edited"] = json!(true);
    }
    if let Some(r) = reply_to {
        o["replyTo"] = r;
    }
    if let Some(a) = attachments {
        o["attachments"] = a;
    }
    o
}

/// (mensagem normalizada, chatId, telegram message_id) — espelha
/// normalizeTelegramMessage do bridge Node.
fn normalize_telegram_message(
    chat_id: &str,
    message: &Value,
    side: &str,
    author: &str,
) -> (Value, i64) {
    let msg_id = message.get("message_id").and_then(|m| m.as_i64()).unwrap_or(0);
    let ts = message
        .get("date")
        .and_then(|d| d.as_i64())
        .unwrap_or_else(|| now_ms() / 1000)
        * 1000;
    let attachment = attachment_of(message);
    let text = message
        .get("text")
        .and_then(|t| t.as_str())
        .or_else(|| message.get("caption").and_then(|c| c.as_str()))
        .map(str::to_string)
        .unwrap_or_else(|| match &attachment {
            Some(a) => format!("[{}]", a.get("name").and_then(|n| n.as_str()).unwrap_or("")),
            None => String::new(),
        });
    let edited = message
        .get("edit_date")
        .and_then(|d| d.as_i64())
        .is_some_and(|d| d != 0);
    let reply_to = message.get("reply_to_message").map(|rm| {
        json!({
            "id": format!("{chat_id}:{}", rm.get("message_id").and_then(|m| m.as_i64()).unwrap_or(0)),
            "author": author_name(rm.get("from")),
            "text": rm.get("text").and_then(|t| t.as_str())
                .or_else(|| rm.get("caption").and_then(|c| c.as_str())).unwrap_or(""),
        })
    });
    let attachments = attachment.map(|a| json!([a]));
    let normalized = build_message(
        &format!("{chat_id}:{msg_id}"),
        &full_conv_id(chat_id),
        side,
        author,
        &text,
        ts,
        edited,
        reply_to,
        attachments,
    );
    (normalized, msg_id)
}

fn build_conversation(c: &ChatRec) -> Value {
    json!({
        "id": format!("{PROVIDER_ID}:{}", c.external_id),
        "providerId": PROVIDER_ID,
        "externalId": c.external_id,
        "platformId": "telegram",
        "platformName": "Telegram",
        "title": c.title,
        "initials": initials_of(&c.title),
        "tone": tone_for(&c.external_id),
        "subtitle": c.subtitle,
        "online": false,
        "kind": c.kind,
        "unread": 0, // a app limpa ao selecionar (paridade com o Node)
        "priority": false,
        "archived": false,
        "groupLabel": group_label_for(c.ts),
        "lastPreview": c.preview,
        "lastAtLabel": last_at_label_for(c.ts),
        "sortKey": c.ts,
        "encryptionNote": "Via Telegram Bot API",
    })
}

/// remember() do Node: regista/atualiza o chat conhecido.
fn remember(st: &mut BotState, chat: &Value, preview: Option<&str>, ts: Option<i64>) {
    let chat_id = chat.get("id").map(id_string).unwrap_or_default();
    if chat_id.is_empty() {
        return;
    }
    let chat_type = chat.get("type").and_then(|t| t.as_str()).unwrap_or("");
    let kind = if matches!(chat_type, "group" | "supergroup" | "channel") {
        "group"
    } else {
        "dm"
    };
    let joined_names = [chat.get("first_name"), chat.get("last_name")]
        .iter()
        .filter_map(|v| v.and_then(|x| x.as_str()))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let username = chat.get("username").and_then(|u| u.as_str()).unwrap_or("");
    let title = chat
        .get("title")
        .and_then(|t| t.as_str())
        .filter(|t| !t.is_empty())
        .map(str::to_string)
        .or_else(|| {
            if joined_names.is_empty() {
                None
            } else {
                Some(joined_names.clone())
            }
        })
        .or_else(|| {
            if username.is_empty() {
                None
            } else {
                Some(username.to_string())
            }
        })
        .unwrap_or_else(|| format!("Chat {chat_id}"));
    let subtitle = if username.is_empty() {
        "Telegram".to_string()
    } else {
        format!("@{username}")
    };

    if let Some(prev) = st.chats.iter_mut().find(|c| c.external_id == chat_id) {
        prev.title = title;
        prev.subtitle = subtitle;
        prev.kind = kind.to_string();
        prev.ts = ts.unwrap_or(prev.ts);
        if let Some(p) = preview {
            prev.preview = p.to_string();
        }
    } else {
        st.chats.push(ChatRec {
            external_id: chat_id,
            title,
            subtitle,
            kind: kind.to_string(),
            ts: ts.unwrap_or_else(now_ms),
            preview: preview.unwrap_or("").to_string(),
            unread: 0,
        });
    }
}

/// pushMessage() do Node (sem broadcast: o poller emite o evento).
fn push_message(st: &mut BotState, normalized: &Value, msg_id: i64) {
    let id = normalized.get("id").and_then(|i| i.as_str()).unwrap_or("").to_string();
    let chat_id = id.split(':').next().unwrap_or("").to_string();
    st.index.insert(id.clone(), (chat_id.clone(), msg_id));
    let list = st.messages.entry(chat_id.clone()).or_default();
    if let Some(existing) = list.iter_mut().find(|m| m.get("id").and_then(|i| i.as_str()) == Some(id.as_str())) {
        *existing = normalized.clone();
    } else {
        list.push(normalized.clone());
    }
    let overflow = list.len().saturating_sub(100);
    if overflow > 0 {
        list.drain(0..overflow);
    }
    let text = normalized.get("text").and_then(|t| t.as_str()).unwrap_or("").to_string();
    let side_in = normalized.get("side").and_then(|s| s.as_str()) == Some("in");
    if let Some(chat) = st.chats.iter_mut().find(|c| c.external_id == chat_id) {
        chat.ts = now_ms();
        chat.preview = text;
        if side_in {
            chat.unread = chat.unread.saturating_add(1);
        }
    }
}

fn find_reply_message_id(st: &BotState, chat_id: &str, reply_to: &Value) -> Option<i64> {
    if let Some(id) = reply_to.get("id").and_then(|i| i.as_str()).filter(|s| !s.is_empty()) {
        if let Some((_, telegram_id)) = st.index.get(id) {
            return Some(*telegram_id);
        }
    }
    let text = reply_to.get("text").map(as_string).unwrap_or_default();
    let author = reply_to.get("author").map(as_string).unwrap_or_default();
    let list = st.messages.get(chat_id)?;
    let found = list.iter().rev().find(|m| {
        m.get("text").map(as_string).unwrap_or_default() == text
            && m.get("authorName").map(as_string).unwrap_or_default() == author
    })?;
    let found_id = found.get("id").and_then(|i| i.as_str())?;
    st.index.get(found_id).map(|(_, telegram_id)| *telegram_id)
}

// ------------------------------------------------------------------- Bot API

fn api_base() -> String {
    std::env::var("TELEGRAM_API_BASE")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_API_BASE.to_string())
        .trim_end_matches('/')
        .to_string()
}

fn require_token() -> Result<String, String> {
    std::env::var("TELEGRAM_BOT_TOKEN")
        .ok()
        .filter(|t| !t.is_empty())
        .ok_or_else(|| {
            "Em falta TELEGRAM_BOT_TOKEN. Cria um bot com o @BotFather no Telegram e exporta o token."
                .to_string()
        })
}

fn http_client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap_or_else(|_| Client::new())
    })
}

fn bot_result(method: &str, status: u16, text: &str) -> Result<Value, String> {
    let data: Value = serde_json::from_str(text).unwrap_or_else(|_| json!({}));
    let ok_false = data.get("ok").and_then(|o| o.as_bool()) == Some(false);
    if !(200..300).contains(&status) || ok_false {
        let desc = data
            .get("description")
            .and_then(|d| d.as_str())
            .map(str::to_string)
            .unwrap_or_else(|| status.to_string());
        return Err(format!("Telegram {method} falhou: {desc}"));
    }
    Ok(data.get("result").cloned().unwrap_or(Value::Null))
}

fn bot_json(client: &Client, token: &str, method: &str, body: &Value) -> Result<Value, String> {
    let url = format!("{}/bot{token}/{method}", api_base());
    let resp = client
        .post(&url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(serde_json::to_string(body).unwrap_or_default())
        .send()
        .map_err(|_| format!("Telegram {method} falhou: erro de rede"))?;
    let status = resp.status().as_u16();
    let text = resp.text().unwrap_or_default();
    bot_result(method, status, &text)
}

fn bot_form(client: &Client, token: &str, method: &str, form: Form) -> Result<Value, String> {
    let url = format!("{}/bot{token}/{method}", api_base());
    let resp = client
        .post(&url)
        .multipart(form)
        .send()
        .map_err(|_| format!("Telegram {method} falhou: erro de rede"))?;
    let status = resp.status().as_u16();
    let text = resp.text().unwrap_or_default();
    bot_result(method, status, &text)
}

fn is_valid_mime(mime: &str) -> bool {
    let Some((top, sub)) = mime.split_once('/') else { return false };
    let token_ok = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "!#$%&'*+-.^_`|~".contains(c))
    };
    token_ok(top) && token_ok(sub)
}

fn file_part(bytes: Vec<u8>, filename: String, mime: &str) -> Part {
    let base = Part::bytes(bytes).file_name(filename.clone());
    if is_valid_mime(mime) {
        base.mime_str(mime)
            .unwrap_or_else(|_| Part::bytes(Vec::new()).file_name(filename))
    } else {
        base
    }
}

/// Decoder base64 do alfabeto standard (espelha Buffer.from(x, "base64")).
fn decode_base64(s: &str) -> Result<Vec<u8>, String> {
    fn val(c: u8) -> Result<u32, String> {
        match c {
            b'A'..=b'Z' => Ok((c - b'A') as u32),
            b'a'..=b'z' => Ok((c - b'a' + 26) as u32),
            b'0'..=b'9' => Ok((c - b'0' + 52) as u32),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err("base64 inválido".to_string()),
        }
    }
    let bytes: Vec<u8> = s.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    for chunk in bytes.chunks(4) {
        let mut vals = [0u32; 4];
        let mut got = 0;
        for (i, &c) in chunk.iter().enumerate() {
            if c == b'=' {
                break;
            }
            vals[i] = val(c)?;
            got += 1;
        }
        if got < 2 {
            return Err("base64 inválido".to_string());
        }
        out.push(((vals[0] << 2) | (vals[1] >> 4)) as u8);
        if got > 2 {
            out.push((((vals[1] & 0xF) << 4) | (vals[2] >> 2)) as u8);
        }
        if got > 3 {
            out.push((((vals[2] & 0x3) << 6) | vals[3]) as u8);
        }
    }
    Ok(out)
}

// ------------------------------------------------------------------- polling

fn log_line(msg: &str) {
    if let Ok(root) = crate::app_data_root() {
        if let Some(mut f) = crate::open_bridge_log(&root, PROVIDER_ID) {
            let _ = writeln!(f, "{msg}");
        }
    }
    eprintln!("{msg}");
}

fn poll_once(
    client: &Client,
    token: &str,
    offset: i64,
    state: &Arc<Mutex<BotState>>,
    pending_events: &mut Vec<Value>,
) -> Result<i64, String> {
    let result = bot_json(
        client,
        token,
        "getUpdates",
        &json!({
            "offset": offset,
            "timeout": 25,
            "allowed_updates": ["message", "edited_message"],
        }),
    )?;
    let mut next_offset = offset;
    let Some(updates) = result.as_array() else {
        return Ok(next_offset);
    };
    for update in updates {
        let update_id = update.get("update_id").and_then(|u| u.as_i64()).unwrap_or(0);
        next_offset = next_offset.max(update_id + 1);
        let is_edit = update.get("edited_message").is_some();
        let Some(tmessage) = update.get("message").or_else(|| update.get("edited_message")) else {
            continue;
        };
        let Some(chat) = tmessage.get("chat") else { continue };
        let chat_id = chat.get("id").map(id_string).unwrap_or_default();
        if chat_id.is_empty() {
            continue;
        }
        let date_ms = tmessage.get("date").and_then(|d| d.as_i64()).map(|d| d * 1000);
        let (normalized, msg_id) =
            normalize_telegram_message(&chat_id, tmessage, "in", &author_name(tmessage.get("from")));
        {
            let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            remember(&mut st, chat, None, date_ms);
            push_message(&mut st, &normalized, msg_id);
        }
        pending_events.push(json!({
            "type": if is_edit { "message.updated" } else { "message.created" },
            "conversationId": chat_id,
            "message": normalized,
        }));
    }
    Ok(next_offset)
}

pub fn poll_loop(app: AppHandle, state: Arc<Mutex<BotState>>, stop: Arc<AtomicBool>) {
    let token = std::env::var("TELEGRAM_BOT_TOKEN").unwrap_or_default();
    if token.trim().is_empty() {
        log_line("[telegram] TELEGRAM_BOT_TOKEN em falta — provider nativo inativo (define o token e volta a ligar).");
        while !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(500));
        }
        return;
    }
    let client = match Client::builder().timeout(Duration::from_secs(40)).build() {
        Ok(c) => c,
        Err(_) => {
            log_line("[telegram] falha a criar cliente HTTP — provider nativo inativo.");
            return;
        }
    };
    let event_name = crate::bridge_event_name(PROVIDER_ID);
    let mut offset: i64 = 0;
    let mut backoff = Duration::from_secs(3);
    while !stop.load(Ordering::SeqCst) {
        let mut events = Vec::new();
        match poll_once(&client, &token, offset, &state, &mut events) {
            Ok(next) => {
                offset = next;
                backoff = Duration::from_secs(3);
                for ev in events {
                    let _ = app.emit(&event_name, ev);
                }
            }
            Err(e) => {
                log_line(&format!("[telegram] getUpdates falhou, a tentar outra vez: {e}"));
                // Espera com interrupção pelo stop.
                let mut slept = Duration::from_millis(0);
                while slept < backoff && !stop.load(Ordering::SeqCst) {
                    std::thread::sleep(Duration::from_millis(250));
                    slept += Duration::from_millis(250);
                }
                backoff = std::cmp::min(backoff * 2, Duration::from_secs(30));
            }
        }
    }
}

// ------------------------------------------------------------------ dispatch

fn send_native(state: &Arc<Mutex<BotState>>, params: &Value) -> Result<Value, String> {
    let chat_id = param_str(params, "conversationId");
    let text = params
        .get("text")
        .map(as_string)
        .unwrap_or_default()
        .trim()
        .to_string();
    let attachments: Vec<Value> = params
        .get("attachments")
        .and_then(|a| a.as_array())
        .cloned()
        .unwrap_or_default();
    if text.is_empty() && attachments.is_empty() {
        return Err("Texto vazio.".to_string());
    }
    let reply_id = match params.get("replyTo") {
        Some(rt) if rt.is_object() => {
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            find_reply_message_id(&st, &chat_id, rt)
        }
        _ => None,
    };
    let token = require_token()?;
    let client = http_client();

    let mut sent: Option<Value> = None;
    if !attachments.is_empty() {
        for (i, att) in attachments.iter().enumerate() {
            let data_b64 = att
                .get("dataBase64")
                .and_then(|d| d.as_str())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    format!(
                        "Anexo \"{}\" sem bytes (dataBase64) — envio de media não suportado para este anexo.",
                        att.get("name").and_then(|n| n.as_str()).unwrap_or("sem nome")
                    )
                })?;
            let buffer = decode_base64(data_b64)
                .map_err(|_| "Anexo com bytes inválidos (dataBase64).".to_string())?;
            let mime = att.get("mimeType").and_then(|m| m.as_str()).unwrap_or("");
            let kind = att.get("kind").and_then(|k| k.as_str()).unwrap_or("");
            let filename = att
                .get("name")
                .and_then(|n| n.as_str())
                .filter(|n| !n.is_empty())
                .unwrap_or("ficheiro")
                .to_string();
            let duration_secs = att
                .get("durationMs")
                .and_then(|d| d.as_f64())
                .filter(|d| *d != 0.0)
                .map(|d| (d / 1000.0).round() as i64);

            let mut form = Form::new().text("chat_id", chat_id.clone());
            if i == 0 && !text.is_empty() {
                form = form.text("caption", text.clone());
            }
            if i == 0 {
                if let Some(rid) = reply_id {
                    form = form.text("reply_parameters", json!({ "message_id": rid }).to_string());
                }
            }
            let (method, field, with_duration) =
                if kind == "image" || mime.starts_with("image/") {
                    ("sendPhoto", "photo", false)
                } else if kind == "voice" {
                    ("sendVoice", "voice", true)
                } else if kind == "audio" || mime.starts_with("audio/") {
                    ("sendAudio", "audio", true)
                } else if mime.starts_with("video/") {
                    ("sendVideo", "video", false)
                } else {
                    ("sendDocument", "document", false)
                };
            if with_duration {
                if let Some(secs) = duration_secs {
                    form = form.text("duration", secs.to_string());
                }
            }
            form = form.part(field, file_part(buffer, filename, mime));
            let sent_one = bot_form(client, &token, method, form)?;
            let (normalized, msg_id) =
                normalize_telegram_message(&chat_id, &sent_one, "out", SELF_NAME);
            {
                let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                push_message(&mut st, &normalized, msg_id);
            }
            sent = Some(sent_one);
        }
    } else {
        let mut body = json!({
            "chat_id": chat_id_json(&chat_id),
            "text": text,
        });
        if let Some(rid) = reply_id {
            body["reply_parameters"] = json!({ "message_id": rid });
        }
        sent = Some(bot_json(client, &token, "sendMessage", &body)?);
    }
    let sent = sent.unwrap_or(Value::Null);

    let remember_preview = if !text.is_empty() {
        text.clone()
    } else {
        sent.get("caption")
            .and_then(|c| c.as_str())
            .unwrap_or("[media]")
            .to_string()
    };
    {
        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        remember(
            &mut st,
            &json!({ "id": chat_id_json(&chat_id), "type": "private" }),
            Some(&remember_preview),
            Some(now_ms()),
        );
    }
    let (normalized, msg_id) = normalize_telegram_message(&chat_id, &sent, "out", SELF_NAME);
    {
        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        push_message(&mut st, &normalized, msg_id);
    }
    Ok(normalized)
}

fn resolve_ref(state: &Arc<Mutex<BotState>>, params: &Value) -> Result<(String, i64), String> {
    let message_id = param_str(params, "messageId");
    let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
    st.index
        .get(&message_id)
        .cloned()
        .ok_or_else(|| "Mensagem desconhecida nesta sessão da bridge.".to_string())
}

/// Despacho síncrono dos métodos do harness para o Telegram nativo.
/// Erros devolvem só a mensagem (o bridge_rpc stdio também perde o código).
pub fn dispatch(state: &Arc<Mutex<BotState>>, method: &str, params: Value) -> Result<Value, String> {
    let params = if params.is_null() { json!({}) } else { params };
    match method {
        "health" => Ok(json!({ "ok": true })),
        "capabilities" => Ok(json!({ "capabilities": CAPABILITIES })),
        "conversations" => {
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            Ok(Value::Array(st.chats.iter().map(build_conversation).collect()))
        }
        "messages" => {
            let conversation_id = param_str(&params, "conversationId");
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            Ok(Value::Array(
                st.messages.get(&conversation_id).cloned().unwrap_or_default(),
            ))
        }
        "send" => send_native(state, &params),
        "edit" => {
            let (chat_id, telegram_id) = resolve_ref(state, &params)?;
            let token = require_token()?;
            bot_json(
                http_client(),
                &token,
                "editMessageText",
                &json!({
                    "chat_id": chat_id_json(&chat_id),
                    "message_id": telegram_id,
                    "text": params.get("text").map(as_string).unwrap_or_default(),
                }),
            )?;
            Ok(json!({ "ok": true }))
        }
        "react" => {
            let (chat_id, telegram_id) = resolve_ref(state, &params)?;
            let token = require_token()?;
            let reaction = params
                .get("reaction")
                .map(as_string)
                .unwrap_or_default();
            let reaction_json = if reaction.is_empty() {
                json!([])
            } else {
                json!([{ "type": "emoji", "emoji": reaction }])
            };
            bot_json(
                http_client(),
                &token,
                "setMessageReaction",
                &json!({
                    "chat_id": chat_id_json(&chat_id),
                    "message_id": telegram_id,
                    "reaction": reaction_json,
                }),
            )?;
            Ok(json!({ "ok": true }))
        }
        "delete" => {
            let (chat_id, telegram_id) = resolve_ref(state, &params)?;
            let token = require_token()?;
            bot_json(
                http_client(),
                &token,
                "deleteMessage",
                &json!({
                    "chat_id": chat_id_json(&chat_id),
                    "message_id": telegram_id,
                }),
            )?;
            Ok(json!({ "ok": true }))
        }
        "search" => Err("search não implementado nesta bridge".to_string()),
        "hide" => Err("hide não implementado nesta bridge".to_string()),
        "getMedia" => Err("media não suportado nesta bridge".to_string()),
        "authStatus" | "authQr" | "authCookie" | "authLogout" => {
            Err("not found: auth".to_string())
        }
        _ => Err(format!("método desconhecido: {method}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state_with_text_message() -> Arc<Mutex<BotState>> {
        let st = Arc::new(Mutex::new(BotState::default()));
        let chat = json!({ "id": 123, "type": "private", "first_name": "Ana" });
        let msg = json!({
            "message_id": 42, "date": 1700000000,
            "from": { "id": 123, "first_name": "Ana" },
            "text": "olá",
        });
        let (normalized, msg_id) = normalize_telegram_message("123", &msg, "in", "Ana");
        let mut lock = st.lock().unwrap();
        remember(&mut lock, &chat, None, Some(1700000000000));
        push_message(&mut lock, &normalized, msg_id);
        drop(lock);
        st
    }

    #[test]
    fn voice_reply_normalizes() {
        let msg = json!({
            "message_id": 42, "date": 1700000000,
            "from": { "id": 123, "first_name": "Ana" },
            "voice": { "duration": 7, "mime_type": "audio/ogg", "file_id": "x" },
            "reply_to_message": {
                "message_id": 41,
                "from": { "first_name": "Bob" },
                "text": "oi",
            },
        });
        let (n, id) = normalize_telegram_message("123", &msg, "in", "Ana");
        assert_eq!(id, 42);
        assert_eq!(n["id"], "123:42");
        assert_eq!(n["conversationId"], "com.strawberry.telegram:123");
        assert_eq!(n["status"], "received");
        assert!(n["atLabel"].as_str().unwrap().ends_with("· Telegram"));
        assert_eq!(n["replyTo"]["id"], "123:41");
        assert_eq!(n["replyTo"]["author"], "Bob");
        let att = &n["attachments"][0];
        assert_eq!(att["kind"], "voice");
        assert_eq!(att["durationMs"], 7000);
        assert_eq!(att["meta"], "OGG");
        assert_eq!(n["text"], "[Mensagem de voz]");
    }

    #[test]
    fn photo_and_video_attachments() {
        let photo = json!({
            "message_id": 1, "date": 1700000000,
            "from": { "first_name": "Ana" },
            "photo": [{ "file_id": "p" }],
        });
        let (n, _) = normalize_telegram_message("9", &photo, "in", "Ana");
        assert_eq!(n["attachments"][0]["kind"], "image");
        assert_eq!(n["attachments"][0]["meta"], "JPEG");

        let video = json!({
            "message_id": 2, "date": 1700000000,
            "from": { "first_name": "Ana" },
            "video": { "file_id": "v" },
        });
        let (n, _) = normalize_telegram_message("9", &video, "in", "Ana");
        assert!(n["attachments"][0].get("kind").is_none());
        assert_eq!(n["attachments"][0]["mimeType"], "video/mp4");
    }

    #[test]
    fn dispatch_conversations_messages_hide_unknown() {
        let st = state_with_text_message();
        let convs = dispatch(&st, "conversations", json!({})).unwrap();
        assert_eq!(convs[0]["title"], "Ana");
        assert_eq!(convs[0]["id"], "com.strawberry.telegram:123");
        assert_eq!(convs[0]["unread"], 0);
        let msgs = dispatch(&st, "messages", json!({ "conversationId": "123" })).unwrap();
        assert_eq!(msgs.as_array().unwrap().len(), 1);
        assert_eq!(msgs[0]["text"], "olá");
        let caps = dispatch(&st, "capabilities", json!({})).unwrap();
        assert!(caps["capabilities"].as_array().unwrap().iter().any(|c| c == "delete"));
        assert_eq!(
            dispatch(&st, "hide", json!({})).unwrap_err(),
            "hide não implementado nesta bridge"
        );
        assert_eq!(
            dispatch(&st, "authStatus", json!({})).unwrap_err(),
            "not found: auth"
        );
        assert_eq!(
            dispatch(&st, "método-xyz", json!({})).unwrap_err(),
            "método desconhecido: método-xyz"
        );
        // edit/delete/react de mensagem desconhecida: 404 do Node, sem rede.
        assert_eq!(
            dispatch(&st, "delete", json!({ "messageId": "123:999" })).unwrap_err(),
            "Mensagem desconhecida nesta sessão da bridge."
        );
    }

    #[test]
    fn base64_roundtrip() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGVsbG8").unwrap(), b"hello");
        assert!(decode_base64("@@@").is_err());
    }
}
