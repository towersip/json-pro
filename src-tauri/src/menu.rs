//! Native macOS & Windows application menu bar for JSON Pro.

use crate::updater::{GITHUB_RELEASES_PAGE, GITHUB_REPO_URL};
use crate::{focus_main_window, open_external_files};
use tauri::menu::{Menu, MenuEvent, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    // File menu
    let new_tab = MenuItemBuilder::with_id("new-tab", "新建标签页")
        .accelerator("CmdOrCtrl+T")
        .build(app)?;
    let open_file = MenuItemBuilder::with_id("open-file", "打开文件...")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let paste_json = MenuItemBuilder::with_id("paste-json", "从剪贴板粘贴 JSON")
        .accelerator("CmdOrCtrl+Shift+V")
        .build(app)?;
    let save_file = MenuItemBuilder::with_id("save-file", "保存")
        .accelerator("CmdOrCtrl+S")
        .build(app)?;
    let save_file_as = MenuItemBuilder::with_id("save-file-as", "另存为...")
        .accelerator("CmdOrCtrl+Shift+S")
        .build(app)?;
    let export_data = MenuItemBuilder::with_id("export", "导出数据...")
        .accelerator("CmdOrCtrl+E")
        .build(app)?;
    let sample_data = MenuItemBuilder::with_id("sample-data", "载入测试大文件样本...").build(app)?;
    let close_tab = MenuItemBuilder::with_id("close-tab", "关闭当前标签页")
        .accelerator("CmdOrCtrl+W")
        .build(app)?;

    let mut file_builder = SubmenuBuilder::new(app, "文件")
        .item(&new_tab)
        .item(&open_file)
        .item(&paste_json)
        .separator()
        .item(&save_file)
        .item(&save_file_as)
        .item(&export_data)
        .separator()
        .item(&sample_data)
        .separator()
        .item(&close_tab);

    #[cfg(target_os = "macos")]
    {
        file_builder = file_builder.item(&PredefinedMenuItem::close_window(
            app,
            Some("关闭窗口"),
        )?);
    }
    #[cfg(not(target_os = "macos"))]
    {
        file_builder = file_builder.item(&PredefinedMenuItem::quit(app, Some("退出 JSON Pro"))?);
    }
    let file_menu = file_builder.build()?;

    // Edit menu
    let focus_search = MenuItemBuilder::with_id("focus-search", "查找")
        .accelerator("CmdOrCtrl+F")
        .build(app)?;

    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .item(&PredefinedMenuItem::undo(app, Some("撤销"))?)
        .item(&PredefinedMenuItem::redo(app, Some("重做"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, Some("剪切"))?)
        .item(&PredefinedMenuItem::copy(app, Some("复制"))?)
        .item(&PredefinedMenuItem::paste(app, Some("粘贴"))?)
        .item(&PredefinedMenuItem::select_all(app, Some("全选"))?)
        .separator()
        .item(&focus_search)
        .build()?;

    // View menu
    let view_tree = MenuItemBuilder::with_id("view-tree", "树形视图 (Tree)")
        .accelerator("CmdOrCtrl+1")
        .build(app)?;
    let view_table = MenuItemBuilder::with_id("view-table", "表格视图 (Table)")
        .accelerator("CmdOrCtrl+2")
        .build(app)?;
    let view_editor = MenuItemBuilder::with_id("view-editor", "源码视图 (Raw)")
        .accelerator("CmdOrCtrl+3")
        .build(app)?;
    let view_stats = MenuItemBuilder::with_id("view-stats", "结构与 Schema (Stats)")
        .accelerator("CmdOrCtrl+4")
        .build(app)?;

    let view_menu = SubmenuBuilder::new(app, "视图")
        .item(&view_tree)
        .item(&view_table)
        .item(&view_editor)
        .item(&view_stats)
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, Some("切换全屏"))?)
        .build()?;

    // Window menu
    let window_menu = SubmenuBuilder::new(app, "窗口")
        .item(&PredefinedMenuItem::minimize(app, Some("最小化"))?)
        .item(&PredefinedMenuItem::maximize(app, Some("缩放"))?)
        .build()?;

    // Help menu
    let help_about = MenuItemBuilder::with_id("open-about", "关于 JSON Pro").build(app)?;
    let help_check_updates =
        MenuItemBuilder::with_id("check-updates", "检查更新...").build(app)?;
    let help_github =
        MenuItemBuilder::with_id("open-github", "访问 GitHub 开源主页").build(app)?;
    let help_releases =
        MenuItemBuilder::with_id("open-releases", "查看 GitHub Releases").build(app)?;

    let help_menu = SubmenuBuilder::new(app, "帮助")
        .item(&help_about)
        .item(&help_check_updates)
        .separator()
        .item(&help_github)
        .item(&help_releases)
        .build()?;

    #[cfg(target_os = "macos")]
    {
        let mac_about = MenuItemBuilder::with_id("open-about-mac", "关于 JSON Pro").build(app)?;
        let mac_check_updates =
            MenuItemBuilder::with_id("check-updates-mac", "检查更新...").build(app)?;

        let app_menu = SubmenuBuilder::new(app, "JSON Pro")
            .item(&mac_about)
            .item(&mac_check_updates)
            .separator()
            .item(&PredefinedMenuItem::services(app, Some("服务"))?)
            .separator()
            .item(&PredefinedMenuItem::hide(app, Some("隐藏 JSON Pro"))?)
            .item(&PredefinedMenuItem::hide_others(app, Some("隐藏其他"))?)
            .item(&PredefinedMenuItem::show_all(app, Some("显示全部"))?)
            .separator()
            .item(&PredefinedMenuItem::quit(app, Some("退出 JSON Pro"))?)
            .build()?;

        Menu::with_items(
            app,
            &[
                &app_menu,
                &file_menu,
                &edit_menu,
                &view_menu,
                &window_menu,
                &help_menu,
            ],
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        Menu::with_items(
            app,
            &[&file_menu, &edit_menu, &view_menu, &window_menu, &help_menu],
        )
    }
}

fn emit_menu_action(app: &AppHandle, event_name: &str) {
    focus_main_window(app, false);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit(event_name, ());
    } else {
        let _ = app.emit(event_name, ());
    }
}

fn emit_switch_view(app: &AppHandle, mode: &str) {
    focus_main_window(app, false);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("app:switch-view", mode);
    } else {
        let _ = app.emit("app:switch-view", mode);
    }
}

pub fn handle_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "open-about" | "open-about-mac" => emit_menu_action(app, "app:open-about"),
        "check-updates" | "check-updates-mac" => emit_menu_action(app, "app:check-updates"),
        "new-tab" => emit_menu_action(app, "app:new-tab"),
        "paste-json" => emit_menu_action(app, "app:paste-json"),
        "save-file" => emit_menu_action(app, "app:save-file"),
        "save-file-as" => emit_menu_action(app, "app:save-file-as"),
        "export" => emit_menu_action(app, "app:export"),
        "sample-data" => emit_menu_action(app, "app:sample-data"),
        "close-tab" => emit_menu_action(app, "app:close-tab"),
        "focus-search" => emit_menu_action(app, "app:focus-search"),
        "view-tree" => emit_switch_view(app, "tree"),
        "view-table" => emit_switch_view(app, "table"),
        "view-editor" => emit_switch_view(app, "editor"),
        "view-stats" => emit_switch_view(app, "stats"),
        "open-github" => {
            let _ = app.opener().open_url(GITHUB_REPO_URL, None::<&str>);
        }
        "open-releases" => {
            let _ = app.opener().open_url(GITHUB_RELEASES_PAGE, None::<&str>);
        }
        "open-file" => {
            let handle = app.clone();
            app.dialog()
                .file()
                .set_title("选择 JSON / JSONL 文件")
                .add_filter(
                    "JSON 数据文件",
                    &["json", "jsonl", "txt", "geojson", "ndjson", "log"],
                )
                .pick_files(move |selected| {
                    if let Some(files) = selected {
                        let paths: Vec<String> = files
                            .into_iter()
                            .filter_map(|fp| fp.into_path().ok())
                            .map(|p| p.to_string_lossy().to_string())
                            .collect();
                        if !paths.is_empty() {
                            open_external_files(&handle, paths, false);
                        }
                    }
                });
        }
        _ => {}
    }
}
