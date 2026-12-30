//! A display-only webview. Keep it independent of the main window so minimizing
//! Miteiru while watching another app leaves the captions on screen.

use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::async_runtime::Mutex;
use tauri::ipc::CapabilityBuilder;
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{App, AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow};

const LABEL: &str = "captions";

struct Captions {
    url: Url,
    gate: Mutex<()>,
    generation: AtomicUsize,
}

pub fn register(app: &App, frontend: &Url) -> Result<(), Box<dyn std::error::Error>> {
    // The production server uses a per-profile loopback port. Never give this
    // window the main webview's filesystem, microphone or other app commands.
    app.add_capability(
        CapabilityBuilder::new("floating-captions")
            .window(LABEL)
            .remote(frontend.origin().ascii_serialization())
            .permission("core:event:allow-listen")
            .permission("core:event:allow-unlisten")
            .permission("core:event:allow-emit-to")
            .permission("core:window:allow-start-dragging")
            .permission("core:window:allow-start-resize-dragging")
            .permission("core:window:allow-set-ignore-cursor-events")
            .permission("core:window:allow-close"),
    )?;
    app.manage(Captions {
        url: frontend.join("/captions/")?,
        gate: Mutex::new(()),
        generation: AtomicUsize::new(0),
    });
    Ok(())
}

pub fn on_destroyed(app: &AppHandle, label: &str) {
    match label {
        "main" => reset(app),
        LABEL => {
            let _ = app.emit_to("main", "caption-window-closed", ());
        }
        _ => {}
    }
}

pub fn reset(app: &AppHandle) {
    // Never wait on the gate in a main-thread callback: WebView2 may still
    // need that thread to finish creating the window.
    app.state::<Captions>().generation.fetch_add(1, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

#[tauri::command]
pub async fn set_caption_window(window: WebviewWindow, open: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can control floating captions.".into());
    }
    let state = window.state::<Captions>();
    let generation = state.generation.load(Ordering::SeqCst);
    let _guard = state.gate.lock().await;
    if let Some(existing) = window.get_webview_window(LABEL) {
        if !open {
            existing.destroy().map_err(|e| e.to_string())?;
        }
    } else if open && generation == state.generation.load(Ordering::SeqCst) {
        let child = create(&window, &state.url).map_err(|e| e.to_string())?;
        if generation != state.generation.load(Ordering::SeqCst) {
            let _ = child.destroy();
        }
    }
    Ok(())
}

fn create(main: &WebviewWindow, url: &Url) -> tauri::Result<WebviewWindow> {
    let page = url.clone();
    let mut builder = WebviewWindowBuilder::new(main.app_handle(), LABEL, WebviewUrl::External(page.clone()))
        .title("Miteiru · Live captions")
        .transparent(true)
        .no_redirection_bitmap(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .resizable(true)
        .maximizable(false)
        .minimizable(false)
        .disable_drag_drop_handler()
        .on_navigation(move |target| target == &page)
        .on_new_window(|_, _| NewWindowResponse::Deny);

    if std::env::var_os("MITEIRU_USER_DATA_DIR").is_some_and(|v| !v.is_empty()) {
        builder = builder.data_directory(crate::sys::info::user_data_dir().join("webview"));
    }
    if let Some(monitor) = main.current_monitor()? {
        let work = monitor.work_area();
        let origin = work.position.to_logical::<f64>(monitor.scale_factor());
        let size = work.size.to_logical::<f64>(monitor.scale_factor());
        let (x, y, w, h) = placement(size.width, size.height);
        builder = builder
            .position(origin.x + x, origin.y + y)
            .inner_size(w, h)
            .min_inner_size(w.min(320.0), h.min(160.0));
    } else {
        builder = builder.center().inner_size(820.0, 230.0).min_inner_size(320.0, 160.0);
    }
    builder.build()
}

fn placement(width: f64, height: f64) -> (f64, f64, f64, f64) {
    let w = (width - 32.0).clamp(320.0, 820.0).min(width);
    let h = (height - 32.0).clamp(160.0, 230.0).min(height);
    let gap = (height * 0.08).min((height - h) / 2.0);
    ((width - w) / 2.0, height - gap - h, w, h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn floating_captions_stay_on_small_work_areas() {
        for (width, height) in [(1920., 1040.), (640., 360.), (338., 169.), (305., 150.)] {
            let (x, y, w, h) = placement(width, height);
            assert_eq!(x * 2.0 + w, width);
            assert!(x >= 0.0 && y >= 0.0 && y + h <= height);
            assert!((320.0_f64.min(width)..=820.0).contains(&w));
            assert!((160.0_f64.min(height)..=230.0).contains(&h));
        }
    }
}
