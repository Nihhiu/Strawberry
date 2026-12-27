//! Modo de fundo (desktop): fechar a janela principal liberta o WebView (a
//! maior fatia de RAM da app) e mantém apenas a bandeja, as bridges e este
//! supervisor Rust vivos para receber mensagens, contar não lidas e mostrar
//! notificações. Abrir pela bandeja (ou segunda instância) recria a janela.
//! "Sair" na bandeja (ou desligar a opção nas definições) volta ao fecho normal.

use std::collections::{HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard};

use serde_json::Value;
use tauri::{AppHandle, Manager, State};

const TRAY_ID: &str = "strawberry-tray";
const MENU_STATUS: &str = "strawberry-tray-status";
const MENU_OPEN: &str = "strawberry-tray-open";
const MENU_QUIT: &str = "strawberry-tray-quit";
const MAIN_WINDOW: &str = "main";
const MAX_RECENT_MESSAGE_IDS: usize = 512;
const BACKGROUND_DESTROY_DELAY_MS: u64 = 250;
const PREVIEW_MAX_CHARS: usize = 120;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Default)]
struct RecentMessageIds {
    order: VecDeque<String>,
    set: HashSet<String>,
}

/// Estado do modo de fundo, gerido pelo Tauri. O frontend sincroniza
/// preferências, idioma, estado não lido e identidade das conversas via
/// `set_background_preferences`; as bridges alimentam o estado não lido
/// enquanto o WebView está destruído (`handle_bridge_event`).
pub struct BackgroundState {
    keep_running: AtomicBool,
    tray_ready: AtomicBool,
    quitting: AtomicBool,
    backgrounded: AtomicBool,
    recreating: AtomicBool,
    unread: AtomicU32,
    language: Mutex<String>,
    ignored_conversations: Mutex<HashSet<String>>,
    muted_conversations: Mutex<HashSet<String>>,
    notifications_enabled: AtomicBool,
    show_preview: AtomicBool,
    sound: Mutex<String>,
    recent_messages: Mutex<RecentMessageIds>,
}

impl Default for BackgroundState {
    fn default() -> Self {
        Self {
            // Ligado por omissão (como o Beeper): fechar a janela esconde para
            // a bandeja. Se a bandeja não existir/falhar, o fecho termina.
            keep_running: AtomicBool::new(true),
            tray_ready: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            backgrounded: AtomicBool::new(false),
            recreating: AtomicBool::new(false),
            unread: AtomicU32::new(0),
            language: Mutex::new("pt".to_string()),
            ignored_conversations: Mutex::new(HashSet::new()),
            muted_conversations: Mutex::new(HashSet::new()),
            notifications_enabled: AtomicBool::new(true),
            show_preview: AtomicBool::new(true),
            sound: Mutex::new("strawberry-1".to_string()),
            recent_messages: Mutex::new(RecentMessageIds::default()),
        }
    }
}

impl BackgroundState {
    /// Marca a bandeja como criada com sucesso (feito no setup da app).
    pub fn mark_tray_ready(&self) {
        self.tray_ready.store(true, Ordering::SeqCst);
    }

    fn should_hide_on_close(&self) -> bool {
        self.keep_running.load(Ordering::SeqCst)
            && self.tray_ready.load(Ordering::SeqCst)
            && !self.quitting.load(Ordering::SeqCst)
    }

    fn should_prevent_exit(&self) -> bool {
        self.keep_running.load(Ordering::SeqCst)
            && self.tray_ready.load(Ordering::SeqCst)
            && !self.quitting.load(Ordering::SeqCst)
    }

    fn begin_recreate(&self) -> bool {
        self.recreating
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
    }

    fn finish_recreate(&self) {
        self.recreating.store(false, Ordering::SeqCst);
    }

    /// Regista um id de mensagem para nunca contar/notificar duas vezes o
    /// mesmo evento reemitido (reconexão, replay do signal-cli, etc.).
    fn remember_message(&self, key: String) -> bool {
        let mut recent = lock(&self.recent_messages);
        if !recent.set.insert(key.clone()) {
            return false;
        }
        recent.order.push_back(key);
        while recent.order.len() > MAX_RECENT_MESSAGE_IDS {
            if let Some(oldest) = recent.order.pop_front() {
                recent.set.remove(&oldest);
            }
        }
        true
    }
}

/// Verdadeiro quando fechar a janela principal deve libertar o WebView e
/// manter a app viva na bandeja.
pub fn should_hide_on_close(app: &AppHandle) -> bool {
    app.try_state::<BackgroundState>()
        .map(|state| state.should_hide_on_close())
        .unwrap_or(false)
}

/// Verdadeiro quando o último WebView fechado não deve terminar a app
/// (continua na bandeja, com as bridges a correr).
pub fn should_prevent_exit(app: &AppHandle) -> bool {
    app.try_state::<BackgroundState>()
        .map(|state| state.should_prevent_exit())
        .unwrap_or(false)
}

/// Marca "a sair de propósito" (actualização): sem isto, o modo de fundo
/// bloqueia o ExitRequested e o relaunch colide com o single-instance.
pub fn begin_quit(app: &AppHandle) {
    if let Some(state) = app.try_state::<BackgroundState>() {
        state.quitting.store(true, Ordering::SeqCst);
    }
}

/// Fecha a janela principal para a bandeja: persiste o estado local, esconde-a
/// e destrói o WebView passado um instante (libertando renderer + GPU). O
/// processo Rust, a bandeja e as bridges continuam vivos.
pub fn hide_to_background(app: &AppHandle) {
    if let Some(state) = app.try_state::<BackgroundState>() {
        state.backgrounded.store(true, Ordering::SeqCst);
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        // O listener `pagehide` da store grava o estado pendente em
        // localStorage antes de o WebView ser destruído (importante porque o
        // debounce normal de 800ms pode ainda não ter corrido).
        let _ = window.eval("window.dispatchEvent(new Event('pagehide'))");
        let _ = window.hide();
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(BACKGROUND_DESTROY_DELAY_MS));
        let still_backgrounded = app
            .try_state::<BackgroundState>()
            .map(|state| state.backgrounded.load(Ordering::SeqCst))
            .unwrap_or(false);
        if !still_backgrounded {
            return; // reaberta entretanto: não destruir
        }
        if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
            if let Err(err) = window.destroy() {
                eprintln!("[background] libertar WebView falhou: {err}");
            }
        }
    });
}

/// Mostra, restaura (se minimizada) e foca a janela principal. Se o WebView
/// tiver sido destruído pelo modo de fundo, recria-o a partir da configuração
/// da janela (o frontend arranca de novo e ressincroniza as bridges).
pub fn show_main_window(app: &AppHandle) {
    if let Some(state) = app.try_state::<BackgroundState>() {
        state.backgrounded.store(false, Ordering::SeqCst);
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.show();
        #[cfg(desktop)]
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    #[cfg(desktop)]
    {
        let Some(state) = app.try_state::<BackgroundState>() else {
            return;
        };
        if !state.begin_recreate() {
            return;
        }
        let app = app.clone();
        std::thread::spawn(move || {
            if let Err(err) = recreate_main_window(&app) {
                eprintln!("[background] recriar janela falhou: {err}");
            }
            if let Some(state) = app.try_state::<BackgroundState>() {
                state.finish_recreate();
            }
        });
    }
}

#[cfg(desktop)]
fn recreate_main_window(app: &AppHandle) -> Result<(), String> {
    use tauri::WebviewWindowBuilder;

    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == MAIN_WINDOW)
        .cloned()
        .ok_or_else(|| "janela principal não configurada".to_string())?;
    // No Windows a criação síncrona dentro de handlers/commands faz deadlock;
    // este código corre sempre numa thread própria.
    let window = WebviewWindowBuilder::from_config(app, &config)
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
    Ok(())
}

#[cfg(desktop)]
fn tray_snapshot(app: &AppHandle) -> (String, u32) {
    if let Some(state) = app.try_state::<BackgroundState>() {
        let language = lock(&state.language).clone();
        let unread = state.unread.load(Ordering::SeqCst);
        (language, unread)
    } else {
        ("pt".to_string(), 0)
    }
}

#[cfg(desktop)]
fn tray_open_label(language: &str) -> &'static str {
    if language == "en" {
        "Open Strawberry"
    } else {
        "Abrir Strawberry"
    }
}

#[cfg(desktop)]
fn tray_quit_label(language: &str) -> &'static str {
    if language == "en" {
        "Quit Strawberry"
    } else {
        "Sair do Strawberry"
    }
}

#[cfg(desktop)]
fn tray_status_label(language: &str, unread: u32) -> String {
    if language == "en" {
        match unread {
            0 => "No new messages".to_string(),
            1 => "1 new message".to_string(),
            n => format!("{n} new messages"),
        }
    } else {
        match unread {
            0 => "Sem mensagens novas".to_string(),
            1 => "1 mensagem nova".to_string(),
            n => format!("{n} mensagens novas"),
        }
    }
}

/// Tooltip da bandeja: o nome da app quando não há nada por ler; com
/// mensagens novas indica a contagem.
#[cfg(desktop)]
fn tray_tooltip(language: &str, unread: u32) -> String {
    if unread == 0 {
        "Strawberry".to_string()
    } else if language == "en" {
        if unread == 1 {
            "Strawberry — 1 new message".to_string()
        } else {
            format!("Strawberry — {unread} new messages")
        }
    } else if unread == 1 {
        "Strawberry — 1 mensagem nova".to_string()
    } else {
        format!("Strawberry — {unread} mensagens novas")
    }
}

/// Ícone da bandeja com um ponto vermelho no canto superior direito quando há
/// mensagens novas. Alpha binário (0/255) como o overlay badge do Windows.
#[cfg(desktop)]
fn badged_icon(base: &tauri::image::Image<'_>) -> tauri::image::Image<'static> {
    let width = base.width();
    let height = base.height();
    let mut rgba = base.rgba().to_vec();
    let expected = (width as usize)
        .saturating_mul(height as usize)
        .saturating_mul(4);
    if width == 0 || height == 0 || rgba.len() < expected {
        return tauri::image::Image::new_owned(rgba, width, height);
    }
    let unit = width.min(height) as f32;
    let radius = (unit * 0.26).max(3.0);
    let border = (unit * 0.045).max(1.0);
    let cx = width as f32 - radius - border - unit * 0.02;
    let cy = radius + border + unit * 0.02;
    let inner_sq = radius * radius;
    let outer_sq = (radius + border) * (radius + border);
    for y in 0..height {
        for x in 0..width {
            let dx = x as f32 + 0.5 - cx;
            let dy = y as f32 + 0.5 - cy;
            let dist_sq = dx * dx + dy * dy;
            if dist_sq > outer_sq {
                continue;
            }
            let idx = ((y as usize * width as usize + x as usize) * 4) as usize;
            if dist_sq <= inner_sq {
                rgba[idx] = 0xff;
                rgba[idx + 1] = 0x2d;
                rgba[idx + 2] = 0x55;
                rgba[idx + 3] = 0xff;
            } else {
                rgba[idx] = 0xff;
                rgba[idx + 1] = 0xff;
                rgba[idx + 2] = 0xff;
                rgba[idx + 3] = 0xff;
            }
        }
    }
    tauri::image::Image::new_owned(rgba, width, height)
}

#[cfg(desktop)]
fn build_tray_menu(
    app: &AppHandle,
    language: &str,
    unread: u32,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};

    let status = MenuItem::with_id(
        app,
        MENU_STATUS,
        tray_status_label(language, unread),
        false,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let open = MenuItem::with_id(app, MENU_OPEN, tray_open_label(language), true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, MENU_QUIT, tray_quit_label(language), true, None::<&str>)?;
    Menu::with_items(app, &[&status, &sep1, &open, &sep2, &quit])
}

/// Reconstrói menu, tooltip e ícone da bandeja a partir do estado atual.
#[cfg(desktop)]
fn refresh_tray(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let (language, unread) = tray_snapshot(app);
    if let Ok(menu) = build_tray_menu(app, &language, unread) {
        let _ = tray.set_menu(Some(menu));
    }
    let _ = tray.set_tooltip(Some(tray_tooltip(&language, unread)));
    if let Some(base) = app.default_window_icon() {
        let icon = if unread > 0 {
            badged_icon(base)
        } else {
            tauri::image::Image::new_owned(base.rgba().to_vec(), base.width(), base.height())
        };
        let _ = tray.set_icon(Some(icon));
    }
}

#[cfg(desktop)]
pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

    let (language, unread) = tray_snapshot(app);
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&build_tray_menu(app, &language, unread)?)
        .tooltip(tray_tooltip(&language, unread))
        // Clique esquerdo abre a app; o menu (estado/abrir/sair) fica no direito.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => show_main_window(app),
            MENU_QUIT => {
                if let Some(state) = app.try_state::<BackgroundState>() {
                    state.quitting.store(true, Ordering::SeqCst);
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

#[cfg(not(desktop))]
pub fn setup_tray(_app: &AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(desktop)]
fn truncate_preview(text: &str) -> String {
    if text.chars().count() > PREVIEW_MAX_CHARS {
        let mut out: String = text.chars().take(PREVIEW_MAX_CHARS - 3).collect();
        out.push('…');
        out
    } else {
        text.to_string()
    }
}

#[cfg(desktop)]
fn send_background_notification(app: &AppHandle, title: &str, body: &str, sound: &str) {
    use tauri_plugin_notification::NotificationExt;

    let builder = app.notification().builder().title(title).body(body);
    // No Windows o toast sem `sound` é silencioso (tal como no frontend).
    // "none" fica em silêncio; "system" usa o som clássico (IM); os sons
    // personalizados Strawberry não existem no SO, por isso usam o som base.
    let builder = match sound {
        "none" => builder,
        "system" if cfg!(windows) => builder.sound("IM"),
        _ => builder.sound("Default"),
    };
    if let Err(err) = builder.show() {
        eprintln!("[background] notificação falhou: {err}");
    }
}

/// Processa um evento vindo de uma bridge stdio. Com o WebView destruído é
/// aqui que se contam mensagens não lidas, se atualiza a bandeja e se mostra
/// a notificação do SO (o frontend já não está vivo para o fazer).
///
/// Formato dos eventos (ver extensões): `{ type: "message.created",
/// conversationId, conversationTitle?, message: { id, side, text, deleted?,
/// authorName?, attachments?, ... } }`.
pub fn handle_bridge_event(app: &AppHandle, account_id: &str, params: &Value) {
    #[cfg(desktop)]
    {
        let Some(state) = app.try_state::<BackgroundState>() else {
            return;
        };
        if !state.backgrounded.load(Ordering::SeqCst) {
            return; // janela viva: o frontend trata do evento e sincroniza
        }
        if params.get("type").and_then(Value::as_str) != Some("message.created") {
            return;
        }
        let Some(raw_conversation) = params.get("conversationId").and_then(Value::as_str) else {
            return;
        };
        let prefix = format!("{account_id}:");
        let conversation_id = if raw_conversation.starts_with(&prefix) {
            raw_conversation.to_string()
        } else {
            format!("{prefix}{raw_conversation}")
        };
        if lock(&state.ignored_conversations).contains(&conversation_id) {
            return;
        }
        let Some(message) = params.get("message") else {
            return;
        };
        if message.get("side").and_then(Value::as_str) != Some("in") {
            return;
        }
        if message
            .get("deleted")
            .and_then(Value::as_bool)
            .unwrap_or(false)
        {
            return;
        }
        let text = message
            .get("text")
            .and_then(Value::as_str)
            .unwrap_or("");
        if text == "[mensagem apagada]" {
            return;
        }
        let message_key = match message.get("id") {
            Some(Value::String(id)) if !id.is_empty() => {
                format!("{conversation_id}:{id}")
            }
            Some(Value::Number(id)) => format!("{conversation_id}:{id}"),
            _ => {
                let ts = message.get("ts").and_then(Value::as_i64).unwrap_or(0);
                format!("{conversation_id}:{ts}:{text}")
            }
        };
        if !state.remember_message(message_key) {
            return;
        }
        state.unread.fetch_add(1, Ordering::SeqCst);
        let language = lock(&state.language).clone();
        refresh_tray(app);

        let sound = lock(&state.sound).clone();
        let muted = lock(&state.muted_conversations).contains(&conversation_id);
        if !state.notifications_enabled.load(Ordering::SeqCst) || muted {
            return;
        }
        let title = params
            .get("conversationTitle")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .or_else(|| {
                message
                    .get("authorName")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
            })
            .unwrap_or("Strawberry");
        let show_preview = state.show_preview.load(Ordering::SeqCst);
        let fallback = if language == "en" {
            "New message"
        } else {
            "Nova mensagem"
        };
        let body = if !show_preview {
            fallback.to_string()
        } else if !text.trim().is_empty() {
            truncate_preview(text.trim())
        } else if let Some(name) = message
            .get("attachments")
            .and_then(Value::as_array)
            .and_then(|attachments| attachments.first())
            .and_then(|attachment| attachment.get("name"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            name.to_string()
        } else {
            fallback.to_string()
        };
        send_background_notification(app, title, &body, &sound);
    }
    #[cfg(not(desktop))]
    let _ = (app, account_id, params);
}

/// Atualiza preferências do modo de fundo, idioma, estado não lido e listas de
/// conversas (ignoradas = escondidas/arquivadas; silenciadas). O estado não
/// lido vindo do frontend é autoritativo enquanto a janela está viva.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn set_background_preferences(
    app: AppHandle,
    state: State<'_, BackgroundState>,
    enabled: bool,
    language: String,
    unread: Option<u32>,
    notifications_enabled: Option<bool>,
    show_preview: Option<bool>,
    sound: Option<String>,
    hidden_conversation_ids: Option<Vec<String>>,
    muted_conversation_ids: Option<Vec<String>>,
) -> Result<(), String> {
    state.keep_running.store(enabled, Ordering::SeqCst);
    *lock(&state.language) = language;
    if let Some(value) = unread {
        state.unread.store(value, Ordering::SeqCst);
    }
    if let Some(value) = notifications_enabled {
        state.notifications_enabled.store(value, Ordering::SeqCst);
    }
    if let Some(value) = show_preview {
        state.show_preview.store(value, Ordering::SeqCst);
    }
    if let Some(value) = sound {
        *lock(&state.sound) = value;
    }
    if let Some(ids) = hidden_conversation_ids {
        *lock(&state.ignored_conversations) = ids.into_iter().collect();
    }
    if let Some(ids) = muted_conversation_ids {
        *lock(&state.muted_conversations) = ids.into_iter().collect();
    }

    #[cfg(desktop)]
    refresh_tray(&app);
    #[cfg(not(desktop))]
    let _ = &app;

    Ok(())
}
