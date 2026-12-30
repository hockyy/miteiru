//! The main window, built here instead of from tauri.conf.json (where it has `"create": false`):
//! release builds load the frontend from frontend_server.rs, and pages that ask for a new window
//! (target=_blank links, the YouTube player's links) open in the system browser instead of the app.

use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{App, WebviewUrl};
use tauri_plugin_opener::OpenerExt;

pub fn create_main(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
        .ok_or("tauri.conf.json defines no main window")?;
    if !tauri::is_dev() {
        config.url = WebviewUrl::External(crate::frontend_server::start(app)?);
    }
    // The same off-screen test can verify a packaged binary. Only hide a disposable test
    // profile directly inside the OS temp folder, never a normal launch or a user's profile.
    let mcp_test = std::env::var("MITEIRU_MCP_TEST").as_deref() == Ok("1");
    if mcp_test {
        let profile = std::path::PathBuf::from(std::env::var_os("MITEIRU_USER_DATA_DIR").unwrap_or_default());
        let temporary = profile.parent() == Some(std::env::temp_dir().as_path())
            && profile.file_name().and_then(|s| s.to_str()).is_some_and(|s| s.starts_with("miteiru-mcp-test-"));
        if !temporary {
            return Err("MCP test mode requires a temporary test profile".into());
        }
        config.visible = false;
        config.focus = false;
    }
    // Windows/macOS: DOM drops keep links and OCR working; native hooks preserve file paths.
    if cfg!(any(windows, target_os = "macos")) {
        config.drag_drop_enabled = false;
    }
    let handle = app.handle().clone();
    #[allow(unused_mut)]
    let mut builder = WebviewWindowBuilder::from_config(app.handle(), &config)?.on_new_window(move |url, _features| {
        if matches!(url.scheme(), "http" | "https" | "mailto") {
            if let Err(e) = handle.opener().open_url(url.as_str(), None::<&str>) {
                log::warn!("could not open {url}: {e}");
            }
        }
        NewWindowResponse::Deny
    });
    // A profile from MITEIRU_USER_DATA_DIR (tests, debugging runs) keeps its webview data inside it
    // too. Otherwise WebView2 uses one folder per app identifier, so such a run would share storage
    // with an installed Miteiru and join its browser process (ignoring its own browser arguments).
    if std::env::var_os("MITEIRU_USER_DATA_DIR").is_some_and(|v| !v.is_empty()) {
        builder = builder.data_directory(crate::sys::info::user_data_dir().join("webview"));
    }
    // The embedded YouTube player needs the test mute flag too, before the page initializes.
    if crate::sys::info::start_muted() {
        builder = builder.initialization_script("window.__MITEIRU_START_MUTED__ = true;");
        if mcp_test && cfg!(windows) {
            // Only the hidden, muted, temporary profile can run the silent voice fixture.
            builder = builder.initialization_script("window.__MITEIRU_MCP_TEST__ = true;");
        }
    }
    // Windows: the page never leaves the app's origin (links are sent to the browser by the page,
    // renderer/platform/tauriBridge.ts). Only Windows reports main-frame navigations alone; on
    // macOS and Linux the handler also sees the YouTube player's frames, so it is not set there.
    #[cfg(windows)]
    {
        use tauri::Manager;
        let frontend = match &config.url {
            WebviewUrl::External(url) => url,
            _ => app.config().build.dev_url.as_ref().ok_or("missing frontend URL")?,
        };
        crate::caption_window::register(app, frontend)?;
        let home = frontend.origin();
        // Only this main webview and its current loopback origin can request a normal close.
        app.add_capability(
            tauri::ipc::CapabilityBuilder::new("main-window-close")
                .window("main")
                .remote(home.ascii_serialization())
                .permission("core:window:allow-close"),
        )?;
        builder = builder.on_navigation(move |url| {
            let allowed = url.scheme() == "about" || url.origin() == home;
            if !allowed {
                log::warn!("kept the main window from navigating to {url}");
            }
            allowed
        });
    }
    let window = builder.build()?;
    #[cfg(target_os = "macos")]
    crate::macos_drop::install(&window)?;
    #[cfg(windows)]
    crate::webview2::forward_dropped_files(&window)?;
    #[cfg(windows)]
    if crate::sys::info::start_muted() {
        crate::webview2::mute_page(&window)?;
    }
    #[cfg(not(windows))]
    let _ = window;
    Ok(())
}
