//! Login web genérico (CONTRACT §4): abre uma janela com a URL externa
//! indicada pelo manifesto da extensão e devolve, como string de cookie,
//! o jar completo dos domínios permitidos quando todos os cookies pedidos
//! estiverem presentes (gate): os pedidos primeiro, pela ordem do
//! manifesto, seguidos dos restantes cookies desses domínios. Há
//! provedores cuja sessão só autentica com o jar inteiro que a WebView
//! tem, não só com os cookies obrigatórios declarados no manifesto.
//!
//! 100% genérico: `url`, `domains` e `cookies` vêm do frontend/manifesto.
//! Nenhum nome de provider, domínio concreto ou nome de cookie vive aqui.
//!
//! Leitura de cookies: API pública do Tauri 2.13 —
//! `WebviewWindow::cookies()` devolve todos os cookies da store nativa,
//! **incluindo HTTP-only** (ver `tauri::WebviewWindow::cookies`). Não se usa
//! `document.cookie` por eval (não vê HTTP-only) nem `webview2-com` direto.
//!
//! Threading (Windows): a doc do Tauri avisa que `cookies()` faz deadlock em
//! comandos síncronos/handlers (“use `async` commands and separate threads”)
//! e que a criação síncrona de janelas em handlers também faz deadlock
//! (padrão de `background.rs`). Por isso este comando é `async`, a janela é
//! criada numa thread própria e o poll corre em `spawn_blocking`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

const WINDOW_LABEL: &str = "web-login";

const ERR_CANCELLED: &str = "web-login-cancelled";
const ERR_ALREADY_OPEN: &str = "web-login-already-open";
#[allow(dead_code)] // usado no ramo não-Windows; morto nesta plataforma
const ERR_UNSUPPORTED: &str = "web-login-unsupported";
const ERR_INVALID: &str = "web-login-invalid";

/// Guarda de concorrência: só um login web de cada vez.
static OPEN: AtomicBool = AtomicBool::new(false);

struct OpenGuard;

impl OpenGuard {
    fn acquire() -> Result<Self, String> {
        OPEN.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .map(|_| OpenGuard)
            .map_err(|_| ERR_ALREADY_OPEN.to_string())
    }
}

impl Drop for OpenGuard {
    fn drop(&mut self) {
        OPEN.store(false, Ordering::SeqCst);
    }
}

/// Normaliza um domínio/hostname para matching: trim, minúsculas e sem o
/// ponto inicial opcional (cookies de domínio `.exemplo.com` == `exemplo.com`).
fn normalize_domain(domain: &str) -> String {
    domain.trim().trim_start_matches('.').to_ascii_lowercase()
}

/// `candidate` casa um dos domínios permitidos se for igual ou subdomínio
/// de algum deles (case-insensitive; ponto inicial ignorado nos dois lados).
/// Ex.: domínios `["exemplo.com"]` aceitam `exemplo.com` e `www.exemplo.com`,
/// mas não `exemplo.com.evil.com` nem `evil-exemplo.com`.
fn domain_matches(candidate: &str, allowed: &[String]) -> bool {
    let candidate = normalize_domain(candidate);
    if candidate.is_empty() {
        return false;
    }
    allowed.iter().any(|domain| {
        let domain = normalize_domain(domain);
        !domain.is_empty()
            && (candidate == domain || candidate.ends_with(&format!(".{domain}")))
    })
}

/// Snapshot mínimo de um cookie nativo, para o matching puro/testável.
#[derive(Clone, Debug, PartialEq, Eq)]
struct CookieSnapshot {
    name: String,
    value: String,
    domain: String,
}

/// Gate + jar completo: se todos os cookies pedidos existirem (nome exato,
/// valor não-vazio e domínio casado), devolve `"n=v; n2=v2"` com os pedidos
/// primeiro (pela ordem pedida, deduplicados por nome) seguidos de todos os
/// outros cookies não-vazios dos domínios permitidos, na ordem em que a
/// WebView os expõe, também deduplicados por nome (a primeira ocorrência
/// ganha). Cookies de domínios não permitidos e valores vazios nunca
/// entram. Se algum pedido faltar, `None` (a janela continua aberta).
fn collect_full_jar(
    present: &[CookieSnapshot],
    requested: &[String],
    domains: &[String],
) -> Option<String> {
    if requested.is_empty() {
        return None;
    }
    let mut parts: Vec<String> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    // Gate: todos os pedidos têm de existir nos domínios permitidos.
    for name in requested {
        if seen.contains(name) {
            continue;
        }
        seen.push(name.clone());
        let cookie = present.iter().find(|cookie| {
            cookie.name == *name
                && !cookie.value.trim().is_empty()
                && domain_matches(&cookie.domain, domains)
        })?;
        parts.push(format!("{}={}", cookie.name, cookie.value));
    }
    // Jar completo: restantes cookies não-vazios dos domínios permitidos.
    for cookie in present {
        if cookie.name.trim().is_empty()
            || cookie.value.trim().is_empty()
            || seen.contains(&cookie.name)
            || !domain_matches(&cookie.domain, domains)
        {
            continue;
        }
        seen.push(cookie.name.clone());
        parts.push(format!("{}={}", cookie.name, cookie.value));
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("; "))
    }
}

/// Valida os parâmetros genéricos e devolve a URL parseada + domínios
/// normalizados. Erros de validação usam a string genérica `web-login-invalid`
/// (o contrato só fixa as strings de cancelado/já-aberto/não-suportado).
fn validate_inputs(
    url: &str,
    domains: &[String],
    cookies: &[String],
) -> Result<(tauri::Url, Vec<String>), String> {
    if domains.is_empty()
        || cookies.is_empty()
        || cookies.iter().any(|name| name.trim().is_empty())
    {
        return Err(ERR_INVALID.into());
    }
    let normalized: Vec<String> = domains.iter().map(|d| normalize_domain(d)).collect();
    if normalized.iter().any(|d| d.is_empty()) {
        return Err(ERR_INVALID.into());
    }

    let parsed = tauri::Url::parse(url.trim()).map_err(|_| ERR_INVALID.to_string())?;
    // `cookies()` só devolve cookies para esquemas http/https.
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(ERR_INVALID.into());
    }
    let host = parsed.host_str().ok_or_else(|| ERR_INVALID.to_string())?;
    if !domain_matches(host, &normalized) {
        return Err(ERR_INVALID.into());
    }
    Ok((parsed, normalized))
}

/// Poll (thread bloqueante própria): cria a janela `web-login` numa thread
/// dedicada e, de segundo em segundo, lê os cookies nativos até todos os
/// pedidos estarem presentes ou a janela desaparecer.
#[cfg(target_os = "windows")]
fn poll_for_cookies(
    app: tauri::AppHandle,
    url: tauri::Url,
    domains: Vec<String>,
    requested: Vec<String>,
) -> Result<String, String> {
    use tauri::Manager as _;

    // Criação da janela numa thread própria (padrão background.rs: no Windows
    // a criação síncrona dentro de handlers/commands faz deadlock).
    let (tx, rx) = std::sync::mpsc::channel();
    let build_app = app.clone();
    std::thread::spawn(move || {
        let result = tauri::WebviewWindowBuilder::new(
            &build_app,
            WINDOW_LABEL,
            tauri::WebviewUrl::External(url),
        )
        .title("Strawberry — web login")
        .inner_size(500.0, 760.0)
        .build();
        let _ = tx.send(result);
    });
    let window = rx
        .recv()
        .map_err(|_| ERR_INVALID.to_string())?
        .map_err(|e| e.to_string())?;
    let _ = window.show();
    let _ = window.set_focus();

    loop {
        if app.get_webview_window(WINDOW_LABEL).is_none() {
            return Err(ERR_CANCELLED.into());
        }
        // `cookies()` bloqueia até à main thread executar a leitura via
        // WebView2 (CookieManager) — por isso corre aqui, nesta thread
        // separada, a partir de um comando async.
        if let Ok(present) = window.cookies() {
            let snapshots: Vec<CookieSnapshot> = present
                .iter()
                .map(|cookie| CookieSnapshot {
                    name: cookie.name().to_string(),
                    value: cookie.value().to_string(),
                    domain: cookie.domain().unwrap_or_default().to_string(),
                })
                .collect();
            if let Some(found) = collect_full_jar(&snapshots, &requested, &domains) {
                let _ = window.close();
                return Ok(found);
            }
        } else if app.get_webview_window(WINDOW_LABEL).is_none() {
            return Err(ERR_CANCELLED.into());
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

/// Comando genérico de login web. Assinatura congelada no CONTRACT §4:
/// `web_login(url, domains, cookies) -> Promise<string>` (`"n=v; n2=v2"`).
/// O conteúdo é o jar completo dos domínios permitidos (ver
/// `collect_full_jar`); `cookies` é o gate obrigatório, não um filtro.
#[tauri::command]
pub async fn web_login(
    app: tauri::AppHandle,
    url: String,
    domains: Vec<String>,
    cookies: Vec<String>,
) -> Result<String, String> {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, url, domains, cookies);
        Err(ERR_UNSUPPORTED.into())
    }

    #[cfg(target_os = "windows")]
    {
        let _guard = OpenGuard::acquire()?;
        let (parsed_url, normalized_domains) = validate_inputs(&url, &domains, &cookies)?;
        tauri::async_runtime::spawn_blocking(move || {
            poll_for_cookies(app, parsed_url, normalized_domains, cookies)
        })
        .await
        .map_err(|_| ERR_INVALID.to_string())?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snap(name: &str, value: &str, domain: &str) -> CookieSnapshot {
        CookieSnapshot {
            name: name.to_string(),
            value: value.to_string(),
            domain: domain.to_string(),
        }
    }

    fn domains(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn normalize_strips_dot_and_lowercases() {
        assert_eq!(normalize_domain(".Example.COM"), "example.com");
        assert_eq!(normalize_domain("www.example.com"), "www.example.com");
        assert_eq!(normalize_domain(" example.com "), "example.com");
    }

    #[test]
    fn host_match_equal_subdomain_case_and_dot() {
        let allowed = domains(&["example.com"]);
        assert!(domain_matches("example.com", &allowed));
        assert!(domain_matches("EXAMPLE.com", &allowed));
        assert!(domain_matches("www.example.com", &allowed));
        assert!(domain_matches(".example.com", &allowed));
        assert!(domain_matches("example.com", &domains(&[".example.com"])));
    }

    #[test]
    fn host_match_rejects_lookalikes() {
        let allowed = domains(&["example.com"]);
        assert!(!domain_matches("example.com.evil.com", &allowed));
        assert!(!domain_matches("evil-example.com", &allowed));
        assert!(!domain_matches("example.org", &allowed));
        assert!(!domain_matches("", &allowed));
    }

    #[test]
    fn collect_returns_requested_first_then_full_allowed_jar() {
        // `present` vem desordenado (como a WebView expõe): os pedidos saem
        // primeiro, pela ordem pedida; os extras dos domínios permitidos
        // (incl. subdomínio e domínio com ponto inicial) entram a seguir,
        // na ordem de `present`.
        let present = vec![
            snap("extra1", "x", "example.com"),
            snap("b", "2", "www.example.com"),
            snap("a", "1", ".example.com"),
            snap("extra2", "y", "mail.example.com"),
        ];
        let got = collect_full_jar(&present, &domains(&["a", "b"]), &domains(&["example.com"]));
        assert_eq!(got.as_deref(), Some("a=1; b=2; extra1=x; extra2=y"));
    }

    #[test]
    fn collect_excludes_foreign_domains_and_empty_values() {
        let present = vec![
            snap("a", "1", "example.com"),
            snap("evil", "e", "other.com"),
            snap("lookalike", "e", "example.com.evil.com"),
            snap("suffix", "e", "evil-example.com"),
            snap("emptyextra", "", "example.com"),
            snap("blankextra", "   ", "example.com"),
            snap("okextra", "o", "www.example.com"),
        ];
        let got = collect_full_jar(&present, &domains(&["a"]), &domains(&["example.com"]));
        assert_eq!(got.as_deref(), Some("a=1; okextra=o"));
    }

    #[test]
    fn collect_dedups_order_first_occurrence_wins() {
        // Pedido duplicado na lista e mesmo nome repetido no jar (domínio
        // diferente, valor diferente): entra uma vez só, a 1.ª ocorrência.
        let present = vec![
            snap("extra", "first", "example.com"),
            snap("a", "1", "example.com"),
            snap("a", "dup", "www.example.com"),
            snap("extra", "second", ".example.com"),
            snap("b", "2", "example.com"),
        ];
        let got = collect_full_jar(
            &present,
            &domains(&["a", "a", "b"]),
            &domains(&["example.com"]),
        );
        // Pedidos primeiro (a, b); extra deduplicado no valor da 1.ª vez.
        assert_eq!(got.as_deref(), Some("a=1; b=2; extra=first"));
    }

    #[test]
    fn collect_gate_picks_allowed_domain_copy() {
        // Mesmo nome fora e dentro do domínio permitido: o gate casa a
        // cópia permitida e a cópia alheia nunca entra no jar.
        let present = vec![
            snap("a", "bad", "other.com"),
            snap("a", "1", "www.example.com"),
        ];
        let got = collect_full_jar(&present, &domains(&["a"]), &domains(&["example.com"]));
        assert_eq!(got.as_deref(), Some("a=1"));
    }

    #[test]
    fn collect_missing_empty_wrong_domain_or_case_is_incomplete() {
        let allowed = domains(&["example.com"]);
        // falta um dos pedidos, mesmo com extras presentes no domínio
        let present = vec![
            snap("a", "1", "example.com"),
            snap("extra", "x", "example.com"),
        ];
        assert_eq!(
            collect_full_jar(&present, &domains(&["a", "b"]), &allowed),
            None
        );
        // sem pedidos declarados nunca há jar
        assert_eq!(collect_full_jar(&present, &[], &allowed), None);
        // valor vazio no pedido
        let present = vec![snap("a", "", "example.com")];
        assert_eq!(collect_full_jar(&present, &domains(&["a"]), &allowed), None);
        // valor só com espaços no pedido
        let present = vec![snap("a", "  ", "example.com")];
        assert_eq!(collect_full_jar(&present, &domains(&["a"]), &allowed), None);
        // domínio errado
        let present = vec![snap("a", "1", "other.com")];
        assert_eq!(collect_full_jar(&present, &domains(&["a"]), &allowed), None);
        // nome exato: maiúscula não casa
        let present = vec![snap("A", "1", "example.com")];
        assert_eq!(collect_full_jar(&present, &domains(&["a"]), &allowed), None);
    }

    #[test]
    fn validate_rejects_host_outside_domains_and_bad_inputs() {
        let ok = validate_inputs(
            "https://www.example.com/accounts/login/",
            &domains(&["example.com"]),
            &domains(&["sid"]),
        );
        assert!(ok.is_ok());
        assert!(validate_inputs(
            "https://www.other.com/login",
            &domains(&["example.com"]),
            &domains(&["sid"]),
        )
        .is_err());
        assert!(validate_inputs("https://example.com/", &[], &domains(&["sid"])).is_err());
        assert!(validate_inputs("https://example.com/", &domains(&["example.com"]), &[]).is_err());
        assert!(validate_inputs("não-é-url", &domains(&["example.com"]), &domains(&["sid"])).is_err());
    }

    #[test]
    fn open_guard_rejects_second_concurrent_acquire() {
        let first = OpenGuard::acquire();
        // Em tests paralelos outra instância pode já ter a guarda; nesse caso
        // o acquire já falha com a string exata (também correto).
        match &first {
            Ok(_) => {
                let second = OpenGuard::acquire();
                assert_eq!(second.err().as_deref(), Some(ERR_ALREADY_OPEN));
            }
            Err(e) => assert_eq!(e, ERR_ALREADY_OPEN),
        }
        drop(first);
    }
}
