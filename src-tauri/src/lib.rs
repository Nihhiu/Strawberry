use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use tauri::{Manager, RunEvent, State};

/// Supervisor central das bridges locais (Fase 3, arranques automáticos).
///
/// Cada extensão continua a ter o seu processo/porta localhost (isolamento),
/// mas o utilizador não gere terminais: ao ligar uma extensão na app, o
/// núcleo arranca a bridge declarada no manifesto (`localBridgeDir`); ao
/// desligá-la/removê-la — e quando a app fecha — pára-a (árvore de
/// processos no Windows, para não deixar netos órfãos como o signal-cli).
/// Em dev usa o Node do sistema (`node <dir>/server.mjs`); o empacotamento
/// com binários próprios é a Fase Rust seguinte.
struct Bridges(Mutex<HashMap<String, Child>>);

/// Fallback id -> pasta da bridge, para manifestos persistidos antigos sem
/// `localBridgeDir`. Manifestos novos declaram a pasta no próprio manifesto.
fn bridge_script(id: &str) -> Option<&'static str> {
    match id {
        "com.strawberry.echo" => Some("samples/echo-bridge"),
        "com.strawberry.telegram" => Some("bridges/telegram-bot"),
        "com.strawberry.matrix" => Some("bridges/matrix"),
        "com.strawberry.email" => Some("bridges/email"),
        "com.strawberry.whatsapp" => Some("bridges/whatsapp"),
        "com.strawberry.signal" => Some("bridges/signal"),
        "com.strawberry.instagram" => Some("bridges/instagram"),
        "com.strawberry.messenger" => Some("bridges/messenger"),
        _ => None,
    }
}

/// Raiz do projeto: sobe a partir do cwd e do executável até encontrar `bridges/`.
fn project_root() -> Result<PathBuf, String> {
    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        starts.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            starts.push(dir.to_path_buf());
        }
    }
    for start in starts {
        let mut dir: Option<PathBuf> = Some(start);
        for _ in 0..8 {
            let Some(d) = dir else { break };
            if d.join("bridges").is_dir() && d.join("scripts").is_dir() {
                return Ok(d);
            }
            dir = d.parent().map(|p| p.to_path_buf());
        }
    }
    Err("raiz do projeto não encontrada (esperado correr em dev, dentro do repo)".into())
}

/// Resolve e valida a pasta da bridge: tem de ficar dentro da raiz do
/// projeto e conter `server.mjs`. O manifesto declara a pasta; o mapa
/// builtin é apenas fallback para extensões já instaladas.
fn resolve_bridge_dir(id: &str, dir: Option<String>) -> Result<PathBuf, String> {
    let root = project_root()?;
    let rel = dir
        .filter(|d| !d.trim().is_empty())
        .or_else(|| bridge_script(id).map(str::to_string))
        .ok_or_else(|| {
            format!(
                "extensão {id} sem bridge local declarada no manifesto (localBridgeDir) — \
                 arranca a bridge manualmente e usa Ligar"
            )
        })?;
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("raiz do projeto inválida: {e}"))?;
    let candidate = root.join(&rel);
    let dir_canon = candidate
        .canonicalize()
        .map_err(|_| format!("pasta da bridge não encontrada: {}", candidate.display()))?;
    if !dir_canon.starts_with(&root_canon) {
        return Err(format!(
            "localBridgeDir fora do projeto recusado: {}",
            candidate.display()
        ));
    }
    Ok(dir_canon)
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

fn spawn_bridge(id: &str, dir: Option<String>) -> Result<Child, String> {
    let root = project_root()?;
    let dir = resolve_bridge_dir(id, dir)?;
    let script = dir.join("server.mjs");
    if !script.is_file() {
        return Err(format!("script da bridge não encontrado: {}", script.display()));
    }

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

    let mut cmd = Command::new("node");
    cmd.arg(&script)
        .current_dir(&dir)
        .stdin(Stdio::null())
        .stdout(stdout)
        .stderr(stderr);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map_err(|e| format!("falha ao arrancar `node ${}`: {e} (Node está no PATH?)", script.display()))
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

#[tauri::command]
fn start_bridge(id: String, dir: Option<String>, bridges: State<'_, Bridges>) -> Result<String, String> {
    let mut map = bridges.0.lock().map_err(|_| "estado bloqueado".to_string())?;
    if let Some(child) = map.get_mut(&id) {
        match child.try_wait() {
            Ok(Some(_)) => { /* morreu entretanto: rearrancar abaixo */ }
            Ok(None) => return Ok(format!("{id} já estava a correr (pid {})", child.id())),
            Err(_) => { /* estado incerto: rearrancar */ }
        }
    }
    let child = spawn_bridge(&id, dir)?;
    let pid = child.id();
    map.insert(id.clone(), child);
    Ok(format!("{id} arrancou (pid {pid})"))
}

#[tauri::command]
fn stop_bridge(id: String, bridges: State<'_, Bridges>) -> Result<String, String> {
    let mut map = bridges.0.lock().map_err(|_| "estado bloqueado".to_string())?;
    match map.remove(&id) {
        Some(mut child) => {
            kill_child_tree(&mut child);
            Ok(format!("{id} parado"))
        }
        None => Ok(format!("{id} não estava a correr")),
    }
}

#[tauri::command]
fn bridge_status(id: String, bridges: State<'_, Bridges>) -> Result<bool, String> {
    let mut map = bridges.0.lock().map_err(|_| "estado bloqueado".to_string())?;
    match map.get_mut(&id) {
        Some(child) => Ok(matches!(child.try_wait(), Ok(None))),
        None => Ok(false),
    }
}

/// Cauda do log da bridge (mostrada na app quando o arranque falha).
#[tauri::command]
fn bridge_logs(id: String) -> Result<String, String> {
    let Ok(root) = project_root() else {
        return Ok(String::new());
    };
    let path = bridge_log_file(&root, &id);
    let Ok(mut file) = std::fs::File::open(&path) else {
        return Ok(String::new());
    };
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).map_err(|e| format!("falha a ler log da bridge: {e}"))?;
    let text = String::from_utf8_lossy(&bytes);
    let tail: String = text.chars().rev().take(6000).collect::<String>().chars().rev().collect();
    Ok(tail)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(Bridges(Mutex::new(HashMap::new())))
        .invoke_handler(tauri::generate_handler![
            start_bridge,
            stop_bridge,
            bridge_status,
            bridge_logs
        ])
        .build(tauri::generate_context!())
        .expect("error while building Strawberry");

    app.run(|handle, event| {
        // Ao fechar a app, parar todas as bridges geridas (sem órfãos).
        if matches!(event, RunEvent::Exit) {
            if let Some(state) = handle.try_state::<Bridges>() {
                if let Ok(mut map) = state.0.lock() {
                    for (_, mut child) in map.drain() {
                        kill_child_tree(&mut child);
                    }
                }
            }
        }
    });
}
