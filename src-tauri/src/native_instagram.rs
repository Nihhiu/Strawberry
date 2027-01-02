// Strawberry — Instagram nativo Rust in-process (Android, WS-HOST Wave 1).
//
// O núcleo é a lib `strawberry_extension_instagram` (repo irmão, contrato
// congelado em `.coordination/android-extensions/ws-ig-core.md` §4.1/§4.2):
// o host só consome `Core`/`CoreConfig`/`EventSink` (+ `BridgeError` via
// `dispatch_typed`). A dep entra SÓ para `target_os = "android"` (ver
// `Cargo.toml`); fora do Android este módulo é um stub honesto — `start`
// devolve "não suportado nesta plataforma" e nunca constrói core nenhum.
// O caminho desktop (sidecar `Process` em `lib.rs`) fica intacto: em
// `lib.rs` a interceção nativa só existe sob `cfg(target_os = "android")`.
//
// Eventos: a lib IG já chama `sink.emit("event", params)` em todos os
// broadcasts (ver `state.rs` da extensão: `emit("event", …)`), com o mesmo
// `params` que ia para NDJSON/SSE. O sink aqui só encaminha esse `params`
// para o evento Tauri `bridge_event_name(PROVIDER_ID)` — sem duplicar o
// method nem embrulhar outra vez (o frontend escuta o payload diretamente,
// como no caminho stdio `Process`).
//
// Kill-switch: `STRAWBERRY_NATIVE_EXT=0` desliga o arranque nativo também
// no Android, com erro claro e SEM fallback silencioso para `Process`
// (no Android o `localBridgeDir` sintético do frontend não tem binário).
// Protocolo bridge v1.7 inalterado; `transport` do manifesto continua
// `"sidecar"` (§4.4). Foreground-only v1: sem foreground service.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;

#[cfg(target_os = "android")]
use tauri::{AppHandle, Emitter};

/// Id do provider Instagram (manifesto da extensão; `NativeInstagram` no host).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub const PROVIDER_ID: &str = "com.strawberry.instagram";

/// Erro honesto do stub fora de Android (substring exigida pelo contrato §4.2).
#[cfg(not(target_os = "android"))]
pub const UNSUPPORTED_MSG: &str =
    "Instagram nativo não suportado nesta plataforma (só Android); no desktop usa o sidecar";

/// Kill-switch do nativo Android: `STRAWBERRY_NATIVE_EXT=0` desliga.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn native_ext_disabled() -> bool {
    std::env::var("STRAWBERRY_NATIVE_EXT").is_ok_and(|v| v.trim() == "0")
}

/// Intervalo de polling como no binário desktop da extensão
/// (`INSTAGRAM_POLL_MS`; ausente = 60 000 ms; parse falhado = 0, como lá).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn poll_ms_from_env() -> u64 {
    match std::env::var("INSTAGRAM_POLL_MS") {
        Err(_) => 60_000,
        Ok(v) => v.trim().parse::<u64>().unwrap_or(0),
    }
}

/// Base da API como no binário desktop (`INSTAGRAM_API_BASE` ou a oficial).
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn api_base_from_env() -> String {
    match std::env::var("INSTAGRAM_API_BASE") {
        Ok(v) if !v.trim().is_empty() => v.trim().trim_end_matches('/').to_string(),
        _ => "https://www.instagram.com".to_string(),
    }
}

/// Pasta de sessão de recurso quando o arranque não traz `sessionDir`
/// (o frontend traz sempre, via `accountSessionDir`): espelha
/// `.strawberry-bridges/sessions/<id seguro>` da store TS, sob a raiz
/// de dados já validada pelo host.
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub fn fallback_session_dir(root: &Path, account_id: &str) -> PathBuf {
    let safe: String = account_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    root.join(".strawberry-bridges").join("sessions").join(safe)
}

/// Estado partilhado da bridge nativa (variante `NativeInstagram` em `lib.rs`).
/// Fora de Android nunca é construído pelo `start` stub — só existe para a
/// variante compilar com os mesmos helpers nos dois mundos.
pub struct InstagramState {
    stopped: Arc<AtomicBool>,
    #[cfg(target_os = "android")]
    core: Arc<strawberry_extension_instagram::Core>,
}

/// Sink da lib IG → evento Tauri da bridge. Ver nota de eventos no topo:
/// a lib já entrega `method == "event"` com o payload final; aqui só se
/// reemite o `params` (nada de embrulhar `{"method":…,"params":…}` outra vez).
#[cfg(target_os = "android")]
struct TauriSink {
    app: AppHandle,
}

#[cfg(target_os = "android")]
impl strawberry_extension_instagram::EventSink for TauriSink {
    fn emit(&self, method: &str, params: Value) {
        if method == "event" {
            let _ = self
                .app
                .emit(&crate::bridge_event_name(PROVIDER_ID), params);
        }
    }
}

/// Arranca o core IG nativo (só Android): constrói `Core` com o
/// `session_dir` já resolvido/validado pelo host (`resolve_session_dir`,
/// sob `app_data_root`), `poll_ms`/`api_base` dos envs do binário, e liga
/// a thread de polling própria do core (`core.start()`, idempotente).
///
/// Fora de Android este `start` é o stub honesto do contrato: devolve
/// sempre erro claro (e nem usa AppHandle — daí a assinatura sem ele neste
/// ramo; em `lib.rs` a interceção só é chamada sob `cfg(android)`).
#[cfg(target_os = "android")]
pub fn start(
    app: &AppHandle,
    account_id: &str,
    session_dir: PathBuf,
) -> Result<Arc<InstagramState>, String> {
    if native_ext_disabled() {
        return Err("Instagram nativo desativado por STRAWBERRY_NATIVE_EXT=0 \
             (sem fallback para sidecar no Android: o localBridgeDir sintético não tem binário)"
            .to_string());
    }
    std::fs::create_dir_all(&session_dir).map_err(|e| {
        format!(
            "criar pasta de sessão do Instagram falhou ({}): {e}",
            session_dir.display()
        )
    })?;
    let mut cfg =
        strawberry_extension_instagram::CoreConfig::new(session_dir, account_id.to_string());
    cfg.poll_ms = poll_ms_from_env();
    cfg.api_base = api_base_from_env();
    let sink: Arc<dyn strawberry_extension_instagram::EventSink> =
        Arc::new(TauriSink { app: app.clone() });
    let core = strawberry_extension_instagram::Core::new(cfg, sink)?;
    core.start();
    Ok(Arc::new(InstagramState {
        stopped: Arc::new(AtomicBool::new(false)),
        core: Arc::new(core),
    }))
}

/// Stub honesto fora de Android: o start nativo devolve erro claro.
/// (O desktop nem chega aqui — a interceção em `lib.rs` é `cfg(android)`,
/// e o IG desktop continua no caminho `Process`/sidecar atual.)
#[cfg(not(target_os = "android"))]
#[allow(dead_code)]
pub fn start(_account_id: &str, _session_dir: PathBuf) -> Result<Arc<InstagramState>, String> {
    Err(UNSUPPORTED_MSG.to_string())
}

/// Despacha um método da bridge v1.7 para o core IG.
///
/// Usa `dispatch_typed` e mapeia `BridgeError{status, message}` para só a
/// mensagem: é exatamente o que o caminho `Process` stdio já faz ao ler a
/// resposta (`error.message` em `lib.rs`), e é o formato que `bridge_rpc`
/// devolve ao frontend — logo, sem mudança de contrato para a UI. O código
/// de estado fica disponível para quem precisar via `dispatch_typed`.
pub fn dispatch(state: &InstagramState, method: &str, params: Value) -> Result<Value, String> {
    #[cfg(target_os = "android")]
    {
        let params = if params.is_null() {
            serde_json::json!({})
        } else {
            params
        };
        state
            .core
            .dispatch_typed(method, params)
            .map_err(|e| e.message)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (state, method, params);
        Err(UNSUPPORTED_MSG.to_string())
    }
}

/// Para o core: marca parado e chama `core.stop()` (sinaliza + join da
/// thread de polling; seguro chamar 2×). Chamado em todos os caminhos de
/// paragem (`stop_bridge`, `stop_all_bridges`, suspensão) para não deixar
/// a thread de polling órfã. Fora de Android só marca a flag (o estado
/// nunca é construído lá).
pub fn stop(state: &InstagramState) {
    state.stopped.store(true, Ordering::SeqCst);
    #[cfg(target_os = "android")]
    state.core.stop();
}

/// Verdadeiro se o estado já foi parado (`bridge_status`/já-a-correr).
pub fn is_stopped(state: &InstagramState) -> bool {
    state.stopped.load(Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fallback_session_dir_espelha_a_store_ts() {
        assert_eq!(
            fallback_session_dir(Path::new("/root"), "com.strawberry.instagram~2"),
            Path::new("/root").join(".strawberry-bridges/sessions/com.strawberry.instagram_2")
        );
        // poll_ms/api_base do binário resolvem sem env e sem panic caminho.
        let _ = poll_ms_from_env();
    }

    #[test]
    fn api_base_default() {
        let base = api_base_from_env();
        assert!(!base.is_empty());
        assert!(!base.ends_with('/'));
    }

    #[cfg(not(target_os = "android"))]
    #[test]
    fn start_fora_de_android_devolve_erro_honesto() {
        let err = start(PROVIDER_ID, PathBuf::from(".")).err().unwrap();
        assert!(
            err.contains("não suportado nesta plataforma"),
            "erro fora de Android tem de ser honesto e claro: {err}"
        );
        // dispatch do stub também devolve o mesmo erro honesto (estado
        // construído só para o teste — em produção nunca existe no desktop).
        let state = InstagramState {
            stopped: Arc::new(AtomicBool::new(false)),
        };
        let err = dispatch(&state, "health", serde_json::json!({})).unwrap_err();
        assert!(err.contains("não suportado nesta plataforma"), "{err}");
        assert!(!is_stopped(&state));
        stop(&state);
        assert!(is_stopped(&state));
    }
}
