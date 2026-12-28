// Strawberry — Matrix nativo Rust in-process (M5b).
//
// Espelha bridges/matrix/server.mjs + o dispatch do harness
// (bridges/common/bridge-server.mjs) na mesma forma JSON, para o
// BridgeAdapter stdio do frontend não notar a diferença: é uma thread
// de long-poll /sync dentro do processo principal (0 runtime Node),
// em vez de um processo filho por stdio. Kill-switch:
// STRAWBERRY_NATIVE=0 volta ao caminho Node em lib.rs.
//
// Estado só em memória, como o bridge Node: salas vistas no sync,
// últimas 100 mensagens/sala, índice id normalizado -> (sala, event id),
// token de sync. O token de acesso pode vir de MATRIX_ACCESS_TOKEN ou
// ser obtido por login com MATRIX_PASSWORD (como no Node).

use std::collections::HashMap;
use std::io::Write as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Local, TimeZone as _};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

use reqwest::blocking::Client;

pub const PROVIDER_ID: &str = "com.strawberry.matrix";
const CAPABILITIES: [&str; 9] = [
    "sendText", "media", "reactions", "reply", "edit", "delete", "typing", "readReceipts", "groups",
];
const DEFAULT_HOMESERVER: &str = "https://matrix.org";

#[derive(Clone)]
struct RoomRec {
    room_id: String,
    name: String,
    kind: String,
    ts: i64,
    preview: String,
    unread: u32,
    members: HashMap<String, String>,
}

pub struct MatrixState {
    homeserver: String,
    user_id: String,
    access_token: String,
    rooms: Vec<RoomRec>,
    messages: HashMap<String, Vec<Value>>,
    index: HashMap<String, (String, String)>,
    sync_token: Option<String>,
    txn_seq: u64,
}

impl Default for MatrixState {
    fn default() -> Self {
        Self::new()
    }
}

impl MatrixState {
    pub fn new() -> Self {
        let homeserver = std::env::var("MATRIX_HOMESERVER_URL")
            .ok()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| DEFAULT_HOMESERVER.to_string())
            .trim_end_matches('/')
            .to_string();
        Self {
            homeserver,
            user_id: std::env::var("MATRIX_USER_ID").unwrap_or_default(),
            access_token: std::env::var("MATRIX_ACCESS_TOKEN").unwrap_or_default(),
            rooms: Vec::new(),
            messages: HashMap::new(),
            index: HashMap::new(),
            sync_token: None,
            txn_seq: 0,
        }
    }

    fn txn_id(&mut self, prefix: &str) -> String {
        self.txn_seq += 1;
        format!("{prefix}-{}-{}", now_ms(), self.txn_seq)
    }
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

/// formatAttachmentMeta(mime, size) do normalize.mjs.
fn format_attachment_meta(mime: Option<&str>, size: Option<i64>) -> String {
    let kind = mime
        .unwrap_or("ficheiro")
        .rsplit('/')
        .next()
        .unwrap_or("ficheiro")
        .to_uppercase();
    match size {
        Some(s) if s != 0 => format!("{kind} · {} KB", (s as f64 / 1024.0).round().max(1.0) as i64),
        _ => kind,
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

fn full_room_id(room_id: &str) -> String {
    format!("{PROVIDER_ID}:{room_id}")
}

/// encodeURIComponent do JS (conjunto não reservado: A-Za-z0-9 - _ . ! ~ * ' ( )).
fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        let c = b as char;
        if c.is_ascii_alphanumeric()
            || matches!(c, '-' | '_' | '.' | '!' | '~' | '*' | '\'' | '(' | ')')
        {
            out.push(c);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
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

fn log_line(msg: &str) {
    if let Ok(root) = crate::app_data_root() {
        if let Some(mut f) = crate::open_bridge_log(&root, PROVIDER_ID) {
            let _ = writeln!(f, "{msg}");
        }
    }
    eprintln!("{msg}");
}

// ------------------------------------------------------------ normalização

fn ensure_room(st: &mut MatrixState, room_id: &str) -> usize {
    if let Some(i) = st.rooms.iter().position(|r| r.room_id == room_id) {
        return i;
    }
    st.rooms.push(RoomRec {
        room_id: room_id.to_string(),
        name: room_id.to_string(),
        kind: "dm".to_string(),
        ts: now_ms(),
        preview: String::new(),
        unread: 0,
        members: HashMap::new(),
    });
    st.rooms.len() - 1
}

fn display_name(st: &MatrixState, room_idx: usize, user_id: &str) -> String {
    if let Some(name) = st.rooms[room_idx].members.get(user_id) {
        let name = name.trim();
        if !name.is_empty() && name != "Marina Silva" {
            return name.to_string();
        }
    }
    if user_id == st.user_id {
        return "Eu".to_string();
    }
    let first = user_id.split(':').next().unwrap_or(user_id);
    first.strip_prefix('@').unwrap_or(first).to_string()
}

fn self_display_name(st: &MatrixState, room_id: &str) -> String {
    st.rooms
        .iter()
        .find(|r| r.room_id == room_id)
        .and_then(|r| r.members.get(&st.user_id))
        .map(|n| n.trim())
        .filter(|n| !n.is_empty() && *n != "Marina Silva")
        .unwrap_or("Eu")
        .to_string()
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
        format!("{} · Matrix", time_label(ts))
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

fn attachment_of(content: &Value) -> Option<Value> {
    let msgtype = content.get("msgtype").and_then(|m| m.as_str()).unwrap_or("");
    let name: Option<String> = content
        .get("filename")
        .and_then(|f| f.as_str())
        .map(str::to_string)
        .or_else(|| match msgtype {
            "m.image" => Some("imagem".to_string()),
            "m.video" => Some("vídeo".to_string()),
            "m.audio" => Some("áudio".to_string()),
            "m.file" => Some("ficheiro".to_string()),
            _ => None,
        });
    let name = name?;
    let info = content.get("info");
    let mime = info
        .and_then(|i| i.get("mimetype"))
        .and_then(|m| m.as_str());
    let size = info.and_then(|i| i.get("size")).and_then(|s| s.as_i64());
    let duration = info
        .and_then(|i| i.get("duration"))
        .and_then(|d| d.as_i64());
    let kind = if msgtype == "m.image" || mime.is_some_and(|m| m.starts_with("image/")) {
        "image"
    } else if msgtype == "m.audio" || mime.is_some_and(|m| m.starts_with("audio/")) {
        "audio"
    } else {
        "file"
    };
    let mut o = json!({
        "name": name,
        "meta": format_attachment_meta(mime, size),
        "kind": kind,
    });
    if let Some(m) = mime {
        o["mimeType"] = json!(m);
    }
    if let Some(s) = size {
        o["sizeBytes"] = json!(s);
    }
    if let Some(d) = duration {
        o["durationMs"] = json!(d);
    }
    Some(o)
}

fn find_reply(st: &MatrixState, room_id: &str, event_id: &str) -> Option<Value> {
    let target_id = format!("{room_id}:{event_id}");
    let target = st
        .messages
        .get(room_id)?
        .iter()
        .find(|m| m.get("id").and_then(|i| i.as_str()) == Some(target_id.as_str()))?;
    Some(json!({
        "id": target_id,
        "author": target.get("authorName").map(as_string).unwrap_or_default(),
        "text": target.get("text").map(as_string).unwrap_or_default(),
    }))
}

/// normalizeEvent do Node (com roomState a criar a sala se faltar).
fn normalize_event(st: &mut MatrixState, room_id: &str, event: &Value) -> Value {
    let room_idx = ensure_room(st, room_id);
    let empty = json!({});
    let content = event.get("content").unwrap_or(&empty);
    let ts = event
        .get("origin_server_ts")
        .and_then(|t| t.as_i64())
        .unwrap_or_else(now_ms);
    let relates = content.get("m.relates_to");
    let rel_type = relates
        .and_then(|r| r.get("rel_type"))
        .and_then(|t| t.as_str())
        .unwrap_or("");
    let is_replace = rel_type == "m.replace";
    let replacement = relates
        .and_then(|r| r.get("m.new_content"))
        .filter(|_| is_replace);
    let body_src = replacement.unwrap_or(content);
    let body = body_src
        .get("body")
        .and_then(|b| b.as_str())
        .or_else(|| content.get("body").and_then(|b| b.as_str()))
        .unwrap_or("");
    let attachment = attachment_of(body_src);
    let sender = event.get("sender").map(as_string).unwrap_or_default();
    let side = if sender == st.user_id { "out" } else { "in" };
    let author = display_name(st, room_idx, &sender);
    // String(body).replace(/^\*\s*/, ""): remove um '*' inicial + espaços.
    let text_raw = body.strip_prefix('*').map(|rest| rest.trim_start()).unwrap_or(body);
    let reply_to = if rel_type == "m.in_reply_to" {
        relates
            .and_then(|r| r.get("m.in_reply_to"))
            .and_then(|x| x.get("event_id"))
            .and_then(|e| e.as_str())
            .and_then(|eid| find_reply(st, room_id, eid))
    } else {
        None
    };
    let own_event_id = event.get("event_id").map(as_string).unwrap_or_default();
    let norm_id = if is_replace {
        let orig = relates
            .and_then(|r| r.get("event_id"))
            .map(as_string)
            .unwrap_or_default();
        format!("{room_id}:{orig}")
    } else {
        format!("{room_id}:{own_event_id}")
    };
    if !is_replace {
        st.index
            .insert(norm_id.clone(), (room_id.to_string(), own_event_id));
    }
    let attachments = attachment.map(|a| json!([a]));
    build_message(
        &norm_id,
        &full_room_id(room_id),
        side,
        &author,
        text_raw,
        ts,
        is_replace,
        reply_to,
        attachments,
    )
}

/// ingest() do Node (sem broadcast: o poller emite os eventos recolhidos).
fn ingest(
    st: &mut MatrixState,
    room_id: &str,
    normalized: &Value,
    is_new_event: bool,
    events_out: &mut Vec<Value>,
) {
    let id = normalized.get("id").map(as_string).unwrap_or_default();
    let side_in = normalized.get("side").and_then(|s| s.as_str()) == Some("in");
    let text = normalized.get("text").map(as_string).unwrap_or_default();
    let is_update = {
        let list = st.messages.entry(room_id.to_string()).or_default();
        if let Some(existing) = list
            .iter_mut()
            .find(|m| m.get("id").and_then(|i| i.as_str()) == Some(id.as_str()))
        {
            *existing = normalized.clone();
            true
        } else {
            list.push(normalized.clone());
            false
        }
    };
    {
        let list = st.messages.get_mut(room_id).expect("lista da sala");
        let overflow = list.len().saturating_sub(100);
        if overflow > 0 {
            list.drain(0..overflow);
        }
    }
    let room_idx = ensure_room(st, room_id);
    st.rooms[room_idx].preview = text;
    st.rooms[room_idx].ts = now_ms();
    if is_new_event && !is_update && side_in {
        st.rooms[room_idx].unread = st.rooms[room_idx].unread.saturating_add(1);
    }
    if is_new_event && side_in {
        events_out.push(json!({
            "type": if is_update { "message.updated" } else { "message.created" },
            "conversationId": room_id,
            "message": normalized,
        }));
    }
}

/// applySyncState() do Node.
fn apply_sync_state(st: &mut MatrixState, room_id: &str, joined: &Value) {
    let room_idx = ensure_room(st, room_id);
    if let Some(events) = joined
        .get("state")
        .and_then(|s| s.get("events"))
        .and_then(|e| e.as_array())
    {
        for ev in events {
            let ty = ev.get("type").and_then(|t| t.as_str()).unwrap_or("");
            let content = ev.get("content");
            match ty {
                "m.room.name" => {
                    if let Some(name) =
                        content.and_then(|c| c.get("name")).and_then(|n| n.as_str())
                    {
                        if !name.is_empty() {
                            st.rooms[room_idx].name = name.to_string();
                        }
                    }
                }
                "m.room.canonical_alias" => {
                    if st.rooms[room_idx].name == room_id {
                        if let Some(alias) =
                            content.and_then(|c| c.get("alias")).and_then(|n| n.as_str())
                        {
                            st.rooms[room_idx].name = alias.to_string();
                        }
                    }
                }
                "m.room.member" => {
                    let joined_member = content
                        .and_then(|c| c.get("membership"))
                        .and_then(|m| m.as_str())
                        == Some("join");
                    if joined_member {
                        let state_key = ev.get("state_key").map(as_string).unwrap_or_default();
                        let display = content
                            .and_then(|c| c.get("displayname"))
                            .and_then(|d| d.as_str())
                            .unwrap_or(&state_key)
                            .to_string();
                        st.rooms[room_idx].members.insert(state_key, display);
                    }
                }
                _ => {}
            }
        }
    }
    let member_count = st.rooms[room_idx].members.len();
    if member_count > 2 {
        st.rooms[room_idx].kind = "group".to_string();
    }
    if let Some(count) = joined
        .get("unread_notifications")
        .and_then(|u| u.get("notification_count"))
        .and_then(|n| n.as_u64())
    {
        st.rooms[room_idx].unread = count as u32;
    }
    if member_count == 2 {
        let user_id = st.user_id.clone();
        let other = st.rooms[room_idx]
            .members
            .iter()
            .find(|(uid, _)| **uid != user_id)
            .map(|(_, name)| name.clone());
        if let Some(name) = other {
            st.rooms[room_idx].name = name;
        }
    }
}

fn build_conversation(room: &RoomRec) -> Value {
    json!({
        "id": full_room_id(&room.room_id),
        "providerId": PROVIDER_ID,
        "externalId": room.room_id,
        "platformId": "matrix",
        "platformName": "Matrix",
        "title": room.name,
        "initials": initials_of(&room.name),
        "tone": tone_for(&room.room_id),
        "subtitle": if room.kind == "group" { "Matrix · grupo" } else { "Matrix" },
        "online": false,
        "kind": room.kind,
        "unread": room.unread,
        "priority": false,
        "archived": false,
        "groupLabel": group_label_for(room.ts),
        "lastPreview": room.preview,
        "lastAtLabel": last_at_label_for(room.ts),
        "sortKey": room.ts,
        "encryptionNote": "Via Matrix",
    })
}

// ------------------------------------------------------------------- HTTP

fn http_client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(120))
            .build()
            .unwrap_or_else(|_| Client::new())
    })
}

fn err_detail(data: &Value) -> String {
    data.get("error")
        .and_then(|e| e.as_str())
        .or_else(|| data.get("errcode").and_then(|e| e.as_str()))
        .unwrap_or("erro")
        .to_string()
}

fn matrix_req(
    client: &Client,
    homeserver: &str,
    token: &str,
    method: &str,
    path: &str,
    body: Option<&Value>,
) -> Result<Value, String> {
    let url = format!("{homeserver}{path}");
    let mut req = client
        .request(
            match method {
                "PUT" => reqwest::Method::PUT,
                "POST" => reqwest::Method::POST,
                _ => reqwest::Method::GET,
            },
            &url,
        )
        .header(reqwest::header::AUTHORIZATION, format!("Bearer {token}"));
    if let Some(b) = body {
        req = req
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(serde_json::to_string(b).unwrap_or_default());
    }
    let resp = req
        .send()
        .map_err(|_| format!("Matrix {method} {path} falhou: erro de rede"))?;
    let status = resp.status().as_u16();
    let text = resp.text().unwrap_or_default();
    let data: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({}));
    if !(200..300).contains(&status) {
        return Err(format!(
            "Matrix {method} {path} falhou ({status}): {}",
            err_detail(&data)
        ));
    }
    Ok(data)
}

/// Upload de media para o homeserver: devolve o URI mxc:// (spec media v3).
fn upload_media(
    client: &Client,
    homeserver: &str,
    token: &str,
    bytes: Vec<u8>,
    content_type: &str,
    filename: &str,
) -> Result<String, String> {
    let url = format!(
        "{homeserver}/_matrix/media/v3/upload?filename={}",
        pct_encode(filename)
    );
    let resp = client
        .post(&url)
        .header(reqwest::header::AUTHORIZATION, format!("Bearer {token}"))
        .header(
            reqwest::header::CONTENT_TYPE,
            if content_type.is_empty() {
                "application/octet-stream"
            } else {
                content_type
            },
        )
        .body(bytes)
        .send()
        .map_err(|_| "Matrix upload falhou: erro de rede".to_string())?;
    let status = resp.status().as_u16();
    let text = resp.text().unwrap_or_default();
    let data: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({}));
    let uri = data
        .get("content_uri")
        .and_then(|u| u.as_str())
        .unwrap_or("")
        .to_string();
    if !(200..300).contains(&status) || uri.is_empty() {
        let detail = data
            .get("error")
            .and_then(|e| e.as_str())
            .or_else(|| data.get("errcode").and_then(|e| e.as_str()))
            .unwrap_or("sem content_uri");
        return Err(format!("Matrix upload falhou ({status}): {detail}"));
    }
    Ok(uri)
}

fn login_http(client: &Client, homeserver: &str, user_id: &str, password: &str) -> Result<String, String> {
    let url = format!("{homeserver}/_matrix/client/v3/login");
    let body = json!({
        "type": "m.login.password",
        "identifier": { "type": "m.id.user", "user": user_id },
        "password": password,
        "initial_device_display_name": "Strawberry Bridge",
    });
    let resp = client
        .post(&url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(serde_json::to_string(&body).unwrap_or_default())
        .send()
        .map_err(|_| "Login Matrix falhou: erro de rede".to_string())?;
    let status = resp.status().as_u16();
    let text = resp.text().unwrap_or_default();
    let data: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({}));
    if !(200..300).contains(&status) {
        let detail = data
            .get("error")
            .and_then(|e| e.as_str())
            .unwrap_or("credenciais?");
        return Err(format!("Login Matrix falhou ({status}): {detail}"));
    }
    Ok(data
        .get("access_token")
        .and_then(|t| t.as_str())
        .unwrap_or("")
        .to_string())
}

/// Token corrente (com login por password se ainda não houver), como o
/// ensureLogin() do Node. Devolve (homeserver, token) para chamadas HTTP
/// fora do lock.
fn ensure_token(state: &Arc<Mutex<MatrixState>>) -> Result<(String, String), String> {
    {
        let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        if !st.access_token.is_empty() {
            return Ok((st.homeserver.clone(), st.access_token.clone()));
        }
    }
    let (hs, user_id) = {
        let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        (st.homeserver.clone(), st.user_id.clone())
    };
    let password = std::env::var("MATRIX_PASSWORD").unwrap_or_default();
    if password.is_empty() {
        return Err(
            "Em falta MATRIX_ACCESS_TOKEN ou MATRIX_PASSWORD para a bridge Matrix.".to_string(),
        );
    }
    let token = login_http(http_client(), &hs, &user_id, &password)?;
    {
        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        st.access_token = token.clone();
    }
    Ok((hs, token))
}

// -------------------------------------------------------------------- sync

fn sync_once(
    client: &Client,
    st: &mut MatrixState,
    was_unset: bool,
    events_out: &mut Vec<Value>,
) -> Result<(), String> {
    let hs = st.homeserver.clone();
    let token = st.access_token.clone();
    let mut path = String::from("/_matrix/client/v3/sync?timeout=30000");
    match &st.sync_token {
        Some(t) => path.push_str(&format!("&since={}", pct_encode(t))),
        None => path.push_str("&full_state=true"),
    }
    let data = matrix_req(client, &hs, &token, "GET", &path, None)?;
    if let Some(nb) = data.get("next_batch").and_then(|n| n.as_str()) {
        st.sync_token = Some(nb.to_string());
    }
    let empty = json!({});
    let joined = data.get("rooms").and_then(|r| r.get("join")).unwrap_or(&empty);
    let Some(joined_obj) = joined.as_object() else {
        return Ok(());
    };
    let is_new = !was_unset;
    // Clona as chaves: normalize/ingest precisam de &mut st.
    let room_ids: Vec<String> = joined_obj.keys().cloned().collect();
    for room_id in &room_ids {
        let room_data = joined_obj.get(room_id).cloned().unwrap_or_else(|| json!({}));
        apply_sync_state(st, room_id, &room_data);
        if let Some(events) = room_data
            .get("timeline")
            .and_then(|t| t.get("events"))
            .and_then(|e| e.as_array())
        {
            for ev in events.clone() {
                let ty = ev.get("type").and_then(|t| t.as_str()).unwrap_or("");
                if ty == "m.room.member" {
                    let joined_member = ev
                        .get("content")
                        .and_then(|c| c.get("membership"))
                        .and_then(|m| m.as_str())
                        == Some("join");
                    if joined_member {
                        let room_idx = ensure_room(st, room_id);
                        let state_key = ev.get("state_key").map(as_string).unwrap_or_default();
                        let display = ev
                            .get("content")
                            .and_then(|c| c.get("displayname"))
                            .and_then(|d| d.as_str())
                            .unwrap_or(&state_key)
                            .to_string();
                        st.rooms[room_idx].members.insert(state_key, display);
                    }
                }
                if ty != "m.room.message" {
                    continue;
                }
                let normalized = normalize_event(st, room_id, &ev);
                ingest(st, room_id, &normalized, is_new, events_out);
            }
        }
        // Typing de outras pessoas na sala (transmitido em cada sync, como no Node).
        let someone_else = room_data
            .get("ephemeral")
            .and_then(|e| e.get("events"))
            .and_then(|e| e.as_array())
            .and_then(|evs| evs.iter().find(|e| e.get("type").and_then(|t| t.as_str()) == Some("m.typing")))
            .and_then(|t| t.get("content"))
            .and_then(|c| c.get("user_ids"))
            .and_then(|u| u.as_array())
            .is_some_and(|ids| {
                ids.iter().any(|u| u.as_str().is_some_and(|id| id != st.user_id))
            });
        events_out.push(json!({
            "type": "typing",
            "conversationId": room_id,
            "typing": someone_else,
        }));
    }
    Ok(())
}

fn sleep_interruptible(stop: &AtomicBool, dur: Duration) {
    let mut slept = Duration::from_millis(0);
    while slept < dur && !stop.load(Ordering::SeqCst) {
        std::thread::sleep(Duration::from_millis(250));
        slept += Duration::from_millis(250);
    }
}

pub fn poll_loop(app: AppHandle, state: Arc<Mutex<MatrixState>>, stop: Arc<AtomicBool>) {
    let user_id = {
        match state.lock() {
            Ok(st) => st.user_id.clone(),
            Err(_) => String::new(),
        }
    };
    if user_id.is_empty() {
        log_line("[matrix] MATRIX_USER_ID em falta — provider nativo inativo (define o user id e volta a ligar).");
        while !stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(500));
        }
        return;
    }
    let client = match Client::builder().timeout(Duration::from_secs(120)).build() {
        Ok(c) => c,
        Err(_) => {
            log_line("[matrix] falha a criar cliente HTTP — provider nativo inativo.");
            return;
        }
    };
    // Login (se necessário) com retry — o Node faz crash; aqui tentamos outra vez.
    loop {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        match ensure_token(&state) {
            Ok(_) => break,
            Err(e) => {
                log_line(&format!("[matrix] login falhou, a tentar outra vez em 3s: {e}"));
                sleep_interruptible(&stop, Duration::from_secs(3));
            }
        }
    }
    let event_name = crate::bridge_event_name(PROVIDER_ID);
    while !stop.load(Ordering::SeqCst) {
        let was_unset = match state.lock() {
            Ok(st) => st.sync_token.is_none(),
            Err(_) => false,
        };
        let mut events = Vec::new();
        let result = {
            let mut st = match state.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            sync_once(&client, &mut st, was_unset, &mut events)
        };
        match result {
            Ok(()) => {
                for ev in events {
                    let _ = app.emit(&event_name, ev);
                }
            }
            Err(e) => {
                log_line(&format!("[matrix] sync falhou, a tentar outra vez em 3s: {e}"));
                sleep_interruptible(&stop, Duration::from_secs(3));
            }
        }
    }
}

// ------------------------------------------------------------------ dispatch

fn resolve_event_id(st: &MatrixState, room_id: &str, reply_to: &Value) -> Option<String> {
    if let Some(id) = reply_to.get("id").and_then(|i| i.as_str()).filter(|s| !s.is_empty()) {
        if let Some((_, event_id)) = st.index.get(id) {
            return Some(event_id.clone());
        }
    }
    let text = reply_to.get("text").map(as_string).unwrap_or_default();
    let author = reply_to.get("author").map(as_string).unwrap_or_default();
    let list = st.messages.get(room_id)?;
    let found = list.iter().rev().find(|m| {
        m.get("text").map(as_string).unwrap_or_default() == text
            && m.get("authorName").map(as_string).unwrap_or_default() == author
    })?;
    let found_id = found.get("id").and_then(|i| i.as_str())?;
    st.index.get(found_id).map(|(_, event_id)| event_id.clone())
}

fn resolve_ref(params: &Value) -> String {
    param_str(params, "messageId")
}

fn send_native(state: &Arc<Mutex<MatrixState>>, params: &Value) -> Result<Value, String> {
    let room_id = param_str(params, "conversationId");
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
    // replyTo.id primeiro; fallback preview só para clientes antigos.
    let relates_to = match params.get("replyTo").filter(|r| r.is_object()) {
        Some(rt) => {
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            resolve_event_id(&st, &room_id, rt).map(|eid| json!({ "m.in_reply_to": { "event_id": eid } }))
        }
        None => None,
    };
    let (hs, token) = ensure_token(state)?;
    let client = http_client();

    let record = |state: &Arc<Mutex<MatrixState>>, event_id: &str, msg_text: &str, atts: Option<Value>| -> Result<Value, String> {
        let own_name = {
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            self_display_name(&st, &room_id)
        };
        let normalized = build_message(
            &format!("{room_id}:{event_id}"),
            &full_room_id(&room_id),
            "out",
            &own_name,
            msg_text,
            now_ms(),
            false,
            params.get("replyTo").cloned().filter(|r| r.is_object()),
            atts,
        );
        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
        st.index.insert(
            format!("{room_id}:{event_id}"),
            (room_id.clone(), event_id.to_string()),
        );
        let list = st.messages.entry(room_id.clone()).or_default();
        list.push(normalized.clone());
        let overflow = list.len().saturating_sub(100);
        if overflow > 0 {
            list.drain(0..overflow);
        }
        let room_idx = ensure_room(&mut st, &room_id);
        st.rooms[room_idx].preview = msg_text.to_string();
        st.rooms[room_idx].ts = now_ms();
        Ok(normalized)
    };

    let post_message = |st_txn: &Arc<Mutex<MatrixState>>, content: &Value| -> Result<String, String> {
        let txn = {
            let mut st = st_txn.lock().map_err(|_| "estado bloqueado".to_string())?;
            st.txn_id("send")
        };
        let path = format!(
            "/_matrix/client/v3/rooms/{}/send/m.room.message/{}",
            pct_encode(&room_id),
            pct_encode(&txn)
        );
        let result = matrix_req(client, &hs, &token, "PUT", &path, Some(content))?;
        Ok(result
            .get("event_id")
            .and_then(|e| e.as_str())
            .unwrap_or("")
            .to_string())
    };

    if !attachments.is_empty() {
        let mut last: Option<Value> = None;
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
            let size = buffer.len() as i64;
            let url = upload_media(
                client,
                &hs,
                &token,
                buffer,
                if mime.is_empty() { "application/octet-stream" } else { mime },
                &filename,
            )?;
            let msgtype = if kind == "image" || mime.starts_with("image/") {
                "m.image"
            } else if kind == "audio" || kind == "voice" || mime.starts_with("audio/") {
                "m.audio"
            } else if mime.starts_with("video/") {
                "m.video"
            } else {
                "m.file"
            };
            let caption = if i == 0 && !text.is_empty() {
                text.clone()
            } else {
                filename.clone()
            };
            let duration_ms = att.get("durationMs").and_then(|d| d.as_i64()).filter(|d| *d != 0);
            let mut info = json!({
                "mimetype": if mime.is_empty() { "application/octet-stream" } else { mime },
                "size": size,
            });
            if msgtype == "m.audio" {
                if let Some(d) = duration_ms {
                    info["duration"] = json!(d);
                }
            }
            if msgtype == "m.file" {
                info["filename"] = json!(filename);
            }
            let mut content = json!({ "msgtype": msgtype, "body": caption, "url": url, "info": info });
            if i == 0 {
                if let Some(r) = &relates_to {
                    content["m.relates_to"] = r.clone();
                }
            }
            let event_id = post_message(state, &content)?;
            let att_kind = match msgtype {
                "m.image" => "image",
                "m.audio" => "audio",
                _ => "file",
            };
            let mut att_json = json!({
                "name": filename,
                "meta": format_attachment_meta(
                    if mime.is_empty() { None } else { Some(mime) },
                    Some(size),
                ),
                "kind": att_kind,
                "sizeBytes": size,
            });
            if !mime.is_empty() {
                att_json["mimeType"] = json!(mime);
            }
            if let Some(d) = duration_ms {
                att_json["durationMs"] = json!(d);
            }
            last = Some(record(state, &event_id, &caption, Some(json!([att_json])))?);
        }
        return Ok(last.unwrap_or(Value::Null));
    }

    let mut content = json!({ "msgtype": "m.text", "body": text });
    if let Some(r) = &relates_to {
        content["m.relates_to"] = r.clone();
    }
    let event_id = post_message(state, &content)?;
    record(state, &event_id, &text, None)
}

fn lookup_ref(state: &Arc<Mutex<MatrixState>>, params: &Value) -> Result<(String, String), String> {
    let message_id = resolve_ref(params);
    let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
    st.index
        .get(&message_id)
        .cloned()
        .ok_or_else(|| "Mensagem desconhecida nesta sessão da bridge.".to_string())
}

/// Despacho síncrono dos métodos do harness para o Matrix nativo.
/// Erros devolvem só a mensagem (o bridge_rpc stdio também perde o código).
pub fn dispatch(state: &Arc<Mutex<MatrixState>>, method: &str, params: Value) -> Result<Value, String> {
    let params = if params.is_null() { json!({}) } else { params };
    match method {
        "health" => Ok(json!({ "ok": true })),
        "capabilities" => Ok(json!({ "capabilities": CAPABILITIES })),
        "conversations" => {
            let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
            Ok(Value::Array(st.rooms.iter().map(build_conversation).collect()))
        }
        "messages" => {
            let external_id = param_str(&params, "conversationId");
            let cached = {
                let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                st.messages.get(&external_id).cloned().unwrap_or_default()
            };
            if !cached.is_empty() {
                return Ok(Value::Array(cached));
            }
            // Backfill único via /messages (histórico recente da sala).
            let (hs, token, user_id) = {
                let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                (
                    st.homeserver.clone(),
                    st.access_token.clone(),
                    st.user_id.clone(),
                )
            };
            let _ = user_id;
            let path = format!(
                "/_matrix/client/v3/rooms/{}/messages?dir=b&limit=50",
                pct_encode(&external_id)
            );
            match matrix_req(http_client(), &hs, &token, "GET", &path, None) {
                Ok(data) => {
                    let chunk: Vec<Value> = data
                        .get("chunk")
                        .and_then(|c| c.as_array())
                        .cloned()
                        .unwrap_or_default()
                        .into_iter()
                        .rev()
                        .collect();
                    let mut events = Vec::new();
                    {
                        let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                        for ev in &chunk {
                            if ev.get("type").and_then(|t| t.as_str()) == Some("m.room.message") {
                                let normalized = normalize_event(&mut st, &external_id, ev);
                                ingest(&mut st, &external_id, &normalized, false, &mut events);
                            }
                        }
                    }
                    let st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                    Ok(Value::Array(
                        st.messages.get(&external_id).cloned().unwrap_or_default(),
                    ))
                }
                Err(_) => Ok(Value::Array(cached)),
            }
        }
        "send" => send_native(state, &params),
        "edit" => {
            let (room_id, event_id) = lookup_ref(state, &params)?;
            let text = params.get("text").map(as_string).unwrap_or_default();
            let (hs, token) = ensure_token(state)?;
            let txn = {
                let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                st.txn_id("edit")
            };
            let path = format!(
                "/_matrix/client/v3/rooms/{}/send/m.room.message/{}",
                pct_encode(&room_id),
                pct_encode(&txn)
            );
            let body = json!({
                "msgtype": "m.text",
                "body": format!("* {text}"),
                "m.new_content": { "msgtype": "m.text", "body": text },
                "m.relates_to": { "rel_type": "m.replace", "event_id": event_id },
            });
            matrix_req(http_client(), &hs, &token, "PUT", &path, Some(&body))?;
            Ok(json!({ "ok": true }))
        }
        "delete" => {
            let (room_id, event_id) = lookup_ref(state, &params)?;
            let (hs, token) = ensure_token(state)?;
            let txn = {
                let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                st.txn_id("redact")
            };
            // Redact (spec C-S): PUT /rooms/{roomId}/redact/{eventId}/{txnId}
            let path = format!(
                "/_matrix/client/v3/rooms/{}/redact/{}/{}",
                pct_encode(&room_id),
                pct_encode(&event_id),
                pct_encode(&txn)
            );
            matrix_req(http_client(), &hs, &token, "PUT", &path, Some(&json!({})))?;
            Ok(json!({ "ok": true }))
        }
        "react" => {
            let (room_id, event_id) = lookup_ref(state, &params)?;
            let reaction = params
                .get("reaction")
                .map(as_string)
                .unwrap_or_default();
            let key = if reaction.is_empty() { "❤️" } else { reaction.as_str() }.to_string();
            let (hs, token) = ensure_token(state)?;
            let txn = {
                let mut st = state.lock().map_err(|_| "estado bloqueado".to_string())?;
                st.txn_id("react")
            };
            let path = format!(
                "/_matrix/client/v3/rooms/{}/send/m.reaction/{}",
                pct_encode(&room_id),
                pct_encode(&txn)
            );
            let body = json!({
                "m.relates_to": { "rel_type": "m.annotation", "event_id": event_id, "key": key },
            });
            matrix_req(http_client(), &hs, &token, "PUT", &path, Some(&body))?;
            Ok(json!({ "ok": true }))
        }
        "read" => {
            // Bridge v1.4: recibo CUMULATIVO — só o último messageId interessa:
            // POST /_matrix/client/v3/rooms/{roomId}/receipt/m.read/{eventId}.
            let ids: Vec<String> = params
                .get("messageIds")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().map(as_string).collect())
                .unwrap_or_default();
            let last = match ids.last() {
                Some(id) => id.clone(),
                None => return Ok(json!({ "ok": true })),
            };
            let (room_id, event_id) = lookup_ref(state, &json!({ "messageId": last }))?;
            let (hs, token) = ensure_token(state)?;
            let path = format!(
                "/_matrix/client/v3/rooms/{}/receipt/m.read/{}",
                pct_encode(&room_id),
                pct_encode(&event_id)
            );
            matrix_req(http_client(), &hs, &token, "POST", &path, Some(&json!({})))?;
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

    fn test_state() -> MatrixState {
        let mut st = MatrixState::new();
        st.homeserver = "http://127.0.0.1:9".to_string();
        st.user_id = "@marina:matrix.org".to_string();
        st.access_token = "dummy".to_string();
        st
    }

    fn text_event(sender: &str, event_id: &str, body: &str) -> Value {
        json!({
            "type": "m.room.message",
            "sender": sender,
            "event_id": event_id,
            "origin_server_ts": 1_700_000_000_000i64,
            "content": { "msgtype": "m.text", "body": body },
        })
    }

    #[test]
    fn normalize_text_reply_and_edit() {
        let mut st = test_state();
        let room = "!abc:matrix.org";
        // Membro com displayname para o autor.
        let room_idx = ensure_room(&mut st, room);
        st.rooms[room_idx]
            .members
            .insert("@rui:matrix.org".to_string(), "Rui Costa".to_string());

        let first = normalize_event(&mut st, room, &text_event("@rui:matrix.org", "$ev1:test", "olá"));
        assert_eq!(first.get("id").and_then(|i| i.as_str()), Some("!abc:matrix.org:$ev1:test"));
        assert_eq!(first.get("side").and_then(|s| s.as_str()), Some("in"));
        assert_eq!(first.get("authorName").and_then(|a| a.as_str()), Some("Rui Costa"));
        assert_eq!(first.get("text").and_then(|t| t.as_str()), Some("olá"));
        assert_eq!(first.get("status").and_then(|s| s.as_str()), Some("received"));
        let mut events = Vec::new();
        ingest(&mut st, room, &first, true, &mut events);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].get("type").and_then(|t| t.as_str()), Some("message.created"));
        assert_eq!(events[0].get("conversationId").and_then(|c| c.as_str()), Some(room));

        // Resposta com m.in_reply_to -> replyTo {id, author, text}.
        let mut reply_ev = text_event("@marina:matrix.org", "$ev2:test", "resposta");
        reply_ev["content"]["m.relates_to"] = json!({
            "rel_type": "m.in_reply_to",
            "m.in_reply_to": { "event_id": "$ev1:test" },
        });
        let reply = normalize_event(&mut st, room, &reply_ev);
        assert_eq!(reply.get("side").and_then(|s| s.as_str()), Some("out"));
        let rt = reply.get("replyTo").expect("replyTo");
        assert_eq!(rt.get("id").and_then(|i| i.as_str()), Some("!abc:matrix.org:$ev1:test"));
        assert_eq!(rt.get("author").and_then(|a| a.as_str()), Some("Rui Costa"));
        assert_eq!(rt.get("text").and_then(|t| t.as_str()), Some("olá"));

        // Edição m.replace -> id do original, edited, texto novo sem '* '.
        let mut edit_ev = text_event("@rui:matrix.org", "$ev3:test", "* olá editado");
        edit_ev["content"] = json!({
            "msgtype": "m.text",
            "body": "* olá editado",
            "m.new_content": { "msgtype": "m.text", "body": "olá editado" },
            "m.relates_to": { "rel_type": "m.replace", "event_id": "$ev1:test" },
        });
        let edited = normalize_event(&mut st, room, &edit_ev);
        assert_eq!(edited.get("id").and_then(|i| i.as_str()), Some("!abc:matrix.org:$ev1:test"));
        assert_eq!(edited.get("edited").and_then(|e| e.as_bool()), Some(true));
        assert_eq!(edited.get("text").and_then(|t| t.as_str()), Some("olá editado"));
        // O índice continua a apontar para o event_id original.
        assert_eq!(
            st.index.get("!abc:matrix.org:$ev1:test").map(|(_, e)| e.as_str()),
            Some("$ev1:test")
        );
    }

    #[test]
    fn normalize_media_attachments() {
        let mut st = test_state();
        let room = "!abc:matrix.org";
        let mut audio = text_event("@rui:matrix.org", "$a1:test", "voz");
        audio["content"] = json!({
            "msgtype": "m.audio",
            "body": "voz.ogg",
            "url": "mxc://matrix.org/xyz",
            "info": { "mimetype": "audio/ogg", "size": 2048, "duration": 4200 },
        });
        let msg = normalize_event(&mut st, room, &audio);
        let att = &msg.get("attachments").and_then(|a| a.as_array()).expect("attachments")[0];
        assert_eq!(att.get("kind").and_then(|k| k.as_str()), Some("audio"));
        assert_eq!(att.get("durationMs").and_then(|d| d.as_i64()), Some(4200));
        assert_eq!(att.get("sizeBytes").and_then(|s| s.as_i64()), Some(2048));
        assert_eq!(att.get("meta").and_then(|m| m.as_str()), Some("OGG · 2 KB"));
        assert_eq!(att.get("mimeType").and_then(|m| m.as_str()), Some("audio/ogg"));

        let mut image = text_event("@rui:matrix.org", "$i1:test", "foto.png");
        image["content"] = json!({
            "msgtype": "m.image",
            "body": "foto.png",
            "url": "mxc://matrix.org/abc",
            "info": { "mimetype": "image/png", "size": 10240 },
        });
        let msg = normalize_event(&mut st, room, &image);
        let att = &msg.get("attachments").and_then(|a| a.as_array()).expect("attachments")[0];
        assert_eq!(att.get("kind").and_then(|k| k.as_str()), Some("image"));
        // Sem `filename`, o Node usa o nome por omissão do msgtype.
        assert_eq!(att.get("name").and_then(|n| n.as_str()), Some("imagem"));
        assert_eq!(att.get("meta").and_then(|m| m.as_str()), Some("PNG · 10 KB"));

        // m.file com filename no content usa esse nome.
        let mut file = text_event("@rui:matrix.org", "$f1:test", "relatório.pdf");
        file["content"] = json!({
            "msgtype": "m.file",
            "body": "relatório.pdf",
            "filename": "relatório.pdf",
            "url": "mxc://matrix.org/def",
            "info": { "mimetype": "application/pdf", "size": 51200 },
        });
        let msg = normalize_event(&mut st, room, &file);
        let att = &msg.get("attachments").and_then(|a| a.as_array()).expect("attachments")[0];
        assert_eq!(att.get("kind").and_then(|k| k.as_str()), Some("file"));
        assert_eq!(att.get("name").and_then(|n| n.as_str()), Some("relatório.pdf"));
        assert_eq!(att.get("meta").and_then(|m| m.as_str()), Some("PDF · 50 KB"));
    }

    #[test]
    fn sync_state_names_and_kinds() {
        let mut st = test_state();
        let room = "!grp:matrix.org";
        let joined = json!({
            "state": { "events": [
                { "type": "m.room.name", "content": { "name": "Equipa" } },
                { "type": "m.room.member", "state_key": "@marina:matrix.org", "content": { "membership": "join", "displayname": "Marina Silva" } },
                { "type": "m.room.member", "state_key": "@rui:matrix.org", "content": { "membership": "join", "displayname": "Rui Costa" } },
                { "type": "m.room.member", "state_key": "@ana:matrix.org", "content": { "membership": "join", "displayname": "Ana" } },
            ]},
            "unread_notifications": { "notification_count": 3 },
        });
        apply_sync_state(&mut st, room, &joined);
        let rec = &st.rooms[0];
        assert_eq!(rec.name, "Equipa");
        assert_eq!(rec.kind, "group");
        assert_eq!(rec.unread, 3);

        // DM com 2 membros: nome = displayname do outro.
        let joined_dm = json!({
            "state": { "events": [
                { "type": "m.room.member", "state_key": "@marina:matrix.org", "content": { "membership": "join", "displayname": "Marina Silva" } },
                { "type": "m.room.member", "state_key": "@rui:matrix.org", "content": { "membership": "join", "displayname": "Rui Costa" } },
            ]},
        });
        apply_sync_state(&mut st, "!dm:matrix.org", &joined_dm);
        let dm = st.rooms.iter().find(|r| r.room_id == "!dm:matrix.org").expect("dm");
        assert_eq!(dm.name, "Rui Costa");
        assert_eq!(dm.kind, "dm");

        // Conversa construída com os campos do contrato.
        let conv = build_conversation(dm);
        assert_eq!(conv.get("id").and_then(|i| i.as_str()), Some("com.strawberry.matrix:!dm:matrix.org"));
        assert_eq!(conv.get("platformId").and_then(|p| p.as_str()), Some("matrix"));
        assert_eq!(conv.get("encryptionNote").and_then(|e| e.as_str()), Some("Via Matrix"));
    }

    #[test]
    fn dispatch_basics_and_honest_errors() {
        let state = Arc::new(Mutex::new(test_state()));
        let health = dispatch(&state, "health", json!({})).expect("health");
        assert_eq!(health.get("ok").and_then(|o| o.as_bool()), Some(true));
        let caps = dispatch(&state, "capabilities", json!({})).expect("capabilities");
        let caps = caps.get("capabilities").and_then(|c| c.as_array()).expect("caps array");
        assert!(caps.iter().any(|c| c.as_str() == Some("delete")));
        assert!(caps.iter().any(|c| c.as_str() == Some("typing")));
        assert!(caps.iter().any(|c| c.as_str() == Some("readReceipts")));
        let convs = dispatch(&state, "conversations", json!({})).expect("conversations");
        assert_eq!(convs.as_array().map(|a| a.len()), Some(0));
        // messages de sala desconhecida: backfill falha (porta 9) -> [] honesto.
        let msgs = dispatch(&state, "messages", json!({ "conversationId": "!nope:matrix.org" }))
            .expect("messages");
        assert_eq!(msgs.as_array().map(|a| a.len()), Some(0));
        // edit/delete/react de mensagem desconhecida -> erro claro, sem rede.
        assert!(dispatch(&state, "edit", json!({ "messageId": "x:y", "text": "t" })).is_err());
        assert!(dispatch(&state, "delete", json!({ "messageId": "x:y" })).is_err());
        assert!(dispatch(&state, "react", json!({ "messageId": "x:y", "reaction": "❤️" })).is_err());
        // v1.4: read de id desconhecido -> erro claro sem rede; sem ids -> ok noop.
        assert!(dispatch(&state, "read", json!({ "conversationId": "!r:x", "messageIds": ["x:y"] })).is_err());
        assert!(dispatch(&state, "read", json!({ "conversationId": "!r:x", "messageIds": [] }))
            .expect("read vazio")
            .get("ok")
            .and_then(|o| o.as_bool())
            .unwrap_or(false));
        // send vazio -> erro claro.
        assert!(dispatch(&state, "send", json!({ "conversationId": "!r:x", "text": " " })).is_err());
        // Honestidade do harness: hide/getMedia/auth sem handler.
        assert!(dispatch(&state, "hide", json!({})).is_err());
        assert!(dispatch(&state, "getMedia", json!({})).is_err());
        assert!(dispatch(&state, "authStatus", json!({})).is_err());
        assert!(dispatch(&state, "nope", json!({})).is_err());
    }

    #[test]
    fn base64_and_pct_encode() {
        assert_eq!(decode_base64("Zm9v").expect("b64"), b"foo");
        assert_eq!(decode_base64("Zm9vYg==").expect("b64"), b"foob");
        assert!(decode_base64("!!!").is_err());
        // encodeURIComponent não escapa '!', mas escapa '!' de sala e '$' de evento.
        assert_eq!(pct_encode("!abc:matrix.org"), "!abc%3Amatrix.org");
        assert_eq!(pct_encode("$ev1:test"), "%24ev1%3Atest");
        assert_eq!(pct_encode("a b"), "a%20b");
    }
}
