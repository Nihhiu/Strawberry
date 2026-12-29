use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs::OpenOptions;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Read as _, Seek, SeekFrom, Write as _};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

mod app_badge;
mod background;
mod native_email;
mod native_matrix;
mod native_telegram;

/// Supervisor central das bridges locais (Fase 3, arranques automáticos).
///
/// Cada extensão continua a ter o seu processo (isolamento), mas o
/// utilizador não gere terminais: ao ligar uma extensão na app, o núcleo
/// arranca a bridge declarada no manifesto (`localBridgeDir`); ao
/// desligá-la/removê-la — e quando a app fecha — pára-a (árvore de
/// processos no Windows, para não deixar netos órfãos como o signal-cli).
/// Por defeito usa o Node do sistema (`node <dir>/server.mjs`), mas um
/// pacote pode trazer um binário sidecar próprio (`server`/`server.exe`)
/// como entrypoint — ver `resolve_bridge_entrypoint`.
///
/// Transporte (M2): no desktop as bridges do harness correm em modo stdio
/// (NDJSON sobre stdin/stdout, zero portas — ver `bridge_rpc`); HTTP
/// localhost continua disponível para bridges externas e para dev/browser.
///
/// M5a: o Telegram corre NATIVO em Rust in-process (thread de polling +
/// dispatch síncrono no `bridge_rpc`, sem processo filho nem runtime Node)
/// — ver `native_telegram`. Kill-switch STRAWBERRY_NATIVE=0 volta ao Node.
/// M5b: o mesmo para o Matrix (`native_matrix`, thread de /sync) e o
/// Email (`native_email`, thread de polling IMAP + SMTP lettre).
enum BridgeProc {
    Process {
        child: Child,
        /// Presente só em modo stdio: canal de escrita para a bridge.
        stdin: Option<Arc<Mutex<ChildStdin>>>,
        /// Respostas por preencher, correlacionadas por id do pedido.
        pending: Arc<Mutex<HashMap<u64, std::sync::mpsc::Sender<Result<Value, String>>>>>,
        next_id: Arc<AtomicU64>,
    },
    NativeTelegram {
        stop: Arc<AtomicBool>,
        state: Arc<Mutex<native_telegram::BotState>>,
    },
    NativeMatrix {
        stop: Arc<AtomicBool>,
        state: Arc<Mutex<native_matrix::MatrixState>>,
    },
    NativeEmail {
        stop: Arc<AtomicBool>,
        state: Arc<Mutex<native_email::EmailState>>,
    },
}

impl BridgeProc {
    fn http(child: Child) -> Self {
        Self::Process {
            child,
            stdin: None,
            pending: Arc::new(Mutex::new(HashMap::new())),
            next_id: Arc::new(AtomicU64::new(1)),
        }
    }
}

/// Dados necessários para voltar a arrancar exatamente uma bridge que estava
/// a correr quando a app ficou oculta/minimizada (suspensão opt-in).
#[derive(Clone)]
struct BridgeSpawnSpec {
    id: String,
    dir: Option<String>,
    stdio: bool,
    session_dir: Option<String>,
}

struct Bridges {
    /// Processos/threads nativos vivos, por id de conta.
    procs: Mutex<HashMap<String, BridgeProc>>,
    /// Últimos parâmetros de arranque de cada processo vivo.
    specs: Mutex<HashMap<String, BridgeSpawnSpec>>,
    /// Contas que estavam a correr quando suspendemos (para retomar).
    suspended_specs: Mutex<HashMap<String, BridgeSpawnSpec>>,
    /// True enquanto as bridges estão suspensas por estarem em segundo plano.
    suspended: AtomicBool,
    /// Serializa start/stop/suspend/resume (evita corridas entre comandos).
    lifecycle: Mutex<()>,
}

impl Bridges {
    fn new() -> Self {
        Self {
            procs: Mutex::new(HashMap::new()),
            specs: Mutex::new(HashMap::new()),
            suspended_specs: Mutex::new(HashMap::new()),
            suspended: AtomicBool::new(false),
            lifecycle: Mutex::new(()),
        }
    }
}

/// Pasta de dados da app (sessões, logs e extensões instaladas). É fixada no
/// arranque a partir de `app_data_dir` do Tauri (ou `STRAWBERRY_DATA_DIR` em
/// desenvolvimento/testes), para a app empacotada não depender do repo.
static APP_DATA_ROOT: OnceLock<PathBuf> = OnceLock::new();

fn init_app_data_root(app: &AppHandle) -> Result<(), String> {
    let env_root = std::env::var("STRAWBERRY_DATA_DIR")
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .map(PathBuf::from);
    let root = match env_root {
        Some(path) => path,
        None => app
            .path()
            .app_data_dir()
            .map_err(|e| format!("obter pasta de dados da app falhou: {e}"))?,
    };
    std::fs::create_dir_all(&root)
        .map_err(|e| format!("criar pasta de dados da app falhou ({}): {e}", root.display()))?;
    APP_DATA_ROOT
        .set(root)
        .map_err(|_| "pasta de dados da app já inicializada".to_string())
}

pub(crate) fn app_data_root() -> Result<PathBuf, String> {
    if let Some(root) = APP_DATA_ROOT.get() {
        return Ok(root.clone());
    }
    if let Ok(env_root) = std::env::var("STRAWBERRY_DATA_DIR") {
        let clean = env_root.trim();
        if !clean.is_empty() {
            let root = PathBuf::from(clean);
            std::fs::create_dir_all(&root)
                .map_err(|e| format!("criar pasta de dados da app falhou ({}): {e}", root.display()))?;
            return Ok(root);
        }
    }
    Err("pasta de dados da app não inicializada".into())
}

/// Normaliza um `sessionDir` relativo à pasta de dados da app: recusa
/// caminhos absolutos, com unidade Windows (`C:`) ou com `..`.
fn normalize_session_rel(raw: &str) -> Result<String, String> {
    let normalized = raw.trim().replace('\\', "/");
    if normalized.starts_with('/') || normalized.contains(':') {
        return Err(format!("sessionDir inválido (absoluto): {raw}"));
    }
    let segments: Vec<&str> = normalized.split('/').filter(|s| !s.is_empty()).collect();
    if segments.is_empty() || segments.iter().any(|s| *s == "..") {
        return Err(format!("sessionDir inválido: {raw}"));
    }
    Ok(segments.join("/"))
}

/// Valida e cria a pasta de sessão de uma conta (relativa à pasta de dados
/// da app): recusa caminhos absolutos, com unidade Windows (`C:`) ou com `..`.
fn resolve_session_dir(root: &Path, session_dir: Option<&str>) -> Result<Option<PathBuf>, String> {
    let Some(raw) = session_dir.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let normalized = normalize_session_rel(raw)?;
    let abs = root.join(&normalized);
    std::fs::create_dir_all(&abs)
        .map_err(|e| format!("criar pasta de sessão falhou ({}): {e}", abs.display()))?;
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("pasta de dados da app inválida: {e}"))?;
    let abs_canon = abs
        .canonicalize()
        .map_err(|e| format!("pasta de sessão inválida ({}): {e}", abs.display()))?;
    if !abs_canon.starts_with(&root_canon) {
        return Err(format!(
            "sessionDir fora da pasta de dados da app recusado: {}",
            abs.display()
        ));
    }
    Ok(Some(strip_verbatim_prefix(abs_canon)))
}

/// Resolve e valida a pasta da bridge: tem de ficar dentro da pasta de dados
/// da app e conter um entrypoint (ver `resolve_bridge_entrypoint`). O
/// manifesto declara a pasta (`localBridgeDir`).
fn resolve_bridge_dir(id: &str, dir: Option<String>) -> Result<PathBuf, String> {
    let root = app_data_root()?;
    let rel = dir.filter(|d| !d.trim().is_empty()).ok_or_else(|| {
        format!(
            "extensão {id} sem bridge local declarada no manifesto (localBridgeDir) — \
             arranca a bridge manualmente e usa Ligar"
        )
    })?;
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("pasta de dados da app inválida: {e}"))?;
    let candidate = root.join(&rel);
    let dir_canon = candidate
        .canonicalize()
        .map_err(|_| format!("pasta da bridge não encontrada: {}", candidate.display()))?;
    if !dir_canon.starts_with(&root_canon) {
        return Err(format!(
            "localBridgeDir fora da pasta de dados da app recusado: {}",
            candidate.display()
        ));
    }
    Ok(strip_verbatim_prefix(dir_canon))
}

/// Entrypoints aceites na raiz da pasta da bridge: nomes de ficheiro simples
/// (sem separadores nem `..`), por isso juntar à pasta já validada por
/// `resolve_bridge_dir` nunca sai dela.
const BRIDGE_ENTRYPOINTS: [&str; 3] = ["server.mjs", "server", "server.exe"];

fn is_bridge_entrypoint(name: &str) -> bool {
    BRIDGE_ENTRYPOINTS.contains(&name)
}

/// Como arrancar a bridge: script Node (`node <ficheiro>`) ou binário
/// sidecar executado diretamente.
enum BridgeLaunch {
    Node(PathBuf),
    Binary(PathBuf),
}

impl BridgeLaunch {
    fn describe(&self) -> String {
        match self {
            BridgeLaunch::Node(p) => format!("node {}", p.display()),
            BridgeLaunch::Binary(p) => p.display().to_string(),
        }
    }

    /// Sufixo de diagnóstico para a mensagem de falha de arranque.
    fn spawn_hint(&self) -> &'static str {
        match self {
            BridgeLaunch::Node(_) => " (Node está no PATH?)",
            BridgeLaunch::Binary(_) => "",
        }
    }
}

fn bridge_command(launch: &BridgeLaunch) -> Command {
    match launch {
        BridgeLaunch::Node(script) => {
            let mut cmd = Command::new("node");
            cmd.arg(script);
            cmd
        }
        BridgeLaunch::Binary(path) => Command::new(path),
    }
}

/// Resolve o entrypoint da bridge dentro da pasta já validada, por esta
/// ordem: (1) `entrypoint` do `manifest.json` se estiver na allowlist —
/// declarado mas em falta é erro (nunca arrancar um entrypoint diferente
/// do declarado); (2) sonda ao binário da plataforma (`server.exe` e
/// `server` no Windows, `server` nos outros); (3) `server.mjs` via Node
/// (comportamento histórico).
/// Nota: `server` e `server.exe` são o mesmo binário lógico por plataforma
/// (um pacote declara `server`, o Windows traz `server.exe`) — no passo (1)
/// aceita-se qualquer das duas grafias existentes na pasta.
fn resolve_bridge_entrypoint(dir: &Path) -> Result<BridgeLaunch, String> {
    #[cfg(windows)]
    let probes = ["server.exe", "server"];
    #[cfg(not(windows))]
    let probes = ["server", "server.exe"];
    if let Ok(raw) = std::fs::read_to_string(dir.join("manifest.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&raw) {
            if let Some(ep) = v.get("entrypoint").and_then(|e| e.as_str()) {
                if is_bridge_entrypoint(ep) {
                    if ep.ends_with(".mjs") {
                        let path = dir.join(ep);
                        if !path.is_file() {
                            return Err(format!(
                                "entrypoint declarado no manifesto não encontrado: {}",
                                path.display()
                            ));
                        }
                        return Ok(BridgeLaunch::Node(path));
                    }
                    // Binário: grafia declarada primeiro, depois a sonda da
                    // plataforma (server <-> server.exe).
                    let mut candidates: Vec<&str> = vec![ep];
                    candidates.extend(probes.iter().copied());
                    let mut tried: Vec<&str> = Vec::new();
                    for name in candidates {
                        if tried.contains(&name) {
                            continue;
                        }
                        tried.push(name);
                        let path = dir.join(name);
                        if path.is_file() {
                            return Ok(BridgeLaunch::Binary(path));
                        }
                    }
                    return Err(format!(
                        "entrypoint declarado no manifesto não encontrado: {}",
                        dir.join(ep).display()
                    ));
                }
            }
        }
    }
    for name in probes {
        let path = dir.join(name);
        if path.is_file() {
            return Ok(BridgeLaunch::Binary(path));
        }
    }
    let script = dir.join("server.mjs");
    if !script.is_file() {
        return Err(format!("script da bridge não encontrado: {}", script.display()));
    }
    Ok(BridgeLaunch::Node(script))
}

/// O `canonicalize()` do Windows devolve caminhos verbatim (`\\?\C:\…`);
/// o Node não os aceita como entrada (`EISDIR … lstat 'C:'`). Remove o
/// prefixo — a validação de contenção já foi feita com o caminho canónico.
fn strip_verbatim_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        path
    }
}

fn safe_log_name(id: &str) -> String {
    id.chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect()
}

fn bridge_log_file(root: &Path, id: &str) -> PathBuf {
    root.join(".strawberry-bridges")
        .join(format!("{}.log", safe_log_name(id)))
}

/// C?pia recursiva simples (migra??o de sess?o legada para a conta).
fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &to)?;
        } else {
            std::fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

/// A pasta de sess?o da conta j? tem mensagens guardadas?
fn session_store_has_messages(session_dir: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(session_dir.join("bridge-store.json")) else {
        return false;
    };
    let Ok(v) = serde_json::from_str::<Value>(&raw) else {
        return false;
    };
    v.get("messagesByConv")
        .and_then(|m| m.as_object())
        .map(|o| {
            o.values().any(|list| {
                list.as_array().map(|a| !a.is_empty()).unwrap_or(false)
            })
        })
        .unwrap_or(false)
}

/// Migra a sess?o legada (bridges/<plataforma>/session) para a primeira conta
/// da extens?o quando a pasta da conta ainda n?o tem mensagens. Sem isto, o
/// Signal/WhatsApp perdiam o hist?rico antigo na migra??o para multi-conta.
fn migrate_legacy_session(id: &str, bridge_dir: &Path, session_dir: &Path) {
    let Some(short) = bridge_dir.file_name().and_then(|n| n.to_str()) else {
        return;
    };
    if id != format!("com.strawberry.{short}") {
        return;
    }
    let legacy = bridge_dir.join("session");
    if !legacy.is_dir() || legacy == session_dir || session_store_has_messages(session_dir) {
        return;
    }
    let _ = copy_dir_recursive(&legacy, session_dir);
}

fn spawn_bridge(
    id: &str,
    dir: Option<String>,
    session_dir: Option<PathBuf>,
) -> Result<Child, String> {
    let root = app_data_root()?;
    let dir = resolve_bridge_dir(id, dir)?;
    if let Some(sd) = &session_dir {
        migrate_legacy_session(id, &dir, sd);
    }
    let launch = resolve_bridge_entrypoint(&dir)?;

    // stdout/stderr da bridge vão para um log em disco (diagnóstico na app):
    // `.strawberry-bridges/<id>.log`, lido de volta via `bridge_logs`.
    let (stdout, stderr): (Stdio, Stdio) = {
        let log_path = bridge_log_file(&root, id);
        let opened = match log_path.parent() {
            Some(p) => std::fs::create_dir_all(p).and_then(|_| {
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&log_path)
            }),
            None => Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "log da bridge sem pasta pai",
            )),
        };
        match opened {
            Ok(file) => match file.try_clone() {
                Ok(clone) => (Stdio::from(file), Stdio::from(clone)),
                Err(_) => (Stdio::from(file), Stdio::null()),
            },
            Err(_) => (Stdio::null(), Stdio::null()),
        }
    };

    let mut cmd = bridge_command(&launch);
    cmd.current_dir(&dir)
        .env("STRAWBERRY_ACCOUNT_ID", id)
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr);
    if let Some(session) = session_dir {
        cmd.env("STRAWBERRY_SESSION_DIR", session);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map_err(|e| {
        format!(
            "falha ao arrancar `{}`: {e}{}",
            launch.describe(),
            launch.spawn_hint()
        )
    })
}

/// Ficheiro de log da bridge (stderr em modo stdio; stdout+stderr em HTTP).
fn open_bridge_log(root: &Path, id: &str) -> Option<std::fs::File> {
    let path = bridge_log_file(root, id);
    if let Some(p) = path.parent() {
        let _ = std::fs::create_dir_all(p);
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .ok()
}

/// Nome de evento Tauri para eventos de uma bridge. O Tauri só aceita
/// alfanuméricos, `-`, `/`, `:` e `_`; ids como `com.strawberry.signal` têm
/// pontos, por isso são sanitizados (`.` → `_`) de forma idêntica no frontend
/// (`bridgeEventName` em `src/lib/extensions/bridge.ts`).
pub(crate) fn bridge_event_name(id: &str) -> String {
    let safe: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '/' | ':' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("bridge-event-{safe}")
}

/// Arranque em modo stdio (M2): sem porta. stdout da bridge é o canal
/// NDJSON do protocolo — uma thread lê linhas, resolve os pedidos
/// pendentes por id e reemite as notificações `event` como eventos Tauri
/// `bridge-event-<id sanitizado>` para o frontend. stderr continua no ficheiro de log.
fn spawn_bridge_stdio(
    id: &str,
    dir: Option<String>,
    session_dir: Option<PathBuf>,
    app: AppHandle,
) -> Result<BridgeProc, String> {
    let root = app_data_root()?;
    let dir = resolve_bridge_dir(id, dir)?;
    if let Some(sd) = &session_dir {
        migrate_legacy_session(id, &dir, sd);
    }
    let launch = resolve_bridge_entrypoint(&dir)?;

    let stderr: Stdio = match open_bridge_log(&root, id) {
        Some(file) => Stdio::from(file),
        None => Stdio::null(),
    };

    let mut cmd = bridge_command(&launch);
    cmd.current_dir(&dir)
        .env("STRAWBERRY_TRANSPORT", "stdio")
        .env("STRAWBERRY_ACCOUNT_ID", id)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(stderr);
    if let Some(session) = session_dir {
        cmd.env("STRAWBERRY_SESSION_DIR", session);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| {
        format!(
            "falha ao arrancar `{}`: {e}{}",
            launch.describe(),
            launch.spawn_hint()
        )
    })?;

    let stdin = child.stdin.take().map(|s| Arc::new(Mutex::new(s)));
    let pending: Arc<Mutex<HashMap<u64, std::sync::mpsc::Sender<Result<Value, String>>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let next_id = Arc::new(AtomicU64::new(1));

    if let Some(stdout) = child.stdout.take() {
        let pending_thread = Arc::clone(&pending);
        let event_name = bridge_event_name(id);
        let account_id = id.to_string();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                let Ok(line) = line else { break };
                let Ok(v) = serde_json::from_str::<Value>(&line) else {
                    continue; // linha não-JSON residual: ignorar, nunca quebrar o canal
                };
                if let Some(mid) = v.get("id").and_then(|x| x.as_u64()) {
                    let tx = pending_thread
                        .lock()
                        .ok()
                        .and_then(|mut m| m.remove(&mid));
                    if let Some(tx) = tx {
                        let res = match v.get("error") {
                            Some(e) => Err(e
                                .get("message")
                                .and_then(|m| m.as_str())
                                .unwrap_or("erro da bridge")
                                .to_string()),
                            None => Ok(v.get("result").cloned().unwrap_or(Value::Null)),
                        };
                        let _ = tx.send(res);
                    }
                } else if v.get("method").and_then(|m| m.as_str()) == Some("event") {
                    if let Some(params) = v.get("params").cloned() {
                        let _ = app.emit(&event_name, params.clone());
                        // Com o WebView destruído (modo de fundo) o frontend
                        // não recebe o evento: o supervisor Rust conta as não
                        // lidas, atualiza a bandeja e notifica o SO.
                        background::handle_bridge_event(&app, &account_id, &params);
                    }
                }
            }
            if let Ok(mut m) = pending_thread.lock() {
                for (_, tx) in m.drain() {
                    let _ = tx.send(Err("bridge terminou".to_string()));
                }
            }
        });
    }

    Ok(BridgeProc::Process {
        child,
        stdin,
        pending,
        next_id,
    })
}

/// Para um processo e toda a sua árvore (netos como o signal-cli incluídos).
fn kill_child_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Pára todas as bridges geridas (árvore de processos ou threads nativas).
/// Partilhado pelo fecho da app e pela preparação de uma actualização.
fn stop_all_bridges(bridges: &Bridges) {
    if let Ok(mut map) = bridges.procs.lock() {
        for (_, proc_) in map.drain() {
            match proc_ {
                BridgeProc::Process { mut child, .. } => kill_child_tree(&mut child),
                BridgeProc::NativeTelegram { stop, .. }
                | BridgeProc::NativeMatrix { stop, .. }
                | BridgeProc::NativeEmail { stop, .. } => {
                    stop.store(true, Ordering::SeqCst);
                }
            }
        }
    }
}

/// Preparação para instalar uma actualização: marca "a sair de propósito"
/// (para o modo de fundo não bloquear a saída nem o relaunch via
/// single-instance) e pára as bridges. É precisa porque o instalador no
/// Windows termina o processo sem passar por `RunEvent::Exit` — sem isto
/// ficariam processos Node órfãos com locks de sessão. Idempotente.
#[tauri::command]
fn prepare_for_update(app: AppHandle, bridges: State<'_, Bridges>) -> Result<(), String> {
    let bridges = bridges.inner();
    let _lifecycle = bridges
        .lifecycle
        .lock()
        .map_err(|_| "estado bloqueado".to_string())?;
    background::begin_quit(&app);
    app_badge::clear_app_badge(&app);
    stop_all_bridges(bridges);
    Ok(())
}

#[tauri::command]
fn start_bridge(
    id: String,
    dir: Option<String>,
    stdio: bool,
    session_dir: Option<String>,
    app: AppHandle,
    bridges: State<'_, Bridges>,
) -> Result<String, String> {
    let bridges = bridges.inner();
    let _lifecycle = bridges
        .lifecycle
        .lock()
        .map_err(|_| "estado bloqueado".to_string())?;
    let spec = BridgeSpawnSpec {
        id: id.clone(),
        dir,
        stdio,
        session_dir,
    };
    if bridges.suspended.load(Ordering::SeqCst) {
        let mut specs = bridges
            .suspended_specs
            .lock()
            .map_err(|_| "estado bloqueado".to_string())?;
        specs.insert(id.clone(), spec);
        return Ok(format!(
            "{id} suspenso (app em segundo plano) — arranca quando a app voltar"
        ));
    }
    start_bridge_locked(spec, &app, bridges)
}

/// Núcleo de arranque (chamado por `start_bridge` e pela retoma após suspensão,
/// já com `bridges.lifecycle` bloqueado pelo chamador).
fn start_bridge_locked(
    spec: BridgeSpawnSpec,
    app: &AppHandle,
    bridges: &Bridges,
) -> Result<String, String> {
    let id = spec.id.clone();
    let mut map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
    let already = match map.get_mut(&id) {
        Some(BridgeProc::Process { child, .. }) => match child.try_wait() {
            Ok(None) => Some(format!("{id} já estava a correr (pid {})", child.id())),
            _ => None, // morreu entretanto: rearrancar abaixo
        },
        Some(BridgeProc::NativeTelegram { stop, .. } | BridgeProc::NativeMatrix { stop, .. }
                        | BridgeProc::NativeEmail { stop, .. }) => {
            if stop.load(Ordering::SeqCst) {
                None
            } else {
                Some(format!("{id} já estava a correr (nativo Rust)"))
            }
        }
        None => None,
    };
    if let Some(msg) = already {
        return Ok(msg);
    }
    if let Some(old) = map.remove(&id) {
        // Se a entrada era um processo Node que já morreu (ou um nativo parado),
        // garante que a árvore inteira (ex.: signal-cli neto) não fica órfã.
        match old {
            BridgeProc::Process { mut child, .. } => kill_child_tree(&mut child),
            BridgeProc::NativeTelegram { stop, .. }
            | BridgeProc::NativeMatrix { stop, .. }
            | BridgeProc::NativeEmail { stop, .. } => {
                stop.store(true, Ordering::SeqCst);
            }
        }
        if let Ok(mut specs) = bridges.specs.lock() {
            specs.remove(&id);
        }
    }

    let remember_spec = |spec: BridgeSpawnSpec| {
        if let Ok(mut specs) = bridges.specs.lock() {
            specs.insert(spec.id.clone(), spec);
        }
    };

    // M5a: Telegram nativo Rust in-process (sem processo Node). O frontend
    // pede stdio como para as outras bridges do harness; aqui intercetamos
    // antes do spawn. STRAWBERRY_NATIVE=0 força o caminho Node (fallback).
    let native_enabled = std::env::var("STRAWBERRY_NATIVE")
        .map(|v| v != "0")
        .unwrap_or(true);
    if spec.stdio && id == native_telegram::PROVIDER_ID && native_enabled {
        let stop = Arc::new(AtomicBool::new(false));
        let state = Arc::new(Mutex::new(native_telegram::BotState::default()));
        {
            let app2 = app.clone();
            let st2 = Arc::clone(&state);
            let stop2 = Arc::clone(&stop);
            std::thread::spawn(move || native_telegram::poll_loop(app2, st2, stop2));
        }
        map.insert(
            id.clone(),
            BridgeProc::NativeTelegram { stop, state },
        );
        remember_spec(spec);
        return Ok(format!("{id} arrancou (nativo Rust in-process)"));
    }

    // M5b: Matrix nativo Rust in-process (thread de /sync, sem processo Node).
    if spec.stdio && id == native_matrix::PROVIDER_ID && native_enabled {
        let stop = Arc::new(AtomicBool::new(false));
        let state = Arc::new(Mutex::new(native_matrix::MatrixState::new()));
        {
            let app2 = app.clone();
            let st2 = Arc::clone(&state);
            let stop2 = Arc::clone(&stop);
            std::thread::spawn(move || native_matrix::poll_loop(app2, st2, stop2));
        }
        map.insert(
            id.clone(),
            BridgeProc::NativeMatrix { stop, state },
        );
        remember_spec(spec);
        return Ok(format!("{id} arrancou (nativo Rust in-process)"));
    }

    // M5b: Email nativo Rust in-process (polling IMAP + SMTP, sem processo Node).
    if spec.stdio && id == native_email::PROVIDER_ID && native_enabled {
        let stop = Arc::new(AtomicBool::new(false));
        let state = Arc::new(Mutex::new(native_email::EmailState::new()));
        {
            let app2 = app.clone();
            let st2 = Arc::clone(&state);
            let stop2 = Arc::clone(&stop);
            std::thread::spawn(move || native_email::poll_loop(app2, st2, stop2));
        }
        map.insert(
            id.clone(),
            BridgeProc::NativeEmail { stop, state },
        );
        remember_spec(spec);
        return Ok(format!("{id} arrancou (nativo Rust in-process)"));
    }

    let root = app_data_root()?;
    let session_abs = resolve_session_dir(&root, spec.session_dir.as_deref())?;
    let proc_ = if spec.stdio {
        spawn_bridge_stdio(&id, spec.dir.clone(), session_abs, app.clone())?
    } else {
        BridgeProc::http(spawn_bridge(&id, spec.dir.clone(), session_abs)?)
    };
    let (pid, modo) = match &proc_ {
        BridgeProc::Process { child, .. } => (child.id(), if spec.stdio { "stdio" } else { "http" }),
        BridgeProc::NativeTelegram { .. } | BridgeProc::NativeMatrix { .. }
            | BridgeProc::NativeEmail { .. } => (0, "nativo"),
    };
    map.insert(id.clone(), proc_);
    remember_spec(spec);
    Ok(format!("{id} arrancou ({modo}, pid {pid})"))
}

/// Suspende/retoma todas as bridges locais geridas (opt-in para segundo plano).
/// Suspender mata as árvores de processos vivas e guarda os parâmetros de
/// arranque; retomar volta a arrancar exatamente essas contas (as que entretanto
/// foram paradas/desligadas pelo utilizador não voltam).
#[tauri::command]
fn set_bridges_suspended(
    suspended: bool,
    app: AppHandle,
    bridges: State<'_, Bridges>,
) -> Result<String, String> {
    let bridges = bridges.inner();
    let _lifecycle = bridges
        .lifecycle
        .lock()
        .map_err(|_| "estado bloqueado".to_string())?;

    if suspended {
        if bridges.suspended.load(Ordering::SeqCst) {
            return Ok("bridges já estavam suspensas".to_string());
        }
        let mut procs = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
        let mut specs = bridges.specs.lock().map_err(|_| "estado bloqueado".to_string())?;
        let mut suspended_specs = bridges
            .suspended_specs
            .lock()
            .map_err(|_| "estado bloqueado".to_string())?;
        bridges.suspended.store(true, Ordering::SeqCst);
        let mut stopped = 0usize;
        for (id, proc_) in procs.drain() {
            stopped += 1;
            if let Some(spec) = specs.remove(&id) {
                suspended_specs.insert(id.clone(), spec);
            }
            match proc_ {
                BridgeProc::Process { mut child, .. } => kill_child_tree(&mut child),
                BridgeProc::NativeTelegram { stop, .. }
                | BridgeProc::NativeMatrix { stop, .. }
                | BridgeProc::NativeEmail { stop, .. } => {
                    stop.store(true, Ordering::SeqCst);
                }
            }
        }
        Ok(format!("bridges suspensas ({stopped} paradas)"))
    } else {
        if !bridges.suspended.swap(false, Ordering::SeqCst) {
            return Ok("bridges já estavam ativas".to_string());
        }
        let specs: Vec<BridgeSpawnSpec> = {
            let mut pending = bridges
                .suspended_specs
                .lock()
                .map_err(|_| "estado bloqueado".to_string())?;
            pending.drain().map(|(_, spec)| spec).collect()
        };
        let mut started = 0usize;
        let mut errors: Vec<String> = Vec::new();
        for spec in specs {
            let id = spec.id.clone();
            match start_bridge_locked(spec, &app, bridges) {
                Ok(_) => started += 1,
                Err(err) => {
                    eprintln!("[bridges] retomar {id} falhou: {err}");
                    errors.push(format!("{id}: {err}"));
                }
            }
        }
        if errors.is_empty() {
            Ok(format!("bridges retomadas ({started})"))
        } else {
            Ok(format!(
                "bridges retomadas ({started}), falhas: {}",
                errors.join("; ")
            ))
        }
    }
}

/// Chamada RPC a uma bridge em modo stdio (mesmos métodos do dispatch do
/// harness: health, conversations, messages, send, edit, react, delete,
/// hide, getMedia, auth*). Bloqueia até à resposta da bridge (timeout 180s
/// para uploads/syncs lentos).
#[tauri::command]
async fn bridge_rpc(
    id: String,
    method: String,
    params: Option<Value>,
    bridges: State<'_, Bridges>,
) -> Result<Value, String> {
    // M5a: provider nativo despacha em memória (spawn_blocking), sem canal.
    let native_state = {
        let map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
        match map.get(&id) {
            Some(BridgeProc::NativeTelegram { state, .. }) => Some(Arc::clone(state)),
            _ => None,
        }
    };
    if let Some(state) = native_state {
        let params = params.unwrap_or(Value::Null);
        return tauri::async_runtime::spawn_blocking(move || {
            native_telegram::dispatch(&state, &method, params)
        })
        .await
        .map_err(|_| "tarefa de dispatch nativo falhou".to_string())?;
    }
    // M5b: provider Matrix nativo despacha em memória (spawn_blocking), sem canal.
    let matrix_state = {
        let map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
        match map.get(&id) {
            Some(BridgeProc::NativeMatrix { state, .. }) => Some(Arc::clone(state)),
            _ => None,
        }
    };
    if let Some(state) = matrix_state {
        let params = params.unwrap_or(Value::Null);
        return tauri::async_runtime::spawn_blocking(move || {
            native_matrix::dispatch(&state, &method, params)
        })
        .await
        .map_err(|_| "tarefa de dispatch nativo falhou".to_string())?;
    }
    // M5b: provider Email nativo despacha em memória (spawn_blocking), sem canal.
    let email_state = {
        let map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
        match map.get(&id) {
            Some(BridgeProc::NativeEmail { state, .. }) => Some(Arc::clone(state)),
            _ => None,
        }
    };
    if let Some(state) = email_state {
        let params = params.unwrap_or(Value::Null);
        return tauri::async_runtime::spawn_blocking(move || {
            native_email::dispatch(&state, &method, params)
        })
        .await
        .map_err(|_| "tarefa de dispatch nativo falhou".to_string())?;
    }
    let (stdin, pending, next_id) = {
        let map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
        let proc_ = map
            .get(&id)
            .ok_or_else(|| format!("bridge {id} não está a correr"))?;
        let BridgeProc::Process {
            stdin, pending, next_id, ..
        } = proc_
        else {
            return Err(format!("bridge {id} não foi arrancada em modo stdio"));
        };
        let stdin = stdin
            .clone()
            .ok_or_else(|| format!("bridge {id} não foi arrancada em modo stdio"))?;
        (stdin, Arc::clone(pending), Arc::clone(next_id))
    };
    let rpc_id = next_id.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = std::sync::mpsc::channel();
    pending
        .lock()
        .map_err(|_| "estado da bridge bloqueado".to_string())?
        .insert(rpc_id, tx);
    let req = json!({ "id": rpc_id, "method": method, "params": params.unwrap_or(Value::Null) });
    {
        let mut w = match stdin.lock() {
            Ok(w) => w,
            Err(_) => {
                if let Ok(mut m) = pending.lock() {
                    m.remove(&rpc_id);
                }
                return Err("stdin da bridge bloqueado".to_string());
            }
        };
        if let Err(e) = writeln!(w, "{req}") {
            if let Ok(mut m) = pending.lock() {
                m.remove(&rpc_id);
            }
            return Err(format!("falha a escrever para a bridge: {e}"));
        }
        let _ = w.flush();
    }
    // Espera bloqueante fora do executor async (mpsc + timeout de 180s).
    let pending_cleanup = Arc::clone(&pending);
    let joined = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(180))
    })
    .await;
    match joined {
        Ok(Ok(Ok(v))) => Ok(v),
        Ok(Ok(Err(e))) => Err(e),
        Ok(Err(std::sync::mpsc::RecvTimeoutError::Timeout)) => {
            if let Ok(mut m) = pending_cleanup.lock() {
                m.remove(&rpc_id);
            }
            Err("timeout (180s) à espera da bridge".to_string())
        }
        Ok(Err(_)) => Err("bridge terminou sem responder".to_string()),
        Err(_) => Err("tarefa de espera da bridge falhou".to_string()),
    }
}

#[tauri::command]
fn stop_bridge(id: String, bridges: State<'_, Bridges>) -> Result<String, String> {
    let bridges = bridges.inner();
    let _lifecycle = bridges
        .lifecycle
        .lock()
        .map_err(|_| "estado bloqueado".to_string())?;
    // Se a conta estava guardada por estar suspensa, parar remove-a da lista
    // de retoma (não deve voltar quando a app ficar visível).
    let suspended_removed = bridges
        .suspended_specs
        .lock()
        .map(|mut s| s.remove(&id).is_some())
        .unwrap_or(false);
    if let Ok(mut specs) = bridges.specs.lock() {
        specs.remove(&id);
    }
    let removed = {
        let mut map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
        map.remove(&id)
    };
    match removed {
        Some(BridgeProc::Process { mut child, .. }) => {
            kill_child_tree(&mut child);
            Ok(format!("{id} parado"))
        }
        Some(BridgeProc::NativeTelegram { stop, .. } | BridgeProc::NativeMatrix { stop, .. }
                        | BridgeProc::NativeEmail { stop, .. }) => {
            stop.store(true, Ordering::SeqCst);
            Ok(format!("{id} parado (nativo Rust)"))
        }
        None if suspended_removed => Ok(format!("{id} parado (estava suspenso)")),
        None => Ok(format!("{id} não estava a correr")),
    }
}

#[tauri::command]
fn bridge_status(id: String, bridges: State<'_, Bridges>) -> Result<bool, String> {
    let mut map = bridges.procs.lock().map_err(|_| "estado bloqueado".to_string())?;
    match map.get_mut(&id) {
        Some(BridgeProc::Process { child, .. }) => Ok(matches!(child.try_wait(), Ok(None))),
        Some(BridgeProc::NativeTelegram { stop, .. } | BridgeProc::NativeMatrix { stop, .. }
                        | BridgeProc::NativeEmail { stop, .. }) => {
            Ok(!stop.load(Ordering::SeqCst))
        }
        None => Ok(false),
    }
}

/// Cauda do log da bridge (mostrada na app quando o arranque falha).
/// Lê apenas os últimos 32 KiB do ficheiro (em vez do log inteiro) e devolve
/// os últimos 6000 caracteres — o mesmo que a app mostrava antes, sem carregar
/// logs potencialmente enormes para memória.
#[tauri::command]
fn bridge_logs(id: String) -> Result<String, String> {
    const LOG_TAIL_BYTES: u64 = 32 * 1024;
    const LOG_TAIL_CHARS: usize = 6000;
    let Ok(root) = app_data_root() else {
        return Ok(String::new());
    };
    let path = bridge_log_file(&root, &id);
    let Ok(mut file) = std::fs::File::open(&path) else {
        return Ok(String::new());
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(LOG_TAIL_BYTES);
    if start > 0 {
        file.seek(SeekFrom::Start(start))
            .map_err(|e| format!("falha a posicionar no log da bridge: {e}"))?;
    }
    let mut bytes = Vec::with_capacity((len - start) as usize);
    file.read_to_end(&mut bytes).map_err(|e| format!("falha a ler log da bridge: {e}"))?;
    let text = String::from_utf8_lossy(&bytes);
    let tail: String = text
        .chars()
        .rev()
        .take(LOG_TAIL_CHARS)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    Ok(tail)
}

/// Um ficheiro de pacote de extensão vindo do frontend (M4): o zip é lido
/// e validado em JS (zip.ts); aqui volta a validar-se tudo antes de escrever
/// em disco — o núcleo nunca confia nos paths que chegam pela webview.
#[derive(serde::Deserialize)]
struct ImportedFile {
    path: String,
    #[serde(rename = "contentBase64")]
    content_base64: String,
}

fn base64_value(b: u8) -> Result<u32, String> {
    match b {
        b'A'..=b'Z' => Ok((b - b'A') as u32),
        b'a'..=b'z' => Ok((b - b'a' + 26) as u32),
        b'0'..=b'9' => Ok((b - b'0' + 52) as u32),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err("base64 inválido num ficheiro do pacote".into()),
    }
}

fn decode_base64(text: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = text.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if clean.len() % 4 == 1 {
        return Err("base64 inválido num ficheiro do pacote".into());
    }
    let pad = clean.iter().rev().take_while(|&&b| b == b'=').count();
    if pad > 2 || clean[..clean.len().saturating_sub(pad)].contains(&b'=') {
        return Err("base64 inválido num ficheiro do pacote".into());
    }
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    for (i, chunk) in clean.chunks(4).enumerate() {
        let mut vals = [0u32; 4];
        for (j, &b) in chunk.iter().enumerate() {
            if b != b'=' {
                vals[j] = base64_value(b)?;
            }
        }
        let n = (vals[0] << 18) | (vals[1] << 12) | (vals[2] << 6) | vals[3];
        let bytes_out = if i == clean.chunks(4).count() - 1 { 3 - pad } else { 3 };
        out.push((n >> 16) as u8);
        if bytes_out > 1 {
            out.push((n >> 8) as u8);
        }
        if bytes_out > 2 {
            out.push(n as u8);
        }
    }
    Ok(out)
}

/// Path seguro dentro do pacote: mesmo contrato do zip.ts (relativo, sem
/// ".."/".", sem absolutos nem unidades).
fn encode_base64(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

/// Descarrega o pacote .zip de uma extensão no processo Rust (sem CORS da
/// webview): devolve os bytes em base64 para o frontend validar (SHA-256, zip)
/// e importar via `import_extension_files`. Limite 100 MB.
#[tauri::command]
fn download_extension_package(url: String) -> Result<String, String> {
    const MAX_PACKAGE_BYTES: u64 = 100 * 1024 * 1024;
    let clean = url.trim();
    if !(clean.starts_with("https://") || clean.starts_with("http://")) {
        return Err("URL de pacote inválida".into());
    }
    let client = reqwest::blocking::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .timeout(Duration::from_secs(180))
        .user_agent("Strawberry")
        .build()
        .map_err(|e| format!("cliente HTTP falhou: {e}"))?;
    let resp = client
        .get(clean)
        .send()
        .map_err(|e| format!("descarregar pacote falhou: {e}"))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(format!("http-{}", status.as_u16()));
    }
    if let Some(len) = resp.content_length() {
        if len > MAX_PACKAGE_BYTES {
            return Err("pacote de extensão excede 100 MB".into());
        }
    }
    let mut buf = Vec::new();
    resp.take(MAX_PACKAGE_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("ler pacote falhou: {e}"))?;
    if buf.len() as u64 > MAX_PACKAGE_BYTES {
        return Err("pacote de extensão excede 100 MB".into());
    }
    Ok(encode_base64(&buf))
}

/// Nome de ficheiro seguro para um anexo guardado: só o último segmento do
/// caminho (sem pastas nem unidades), sem caracteres de controlo nem os
/// reservados do Windows (`<>:"/\|?*`), sem pontos/espaços finais e longe do
/// limite de 255 bytes (trunca a base, mantendo a extensão).
fn sanitize_attachment_name(name: &str) -> Result<String, String> {
    let last = name.replace('\\', "/");
    let last = last.rsplit('/').next().unwrap_or_default();
    let mut clean: String = last
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect();
    while clean.ends_with(['.', ' ']) {
        clean.pop();
    }
    if clean.is_empty() || clean == "." || clean == ".." {
        return Err("nome de anexo inválido".into());
    }
    // Nomes reservados do Windows (CON, PRN, AUX, NUL, COM1-9, LPT1-9).
    let stem_upper = clean.split('.').next().unwrap_or_default().to_ascii_uppercase();
    let reserved = matches!(stem_upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((stem_upper.starts_with("COM") || stem_upper.starts_with("LPT"))
            && stem_upper.len() == 4
            && matches!(stem_upper.chars().last(), Some('1'..='9')));
    if reserved {
        clean = format!("_{clean}");
    }
    if clean.len() > 255 {
        let path = Path::new(&clean);
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default();
        let budget = 255_usize.saturating_sub(ext.len() + usize::from(!ext.is_empty()));
        let stem: String = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .chars()
            .take(budget)
            .collect();
        clean = if ext.is_empty() {
            stem
        } else {
            format!("{stem}.{ext}")
        };
        while clean.ends_with(['.', ' ']) {
            clean.pop();
        }
        if clean.is_empty() {
            return Err("nome de anexo inválido".into());
        }
    }
    Ok(clean)
}

/// Guarda um anexo descarregado na pasta de anexos da app
/// (`<app_data_dir>/attachments/`), em vez de o deixar ir para a pasta de
/// transferências do sistema. O conteúdo chega em base64 (mesmo codec dos
/// pacotes de extensão); o núcleo valida tudo antes de escrever — o nome é
/// sanitizado e, se já existir um ficheiro com o mesmo nome, grava-se com
/// ` (1)`, ` (2)`, … antes da extensão. Devolve o caminho final gravado.
#[tauri::command]
fn save_attachment(name: String, content_base64: String) -> Result<String, String> {
    const MAX_ATTACHMENT_BYTES: usize = 1024 * 1024 * 1024;
    let file_name = sanitize_attachment_name(&name)?;
    let data = decode_base64(&content_base64)?;
    if data.len() > MAX_ATTACHMENT_BYTES {
        return Err("anexo excede 1 GB".into());
    }
    let root = app_data_root()?;
    let dir = root.join("attachments");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("criar pasta de anexos falhou ({}): {e}", dir.display()))?;

    let path = Path::new(&file_name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("anexo");
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default();
    let mut candidate = dir.join(&file_name);
    let mut n = 1u32;
    while candidate.exists() {
        candidate = dir.join(if ext.is_empty() {
            format!("{stem} ({n})")
        } else {
            format!("{stem} ({n}).{ext}")
        });
        n += 1;
    }
    std::fs::write(&candidate, &data)
        .map_err(|e| format!("guardar anexo falhou ({}): {e}", candidate.display()))?;
    Ok(strip_verbatim_prefix(candidate).display().to_string())
}

/// Limites da cache local de media das bridges (Bridge v1.7): a bridge
/// escreve o anexo em `session/media/` e a app copia-o para uma cache própria
/// servida pelo asset protocol — o JSON-RPC nunca transporta bytes/base64.
const MAX_STAGED_MEDIA_BYTES: u64 = 256 * 1024 * 1024;
const MEDIA_CACHE_MAX_BYTES: u64 = 1024 * 1024 * 1024;
const MEDIA_CACHE_GRACE: Duration = Duration::from_secs(600);

#[derive(serde::Serialize)]
struct StagedMedia {
    path: String,
    version: u64,
    size_bytes: u64,
}

fn safe_cache_segment(raw: &str) -> String {
    let s: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if s.is_empty() || s.chars().all(|c| c == '.') {
        "conta".to_string()
    } else {
        s
    }
}

fn normalize_media_rel_path(relative_path: &str) -> Result<String, String> {
    let normalized = relative_path.trim().replace('\\', "/");
    if normalized.is_empty()
        || normalized.len() > 512
        || normalized.starts_with('/')
        || normalized.contains(':')
    {
        return Err("caminho de media inválido".into());
    }
    let segments: Vec<&str> = normalized.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() < 2
        || segments[0] != "media"
        || segments.iter().any(|s| *s == "." || *s == "..")
    {
        return Err("caminho de media fora de session/media recusado".into());
    }
    Ok(segments.join("/"))
}

/// Pasta absoluta da sessão de uma conta. O `sessionDir` guardado nos specs
/// vem do frontend como caminho relativo à pasta de dados da app — tem de ser
/// resolvido contra `app_data_root()` em todas as utilizações, nunca contra o
/// CWD do processo (no build empacotado o CWD não é a pasta de dados e o
/// `stage_bridge_media` falhava a validar `session/media`).
fn session_dir_from_spec(root: &Path, account_id: &str, session_dir: Option<&str>) -> Result<PathBuf, String> {
    if let Some(raw) = session_dir.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(root.join(normalize_session_rel(raw)?));
    }
    Ok(root
        .join(".strawberry-bridges")
        .join("sessions")
        .join(safe_cache_segment(account_id)))
}

fn session_dir_for_account(account_id: &str, bridges: &Bridges) -> Result<PathBuf, String> {
    let root = app_data_root()?;
    let spec_dir = bridges
        .specs
        .lock()
        .ok()
        .and_then(|specs| specs.get(account_id).and_then(|s| s.session_dir.clone()));
    session_dir_from_spec(&root, account_id, spec_dir.as_deref())
}

/// Bridge v1.7: copia um ficheiro devolvido por `getMediaFile` (relativo à
/// sessão da conta, sempre dentro de `media/`) para a cache da app e devolve
/// o caminho absoluto para o frontend servir via `convertFileSrc`.
#[tauri::command]
fn stage_bridge_media(
    account_id: String,
    relative_path: String,
    bridges: State<'_, Bridges>,
) -> Result<StagedMedia, String> {
    let rel = normalize_media_rel_path(&relative_path)?;
    let session_dir = session_dir_for_account(&account_id, &bridges)?;
    let media_dir = session_dir.join("media");
    let media_dir_canon = media_dir
        .canonicalize()
        .map_err(|e| format!("pasta media da sessão inválida: {e}"))?;
    let file_canon = session_dir
        .join(&rel)
        .canonicalize()
        .map_err(|e| format!("ficheiro de media não encontrado: {e}"))?;
    if !file_canon.starts_with(&media_dir_canon) || !file_canon.is_file() {
        return Err("ficheiro de media fora de session/media recusado".into());
    }
    let meta = std::fs::metadata(&file_canon).map_err(|e| format!("media inválida: {e}"))?;
    let size = meta.len();
    if size > MAX_STAGED_MEDIA_BYTES {
        return Err(format!("media excede o limite de {} MiB", MAX_STAGED_MEDIA_BYTES / 1048576));
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    rel.hash(&mut hasher);
    size.hash(&mut hasher);
    modified.hash(&mut hasher);
    let digest = hasher.finish();
    let ext: String = file_canon
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| !e.is_empty() && e.len() <= 10 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or("bin")
        .to_ascii_lowercase();
    let cache_root = app_data_root()?.join("media-cache");
    let dir = cache_root.join(safe_cache_segment(&account_id));
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("criar cache de media falhou ({}): {e}", dir.display()))?;
    let dest = dir.join(format!("{digest:016x}-{size}.{ext}"));
    if !dest.exists() {
        let tmp = dir.join(format!("{digest:016x}-{size}.{ext}.tmp"));
        std::fs::copy(&file_canon, &tmp)
            .map_err(|e| format!("copiar media para cache falhou: {e}"))?;
        if let Err(e) = std::fs::rename(&tmp, &dest) {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("mover media para cache falhou: {e}"));
        }
        prune_media_cache_dir(&dir);
    }
    Ok(StagedMedia {
        path: strip_verbatim_prefix(dest).display().to_string(),
        version: digest,
        size_bytes: size,
    })
}

fn prune_media_cache_dir(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let now = SystemTime::now();
    let mut files: Vec<(PathBuf, SystemTime, u64)> = Vec::new();
    let mut total = 0u64;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        total = total.saturating_add(meta.len());
        files.push((path, modified, meta.len()));
    }
    if total <= MEDIA_CACHE_MAX_BYTES {
        return;
    }
    files.sort_by_key(|(_, modified, _)| *modified);
    for (path, modified, len) in files {
        if total <= MEDIA_CACHE_MAX_BYTES {
            break;
        }
        let fresh = now
            .duration_since(modified)
            .map(|age| age < MEDIA_CACHE_GRACE)
            .unwrap_or(false);
        if fresh {
            continue;
        }
        if std::fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

/// Limpa a cache de media da app (conta específica ou todas).
#[tauri::command]
fn clear_bridge_media_cache(account_id: Option<String>) -> Result<(), String> {
    let cache_root = app_data_root()?.join("media-cache");
    match account_id {
        Some(account) => {
            let dir = cache_root.join(safe_cache_segment(&account));
            match std::fs::remove_dir_all(&dir) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(e) => Err(format!("limpar cache de media falhou: {e}")),
            }
        }
        None => {
            match std::fs::remove_dir_all(&cache_root) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(format!("limpar cache de media falhou: {e}")),
            }
            let _ = std::fs::create_dir_all(&cache_root);
            Ok(())
        }
    }
}

/// Path seguro dentro do pacote: mesmo contrato do zip.ts (relativo, sem
/// ".."/".", sem absolutos nem unidades).
fn validate_import_path(path: &str) -> Result<(), String> {
    if path.is_empty() || path.len() > 512 || path.starts_with('/') || path.contains('\\') {
        return Err(format!("caminho inseguro no pacote: {path}"));
    }
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        return Err(format!("caminho inseguro no pacote: {path}"));
    }
    for seg in path.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(format!("caminho inseguro no pacote: {path}"));
        }
    }
    Ok(())
}

/// Importa um pacote de extensão já lido/validado no frontend (M4): escreve
/// os ficheiros em `.strawberry-extensions/<id>/` (dentro da pasta de dados
/// da app, que `resolve_bridge_dir` aceita) via pasta de staging — em caso de
/// erro nada fica a meio. Reimportar o mesmo id substitui a pasta anterior.
/// Devolve o `localBridgeDir` relativo a gravar no registo da extensão.
/// Id no mesmo formato do ID_RE dos manifestos: [a-z0-9][a-z0-9.-]+
fn validate_extension_id(id: &str) -> Result<(), String> {
    let mut chars = id.chars();
    let first_ok = chars.next().is_some_and(|c| c.is_ascii_alphanumeric());
    let rest_ok = id.chars().nth(1).is_some()
        && id
            .chars()
            .skip(1)
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    if id.len() < 2 || !first_ok || !rest_ok {
        return Err(format!("id de extensão inválido: {id}"));
    }
    Ok(())
}

/// Lê o `manifest.json` da pasta instalada de uma extensão (`.strawberry-
/// extensions/<id>/manifest.json`, dentro da pasta de dados da app). Devolve
/// `None` se a pasta/ficheiro não existir; usado no arranque para atualizar
/// metadados novos do manifesto (ex.: `formatting`) sem reinstalar o pacote.
#[tauri::command]
fn read_extension_manifest(id: String) -> Result<Option<String>, String> {
    const MAX_MANIFEST_BYTES: u64 = 512 * 1024;
    validate_extension_id(&id)?;
    let root = app_data_root()?;
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("pasta de dados da app inválida: {e}"))?;
    let candidate = root_canon
        .join(".strawberry-extensions")
        .join(&id)
        .join("manifest.json");
    let metadata = match std::fs::metadata(&candidate) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("ler manifesto falhou: {e}")),
    };
    if !metadata.is_file() {
        return Err("manifesto da extensão não é um ficheiro".into());
    }
    if metadata.len() > MAX_MANIFEST_BYTES {
        return Err("manifesto da extensão demasiado grande (máx. 512 KB)".into());
    }
    let manifest_canon = candidate
        .canonicalize()
        .map_err(|e| format!("manifesto da extensão inválido: {e}"))?;
    if !manifest_canon.starts_with(&root_canon) {
        return Err("manifesto fora da pasta de dados da app recusado".into());
    }
    let text = std::fs::read_to_string(&manifest_canon)
        .map_err(|e| format!("ler manifesto falhou: {e}"))?;
    Ok(Some(text))
}

#[tauri::command]
fn import_extension_files(id: String, files: Vec<ImportedFile>) -> Result<String, String> {
    validate_extension_id(&id)?;
    if files.is_empty() || files.len() > 1000 {
        return Err("pacote de extensão vazio ou demasiado grande".into());
    }

    let root = app_data_root()?;
    let ext_root = root.join(".strawberry-extensions");
    let staging = ext_root.join(format!(".staging-{id}"));
    if staging.exists() {
        std::fs::remove_dir_all(&staging).map_err(|e| format!("limpeza do staging falhou: {e}"))?;
    }
    std::fs::create_dir_all(&staging).map_err(|e| format!("criar pasta de staging falhou: {e}"))?;

    // Qualquer erro a partir daqui limpa o staging (nada fica a meio).
    let write_result = (|| -> Result<(), String> {
        let mut total: usize = 0;
        let mut has_entrypoint = false;
        for file in &files {
            validate_import_path(&file.path)?;
            let data = decode_base64(&file.content_base64)?;
            total += data.len();
            if total > 100 * 1024 * 1024 {
                return Err("pacote de extensão excede 100 MB".into());
            }
            if is_bridge_entrypoint(&file.path) {
                has_entrypoint = true;
            }
            let dest = staging.join(&file.path);
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("criar pastas do pacote falhou: {e}"))?;
            }
            std::fs::write(&dest, &data).map_err(|e| format!("escrever {} falhou: {e}", file.path))?;
            // Um binário vindo de zip perde o bit de execução (Unix): repô-lo
            // para o arranque direto do sidecar não falhar com permissão negada.
            #[cfg(unix)]
            if file.path == "server" || file.path == "server.exe" {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o755))
                    .map_err(|e| format!("tornar {} executável falhou: {e}", file.path))?;
            }
        }
        if !has_entrypoint {
            return Err("pacote sem entrypoint na raiz (server.mjs/server/server.exe)".into());
        }
        Ok(())
    })();
    if let Err(e) = write_result {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(e);
    }

    let dest = ext_root.join(&id);
    if dest.exists() {
        // Reimportação substitui a versão anterior (fecha a extensão antes
        // se a pasta estiver em uso pelo processo da bridge).
        std::fs::remove_dir_all(&dest).map_err(|e| {
            let _ = std::fs::remove_dir_all(&staging);
            format!("substituir a pasta da extensão falhou: {e}")
        })?;
    }
    std::fs::rename(&staging, &dest).map_err(|e| {
        let _ = std::fs::remove_dir_all(&staging);
        format!("mover pacote para o destino falhou: {e}")
    })?;
    Ok(format!(".strawberry-extensions/{id}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Tem de ser o primeiro plugin: um segundo arranque reabre a janela
    // da instância que já está na bandeja em vez de duplicar a app. Só existe
    // no desktop (o plugin não expõe `init` em Android/iOS).
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        background::show_main_window(app);
    }));
    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init());
    // Actualização automática: só desktop (no mobile estes plugins não
    // actuam; o frontend também guarda a chamada por plataforma/produção).
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());
    let app = builder
        .setup(|app| {
            init_app_data_root(&app.handle()).map_err(|e| {
                std::io::Error::new(std::io::ErrorKind::Other, e)
            })?;
            // Media das bridges stdio é servida como ficheiro local (asset://)
            // a partir de uma cache gerida pela app — nunca base64 pelo RPC.
            if let Ok(root) = app_data_root() {
                let media_cache = root.join("media-cache");
                if let Err(e) = std::fs::create_dir_all(&media_cache) {
                    eprintln!("[media] criar cache de media falhou: {e}");
                } else if let Err(e) = app.asset_protocol_scope().allow_directory(&media_cache, true) {
                    eprintln!("[media] permitir cache de media no asset protocol falhou: {e}");
                }
            }
            // Bandeja do sistema para o modo de fundo (desktop). Se falhar
            // (ex.: ambiente sem bandeja), fechar a janela termina como antes.
            match background::setup_tray(app.handle()) {
                Ok(()) => {
                    if let Some(state) = app.try_state::<background::BackgroundState>() {
                        state.mark_tray_ready();
                    }
                }
                Err(e) => eprintln!("[background] bandeja indisponível: {e}"),
            }
            Ok(())
        })
        .manage(Bridges::new())
        .manage(background::BackgroundState::default())
        .invoke_handler(tauri::generate_handler![
            start_bridge,
            stop_bridge,
            bridge_status,
            bridge_logs,
            bridge_rpc,
            download_extension_package,
            save_attachment,
            read_extension_manifest,
            import_extension_files,
            set_bridges_suspended,
            stage_bridge_media,
            clear_bridge_media_cache,
            prepare_for_update,
            app_badge::set_app_badge_count,
            background::set_background_preferences
        ])
        .build(tauri::generate_context!())
        .expect("error while building Strawberry");

    app.run(|handle, event| {
        // Modo de fundo: fechar a janela principal liberta o WebView (para
        // poupar RAM) e mantém a app na bandeja; só o Rust e as bridges ficam
        // vivos a receber mensagens. "Sair" na bandeja usa app.exit(0) e não
        // passa por aqui.
        match event {
            RunEvent::WindowEvent {
                ref label,
                event: tauri::WindowEvent::CloseRequested { ref api, .. },
                ..
            } if label == "main" && background::should_hide_on_close(handle) => {
                api.prevent_close();
                background::hide_to_background(handle);
            }
            // Sem janelas o Tauri pede para terminar; com o modo de fundo
            // ativo (bandeja pronta, utilizador não escolheu "Sair") fica vivo.
            RunEvent::ExitRequested { ref api, code, .. }
                if code.is_none() && background::should_prevent_exit(handle) =>
            {
                api.prevent_exit();
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => background::show_main_window(handle),
            _ => {}
        }

        // Ao fechar a app, parar todas as bridges geridas (sem órfãos).
        if matches!(event, RunEvent::Exit) {
            // Não deixar o badge preso no taskbar/dock depois de fechar.
            app_badge::clear_app_badge(handle);
            if let Some(state) = handle.try_state::<Bridges>() {
                stop_all_bridges(state.inner());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("strawberry-{name}-{}-{stamp}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("criar pasta temporária");
        dir
    }

    #[test]
    fn session_dir_from_spec_resolve_contra_root() {
        let root = temp_root("session-root");
        let rel = ".strawberry-bridges/sessions/com.strawberry.whatsapp";
        let resolved = session_dir_from_spec(&root, "ignorado", Some(rel)).expect("resolver sessão");
        assert_eq!(resolved, root.join(".strawberry-bridges/sessions/com.strawberry.whatsapp"));
        assert!(resolved.is_absolute(), "o caminho usado pelo stage tem de ser absoluto");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn session_dir_from_spec_aceita_barras_windows_sem_escapar() {
        let root = temp_root("session-win");
        let rel = r".strawberry-bridges\sessions\conta";
        let resolved = session_dir_from_spec(&root, "ignorado", Some(rel)).expect("resolver sessão");
        assert_eq!(resolved, root.join(".strawberry-bridges").join("sessions").join("conta"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn session_dir_from_spec_usa_default_sem_session_dir() {
        let root = temp_root("session-default");
        let resolved = session_dir_from_spec(&root, "com.strawberry.whatsapp", None)
            .expect("resolver sessão default");
        assert_eq!(
            resolved,
            root.join(".strawberry-bridges")
                .join("sessions")
                .join("com.strawberry.whatsapp")
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn session_dir_from_spec_recusa_caminhos_invalidos() {
        let root = temp_root("session-invalid");
        for raw in ["../fora", "/absoluto", "C:/Users/eu", r"..\fora"] {
            assert!(
                session_dir_from_spec(&root, "conta", Some(raw)).is_err(),
                "sessionDir {raw:?} devia ser recusado"
            );
        }
        let _ = std::fs::remove_dir_all(&root);
    }
}
