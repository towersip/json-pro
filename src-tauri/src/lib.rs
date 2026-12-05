//! JSON Pro native Rust backend (Tauri v2).
//!
//! Coordinates single-instance file association opening, macOS/Windows window activation,
//! native drag-and-drop with full OS file paths, native menus, 1GB+ range-backed JSON/JSONL
//! engine, and GitHub Releases auto-updating.

mod file_ops;
mod large_json;
mod menu;
mod updater;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
#[cfg(target_os = "macos")]
use tauri::RunEvent;
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, State, WindowEvent};
use updater::ManagedUpdaterState;

pub struct AppState {
    pub renderer_ready: Mutex<bool>,
    pub pending_open_files: Mutex<Vec<String>>,
    pub should_focus_on_ready: Mutex<bool>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            renderer_ready: Mutex::new(false),
            pending_open_files: Mutex::new(Vec::new()),
            should_focus_on_ready: Mutex::new(false),
        }
    }
}

pub fn is_supported_data_file(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "json" | "jsonl" | "ndjson" | "geojson" | "txt" | "log"
    )
}

fn normalize_supported_file_path(raw: &str, base_dir: Option<&Path>) -> Option<String> {
    if raw.is_empty() {
        return None;
    }
    let path = PathBuf::from(raw);
    let resolved = if path.is_absolute() {
        path
    } else if let Some(base) = base_dir {
        base.join(path)
    } else {
        std::env::current_dir().ok()?.join(path)
    };

    if !is_supported_data_file(&resolved) || !resolved.is_file() {
        return None;
    }
    let canonical = resolved.canonicalize().unwrap_or(resolved);
    Some(canonical.to_string_lossy().to_string())
}

fn extract_files_from_argv(argv: &[String], cwd: Option<&Path>) -> Vec<String> {
    let mut files = Vec::new();
    for arg in argv.iter().skip(1) {
        if arg.is_empty() || arg.starts_with('-') {
            continue;
        }
        if let Some(resolved) = normalize_supported_file_path(arg, cwd) {
            if !files.contains(&resolved) {
                files.push(resolved);
            }
        }
    }
    files
}

/// Focuses and raises the main window reliably on both macOS and Windows.
pub fn focus_main_window(app: &AppHandle, pulse_on_top: bool) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    let _ = window.show();
    let _ = window.set_focus();

    if pulse_on_top && !window.is_fullscreen().unwrap_or(false) {
        let already_on_top = window.is_always_on_top().unwrap_or(false);
        if !already_on_top {
            let _ = window.set_always_on_top(true);
            let win_clone = window.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_millis(80)).await;
                let _ = win_clone.set_always_on_top(false);
            });
        }
    }
}

pub fn open_external_files(app: &AppHandle, raw_paths: Vec<String>, focus_if_empty: bool) {
    let valid_files: Vec<String> = raw_paths
        .into_iter()
        .filter_map(|p| normalize_supported_file_path(&p, None))
        .collect();

    if valid_files.is_empty() && !focus_if_empty {
        return;
    }

    let state = app.state::<AppState>();
    let is_ready = state.renderer_ready.lock().map(|g| *g).unwrap_or(false);

    if is_ready {
        if let Some(window) = app.get_webview_window("main") {
            for file in valid_files {
                let _ = window.emit("app:open-file", file);
            }
        }
        focus_main_window(app, true);
        return;
    }

    if let Ok(mut pending) = state.pending_open_files.lock() {
        for file in valid_files {
            if !pending.contains(&file) {
                pending.push(file);
            }
        }
    }
    if let Ok(mut focus_flag) = state.should_focus_on_ready.lock() {
        *focus_flag = true;
    }
    focus_main_window(app, true);
}

/// Handshake protocol called once React has mounted and registered event listeners.
/// Returns any files queued from OS file associations or CLI startup args.
#[tauri::command]
fn signal_renderer_ready(app: AppHandle, state: State<'_, AppState>) -> Vec<String> {
    if let Ok(mut ready) = state.renderer_ready.lock() {
        *ready = true;
    }
    let files = state
        .pending_open_files
        .lock()
        .map(|mut pending| std::mem::take(&mut *pending))
        .unwrap_or_default();

    let should_focus = state
        .should_focus_on_ready
        .lock()
        .map(|mut flag| {
            let prev = *flag;
            *flag = false;
            prev
        })
        .unwrap_or(false);

    if should_focus {
        focus_main_window(&app, true);
    }

    files
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_args: Vec<String> = std::env::args().collect();
    let startup_files = extract_files_from_argv(&startup_args, None);

    let initial_state = AppState::default();
    if !startup_files.is_empty() {
        if let Ok(mut pending) = initial_state.pending_open_files.lock() {
            *pending = startup_files;
        }
        if let Ok(mut focus) = initial_state.should_focus_on_ready.lock() {
            *focus = true;
        }
    }

    let mut builder = tauri::Builder::default()
        .manage(initial_state)
        .manage(ManagedUpdaterState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build());

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let cwd_path = (!cwd.is_empty()).then(|| PathBuf::from(&cwd));
            let new_files = extract_files_from_argv(&argv, cwd_path.as_deref());
            open_external_files(app, new_files, true);
        }));
    }

    let app = builder
        .setup(|app| {
            let app_menu = menu::build_app_menu(app.handle())?;
            app.set_menu(app_menu)?;
            app.on_menu_event(|handle, event| {
                menu::handle_menu_event(handle, event);
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(drag_event) = event {
                match drag_event {
                    DragDropEvent::Enter { .. } | DragDropEvent::Over { .. } => {
                        let _ = window.emit("app:drag-hover", true);
                    }
                    DragDropEvent::Leave => {
                        let _ = window.emit("app:drag-hover", false);
                    }
                    DragDropEvent::Drop { paths, .. } => {
                        let _ = window.emit("app:drag-hover", false);
                        let path_strings: Vec<String> = paths
                            .iter()
                            .filter(|p| p.is_file())
                            .map(|p| p.to_string_lossy().to_string())
                            .collect();
                        for path in path_strings {
                            let _ = window.emit("app:open-file", path);
                        }
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            signal_renderer_ready,
            file_ops::read_file_text,
            file_ops::read_file_chunk,
            file_ops::save_file_text,
            file_ops::copy_file_path,
            file_ops::get_file_stats,
            file_ops::inspect_json_node,
            file_ops::read_json_rows_cmd,
            file_ops::search_large_file,
            file_ops::fetch_remote_url,
            file_ops::reveal_in_folder,
            file_ops::open_external_url,
            file_ops::get_system_info,
            updater::check_for_updates,
            updater::download_and_install_update,
            updater::relaunch_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building JSON Pro application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        match event {
            RunEvent::Opened { urls } => {
                let paths: Vec<String> = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .map(|p| p.to_string_lossy().to_string())
                    .collect();
                if !paths.is_empty() {
                    open_external_files(app_handle, paths, true);
                }
            }
            RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => {
                focus_main_window(app_handle, false);
            }
            _ => {}
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app_handle, event);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::Builder;

    #[test]
    fn recognizes_supported_json_extensions() {
        assert!(is_supported_data_file(Path::new("/tmp/a.json")));
        assert!(is_supported_data_file(Path::new("/tmp/a.JSONL")));
        assert!(is_supported_data_file(Path::new("/tmp/a.ndjson")));
        assert!(is_supported_data_file(Path::new("/tmp/map.geojson")));
        assert!(is_supported_data_file(Path::new("/tmp/output.log")));
        assert!(!is_supported_data_file(Path::new("/tmp/image.png")));
        assert!(!is_supported_data_file(Path::new("/tmp/noext")));
    }

    #[test]
    fn extracts_only_existing_supported_files_from_argv() {
        let mut f = Builder::new()
            .suffix(".json")
            .tempfile()
            .expect("create temp json");
        f.write_all(b"{}").expect("write json");
        f.flush().expect("flush");

        let path_str = f.path().to_string_lossy().to_string();
        let argv = vec![
            "json-pro".to_string(),
            "--flag".to_string(),
            "/nonexistent/missing.json".to_string(),
            path_str.clone(),
            path_str.clone(),
        ];

        let extracted = extract_files_from_argv(&argv, None);
        assert_eq!(extracted.len(), 1);
        assert!(extracted[0].ends_with(".json"));
    }
}
