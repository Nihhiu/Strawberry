//! Badge de mensagens não lidas no ícone da app (taskbar / dock / launcher).
//!
//! Cada plataforma tem uma API diferente:
//! - Windows: `Window::set_overlay_icon` (ITaskbarList3::SetOverlayIcon) com
//!   um ícone RGBA desenhado em memória (não precisa de crate de PNG).
//! - macOS: `Window::set_badge_label` (texto no dock, incluindo "99+").
//! - Linux: `Window::set_badge_count` (Unity/GNOME via D-Bus).
//! - iOS: `Window::set_badge_count` (badge no ícone da home).
//! - Android: sem suporte (ignorado).

use tauri::{AppHandle, Manager};

/// Cor da marca usada quando o frontend não envia o acento atual.
#[cfg(target_os = "windows")]
const DEFAULT_COLOR: (u8, u8, u8) = (0xff, 0x2d, 0x55);
#[cfg(target_os = "windows")]
const SIZE: u32 = 64;
#[cfg(target_os = "windows")]
const SUPERSAMPLE: u32 = 4;
#[cfg(target_os = "windows")]
const FILL_RADIUS: f32 = 26.5;
#[cfg(target_os = "windows")]
const RING_RADIUS: f32 = 29.5;

/// Fonte bitmap 5x7 (dígitos + '+' ), desenhada a branco sobre o círculo.
#[cfg(target_os = "windows")]
const GLYPHS: [&[&str; 7]; 11] = [
    &["01110", "10001", "10011", "10101", "11001", "10001", "01110"], // 0
    &["00100", "01100", "00100", "00100", "00100", "00100", "01110"], // 1
    &["01110", "10001", "00001", "00110", "01000", "10000", "11111"], // 2
    &["11110", "00001", "00001", "01110", "00001", "00001", "11110"], // 3
    &["00010", "00110", "01010", "10010", "11111", "00010", "00010"], // 4
    &["11111", "10000", "11110", "00001", "00001", "10001", "01110"], // 5
    &["00110", "01000", "10000", "11110", "10001", "10001", "01110"], // 6
    &["11111", "00001", "00010", "00100", "01000", "01000", "01000"], // 7
    &["01110", "10001", "10001", "01110", "10001", "10001", "01110"], // 8
    &["01110", "10001", "10001", "01111", "00001", "00010", "01100"], // 9
    &["00000", "00100", "00100", "11111", "00100", "00100", "00000"], // +
];

#[cfg(target_os = "windows")]
fn glyph_index(ch: u8) -> Option<usize> {
    match ch {
        b'0'..=b'9' => Some((ch - b'0') as usize),
        b'+' => Some(10),
        _ => None,
    }
}

#[cfg(target_os = "windows")]
fn parse_hex(color: Option<&str>) -> (u8, u8, u8) {
    let Some(hex) = color else { return DEFAULT_COLOR };
    let hex = hex.trim().strip_prefix('#').unwrap_or(hex.trim());
    if hex.len() != 6 {
        return DEFAULT_COLOR;
    }
    let bytes = hex.as_bytes();
    let mut rgb = [0u8; 3];
    for (i, out) in rgb.iter_mut().enumerate() {
        let hi = (bytes[i * 2] as char).to_digit(16);
        let lo = (bytes[i * 2 + 1] as char).to_digit(16);
        match (hi, lo) {
            (Some(h), Some(l)) => *out = (h * 16 + l) as u8,
            _ => return DEFAULT_COLOR,
        }
    }
    (rgb[0], rgb[1], rgb[2])
}

/// Desenha um badge circular RGBA com anel branco e números brancos.
///
/// O `tao` converte o alpha para uma máscara AND de 1 bit no Windows
/// (`alpha < 255` => transparente), por isso o alpha é estritamente binário:
/// supersampling decide a silhueta, sem franjas semi-transparentes.
#[cfg(target_os = "windows")]
fn render_badge(label: &str, (r, g, b): (u8, u8, u8)) -> Vec<u8> {
    let scale: u32 = match label.len() {
        0 | 1 => 5,
        2 => 4,
        _ => 3,
    };
    let gap: u32 = if label.len() > 2 { 1 } else { 3 };
    let text_w = (label.len() as u32) * 5 * scale + (label.len().saturating_sub(1) as u32) * gap;
    let text_h = 7 * scale;
    let x0 = (SIZE as i32 - text_w as i32) / 2;
    let y0 = (SIZE as i32 - text_h as i32) / 2;
    let center = SIZE as f32 / 2.0;

    let mut rgba = vec![0u8; (SIZE * SIZE * 4) as usize];
    for y in 0..SIZE {
        for x in 0..SIZE {
            // Supersampling apenas para a silhueta do círculo.
            let mut inside_ring = false;
            for sy in 0..SUPERSAMPLE {
                for sx in 0..SUPERSAMPLE {
                    let px = x as f32 + (sx as f32 + 0.5) / SUPERSAMPLE as f32;
                    let py = y as f32 + (sy as f32 + 0.5) / SUPERSAMPLE as f32;
                    let dist = ((px - center).powi(2) + (py - center).powi(2)).sqrt();
                    if dist <= RING_RADIUS {
                        inside_ring = true;
                        break;
                    }
                }
                if inside_ring {
                    break;
                }
            }
            if !inside_ring {
                continue;
            }

            let px = x as f32 + 0.5;
            let py = y as f32 + 0.5;
            let dist = ((px - center).powi(2) + (py - center).powi(2)).sqrt();
            let mut color = if dist <= FILL_RADIUS {
                (r, g, b)
            } else {
                (255, 255, 255) // anel branco separa o badge do ícone da app
            };

            // Números brancos, apenas dentro do círculo preenchido.
            if dist <= FILL_RADIUS
                && px >= x0 as f32
                && py >= y0 as f32
                && px < (x0 as u32 + text_w) as f32
                && py < (y0 as u32 + text_h) as f32
            {
                let tx = (px as i32 - x0) as u32 / scale;
                let ty = (py as i32 - y0) as u32 / scale;
                let cell = (tx / 6) as usize;
                let col = tx % 6;
                if col < 5 {
                    if let Some(ch) = label.as_bytes().get(cell).copied() {
                        if let Some(gi) = glyph_index(ch) {
                            if GLYPHS[gi][ty as usize].as_bytes()[col as usize] == b'1' {
                                color = (255, 255, 255);
                            }
                        }
                    }
                }
            }

            let idx = ((y * SIZE + x) * 4) as usize;
            rgba[idx] = color.0;
            rgba[idx + 1] = color.1;
            rgba[idx + 2] = color.2;
            rgba[idx + 3] = 255;
        }
    }
    rgba
}

/// Atualiza (ou limpa, com `count == None` ou `0`) o badge do SO.
pub fn clear_app_badge(app: &AppHandle) {
    if let Err(e) = apply_badge(app, None, None) {
        eprintln!("[app_badge] falha ao limpar badge: {e}");
    }
}

#[tauri::command]
pub fn set_app_badge_count(count: Option<u32>, color: Option<String>, app: AppHandle) {
    if let Err(e) = apply_badge(&app, count, color.as_deref()) {
        eprintln!("[app_badge] falha ao atualizar badge: {e}");
    }
}

fn apply_badge(app: &AppHandle, count: Option<u32>, color: Option<&str>) -> Result<(), String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let count = count.filter(|n| *n > 0);
    // O dock do macOS e o overlay do Windows mostram "99+" para valores altos.
    let label = count.map(|n| if n > 99 { "99+".to_string() } else { n.to_string() });

    #[cfg(target_os = "windows")]
    {
        use tauri::image::Image;
        let icon = label.as_deref().map(|text| {
            let rgba = render_badge(text, parse_hex(color));
            Image::new_owned(rgba, SIZE, SIZE)
        });
        window.set_overlay_icon(icon).map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "macos")]
    {
        window.set_badge_label(label).map_err(|e| e.to_string())?;
    }

    #[cfg(any(target_os = "linux", target_os = "ios"))]
    {
        window
            .set_badge_count(count.map(i64::from))
            .map_err(|e| e.to_string())?;
    }

    #[cfg(not(any(
        target_os = "windows",
        target_os = "macos",
        target_os = "linux",
        target_os = "ios"
    )))]
    {
        let _ = (window, label, color);
    }

    Ok(())
}
