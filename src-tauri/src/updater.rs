//! GitHub Releases version detection & true in-app auto-updater (macOS & Windows).
//!
//! Architecture:
//! 1. Primary path: `tauri-plugin-updater` checking
//!    `https://github.com/towersip/json-pro/releases/latest/download/latest.json`
//!    with Ed25519 signature verification and seamless in-app download + install + restart.
//! 2. Zero-config native in-app path: GitHub Releases REST API
//!    `https://api.github.com/repos/towersip/json-pro/releases/latest`
//!    - Downloads the platform update bundle directly inside the app via streaming HTTPS
//!      (strictly restricted to `https://github.com/towersip/json-pro/releases/download/...`)
//!      with real-time progress events and optional `.sha256` integrity verification.
//!    - macOS: extracts `.app.tar.gz` (or mounts `.dmg` silently), verifies the bundle ID
//!      (`com.antigravity.jsonpro`), atomically swaps the running `.app` bundle with automatic
//!      rollback on failure, and relaunches cleanly after releasing the single-instance lock.
//!    - Windows: downloads the NSIS installer inside the app and runs silent in-place upgrade
//!      (`/S`) after exit, then automatically relaunches the updated application.

use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

pub const GITHUB_REPO_URL: &str = "https://github.com/towersip/json-pro";
pub const GITHUB_RELEASES_PAGE: &str = "https://github.com/towersip/json-pro/releases";
pub const GITHUB_RELEASE_DOWNLOAD_PREFIX: &str =
    "https://github.com/towersip/json-pro/releases/download/";
pub const GITHUB_LATEST_API: &str =
    "https://api.github.com/repos/towersip/json-pro/releases/latest";
pub const EXPECTED_BUNDLE_IDENTIFIER: &str = "com.antigravity.jsonpro";

/// Compile-time override for updater public key (optional CI injection)
const COMPILE_TIME_PUBKEY: Option<&str> = option_env!("TAURI_UPDATER_PUBKEY");

#[derive(Debug, Clone)]
pub struct DirectReleaseAsset {
    pub version: String,
    pub asset_name: String,
    pub download_url: String,
    pub sha256_url: Option<String>,
    pub asset_size: u64,
}

pub enum PendingUpdate {
    Signed(Box<Update>),
    DirectAsset(DirectReleaseAsset),
}

#[derive(Debug, Clone)]
pub enum PendingRelaunch {
    #[cfg(target_os = "macos")]
    MacAppBundle(PathBuf),
    #[cfg(target_os = "windows")]
    WindowsSilentInstaller {
        installer_path: PathBuf,
        exe_path: PathBuf,
    },
    Standard,
}

pub struct ManagedUpdaterState {
    pub pending_update: Mutex<Option<PendingUpdate>>,
    pub pending_relaunch: Mutex<Option<PendingRelaunch>>,
    pub is_downloading: AtomicBool,
}

impl Default for ManagedUpdaterState {
    fn default() -> Self {
        Self {
            pending_update: Mutex::new(None),
            pending_relaunch: Mutex::new(None),
            is_downloading: AtomicBool::new(false),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    /// "available" | "up_to_date" | "error"
    pub status: String,
    pub current_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<String>,
    pub can_auto_install: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    pub release_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_size: Option<u64>,
    /// "tauri-updater" | "github-api"
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    /// "downloading" | "installing" | "ready" | "error"
    pub phase: String,
    pub downloaded: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub percent: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallUpdateResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    size: u64,
    browser_download_url: String,
}

/// Normalize version strings like "v1.2.3" or "V1.2.3-beta.1" to semver `Version`.
pub fn parse_semver(raw: &str) -> Option<Version> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    Version::parse(cleaned).ok()
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

pub fn is_trusted_release_url(url: &str) -> bool {
    url.starts_with(GITHUB_RELEASE_DOWNLOAD_PREFIX)
}

pub fn parse_sha256_text(raw: &str) -> Option<String> {
    let token = raw.split_whitespace().next()?.trim().to_ascii_lowercase();
    if token.len() == 64 && token.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(token)
    } else {
        None
    }
}

fn format_hex_lower(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Choose the best in-app updatable asset for the target OS and CPU architecture.
/// On macOS, strongly prefers `.app.tar.gz` (fast direct extraction without mounting a DMG)
/// while still supporting `.dmg` and `.zip` seamlessly inside the app.
fn select_platform_asset<'a>(
    assets: &'a [GitHubAsset],
    os: &str,
    arch: &str,
) -> Option<&'a GitHubAsset> {
    let score = |asset: &GitHubAsset| -> i32 {
        let lower = asset.name.to_lowercase();
        if lower.ends_with(".sig") || lower.ends_with(".json") || lower.ends_with(".sha256") {
            return -100;
        }
        match os {
            "macos" => {
                let is_tar = lower.ends_with(".app.tar.gz") || lower.ends_with(".tar.gz");
                let is_dmg = lower.ends_with(".dmg");
                let is_zip = lower.ends_with(".zip");
                if !is_tar && !is_dmg && !is_zip {
                    return -50;
                }
                let mut s = if is_tar {
                    80
                } else if is_dmg {
                    50
                } else {
                    30
                };
                let is_arm = lower.contains("aarch64") || lower.contains("arm64");
                let is_x64 = lower.contains("x64") || lower.contains("x86_64");
                let is_universal = lower.contains("universal");
                if arch == "aarch64" {
                    if is_arm {
                        s += 40;
                    } else if is_universal {
                        s += 30;
                    } else if is_x64 {
                        s -= 25;
                    }
                } else if arch == "x86_64" {
                    if is_x64 {
                        s += 40;
                    } else if is_universal {
                        s += 30;
                    } else if is_arm {
                        s -= 60;
                    }
                }
                s
            }
            "windows" => {
                let is_exe = lower.ends_with(".exe");
                let is_msi = lower.ends_with(".msi");
                if !is_exe && !is_msi {
                    return -50;
                }
                let mut s = if is_exe { 50 } else { 40 };
                if lower.contains("setup") || lower.contains("nsis") {
                    s += 15;
                }
                let is_arm = lower.contains("arm64") || lower.contains("aarch64");
                let is_x64 = lower.contains("x64") || lower.contains("x86_64");
                if arch == "aarch64" {
                    if is_arm {
                        s += 40;
                    } else if is_x64 {
                        s += 5;
                    }
                } else if is_x64 {
                    s += 40;
                } else if is_arm {
                    s -= 50;
                }
                s
            }
            _ => {
                if lower.ends_with(".appimage") || lower.ends_with(".deb") {
                    30
                } else {
                    -50
                }
            }
        }
    };

    assets
        .iter()
        .filter_map(|asset| {
            let s = score(asset);
            (s > 0).then_some((s, asset))
        })
        .max_by_key(|(s, _)| *s)
        .map(|(_, asset)| asset)
}

fn find_sha256_asset<'a>(assets: &'a [GitHubAsset], asset_name: &str) -> Option<&'a GitHubAsset> {
    let expected = format!("{asset_name}.sha256").to_ascii_lowercase();
    assets
        .iter()
        .find(|a| a.name.to_ascii_lowercase() == expected)
}

pub fn resolve_configured_pubkey(app: &AppHandle) -> Option<String> {
    if let Some(compile_key) = COMPILE_TIME_PUBKEY {
        let trimmed = compile_key.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn supports_direct_in_app_install(os: &str, asset_name: &str) -> bool {
    let lower = asset_name.to_ascii_lowercase();
    match os {
        "macos" => {
            lower.ends_with(".app.tar.gz")
                || lower.ends_with(".tar.gz")
                || lower.ends_with(".dmg")
                || lower.ends_with(".zip")
        }
        "windows" => lower.ends_with(".exe") || lower.ends_with(".msi"),
        _ => false,
    }
}

async fn check_github_releases_api(
    current_version: &str,
) -> (UpdateCheckResult, Option<DirectReleaseAsset>) {
    let error_result = |msg: String| {
        (
            UpdateCheckResult {
                status: "error".to_string(),
                current_version: current_version.to_string(),
                latest_version: None,
                can_auto_install: false,
                release_notes: None,
                published_at: None,
                release_url: GITHUB_RELEASES_PAGE.to_string(),
                download_url: None,
                asset_name: None,
                asset_size: None,
                source: "github-api".to_string(),
                message: None,
                error: Some(msg),
            },
            None,
        )
    };

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("JSON-Pro/{current_version}"))
        .build()
    {
        Ok(c) => c,
        Err(e) => return error_result(format!("无法创建网络客户端: {e}")),
    };

    let response = match client
        .get(GITHUB_LATEST_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return error_result(format!("无法连接 GitHub 检查更新，请检查网络: {e}")),
    };

    let status_code = response.status();
    if status_code == reqwest::StatusCode::NOT_FOUND {
        return (
            UpdateCheckResult {
                status: "up_to_date".to_string(),
                current_version: current_version.to_string(),
                latest_version: Some(current_version.to_string()),
                can_auto_install: false,
                release_notes: None,
                published_at: None,
                release_url: GITHUB_RELEASES_PAGE.to_string(),
                download_url: None,
                asset_name: None,
                asset_size: None,
                source: "github-api".to_string(),
                message: Some("GitHub 仓库尚未发布正式 Release 版本，当前已是最新版本。".to_string()),
                error: None,
            },
            None,
        );
    }

    if !status_code.is_success() {
        let hint = if status_code == reqwest::StatusCode::FORBIDDEN {
            "GitHub API 访问频率受限，请稍后再试或直接打开 GitHub Releases 页面查看".to_string()
        } else {
            format!("GitHub API 返回状态码 HTTP {}", status_code.as_u16())
        };
        return error_result(hint);
    }

    let release: GitHubRelease = match response.json().await {
        Ok(r) => r,
        Err(e) => return error_result(format!("解析 GitHub Release 元数据失败: {e}")),
    };

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let release_url = release
        .html_url
        .unwrap_or_else(|| GITHUB_RELEASES_PAGE.to_string());
    let release_notes = release.body.or(release.name);

    if !is_newer_version(current_version, &latest_version) {
        return (
            UpdateCheckResult {
                status: "up_to_date".to_string(),
                current_version: current_version.to_string(),
                latest_version: Some(latest_version),
                can_auto_install: false,
                release_notes,
                published_at: release.published_at,
                release_url,
                download_url: None,
                asset_name: None,
                asset_size: None,
                source: "github-api".to_string(),
                message: Some("当前已是最新版本".to_string()),
                error: None,
            },
            None,
        );
    }

    let best_asset =
        select_platform_asset(&release.assets, std::env::consts::OS, std::env::consts::ARCH);

    let direct_asset = best_asset.and_then(|asset| {
        if !is_trusted_release_url(&asset.browser_download_url) {
            return None;
        }
        if !supports_direct_in_app_install(std::env::consts::OS, &asset.name) {
            return None;
        }
        let sha256_url = find_sha256_asset(&release.assets, &asset.name)
            .map(|a| a.browser_download_url.clone())
            .filter(|url| is_trusted_release_url(url));

        Some(DirectReleaseAsset {
            version: latest_version.clone(),
            asset_name: asset.name.clone(),
            download_url: asset.browser_download_url.clone(),
            sha256_url,
            asset_size: asset.size,
        })
    });

    let can_auto_install = direct_asset.is_some();

    (
        UpdateCheckResult {
            status: "available".to_string(),
            current_version: current_version.to_string(),
            latest_version: Some(latest_version),
            can_auto_install,
            release_notes,
            published_at: release.published_at,
            release_url,
            download_url: best_asset.map(|a| a.browser_download_url.clone()),
            asset_name: best_asset.map(|a| a.name.clone()),
            asset_size: best_asset.map(|a| a.size),
            source: "github-api".to_string(),
            message: if can_auto_install {
                Some("支持应用内一键下载并自动更新，无需手动下载或安装".to_string())
            } else {
                Some("当前 Release 暂未包含适用于此系统的自动更新包".to_string())
            },
            error: None,
        },
        direct_asset,
    )
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, ManagedUpdaterState>,
) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();

    // Clear stale pending update before a fresh check
    {
        let mut guard = state.pending_update.lock().await;
        *guard = None;
    }

    // 1. Try signed Tauri updater first when an Ed25519 public key is configured
    if let Some(pubkey) = resolve_configured_pubkey(&app) {
        if let Ok(updater) = app.updater_builder().pubkey(pubkey).build() {
            match updater.check().await {
                Ok(Some(update)) => {
                    let latest_version = update.version.clone();
                    let release_notes = update.body.clone();
                    let published_at = update.date.map(|d| d.to_string());
                    let download_url = Some(update.download_url.to_string());
                    let release_url = format!("{GITHUB_RELEASES_PAGE}/tag/v{latest_version}");

                    let mut guard = state.pending_update.lock().await;
                    *guard = Some(PendingUpdate::Signed(Box::new(update)));

                    return Ok(UpdateCheckResult {
                        status: "available".to_string(),
                        current_version,
                        latest_version: Some(latest_version),
                        can_auto_install: true,
                        release_notes,
                        published_at,
                        release_url,
                        download_url,
                        asset_name: None,
                        asset_size: None,
                        source: "tauri-updater".to_string(),
                        message: Some("发现新版本，支持应用内一键下载校验并自动更新".to_string()),
                        error: None,
                    });
                }
                Ok(None) => {
                    return Ok(UpdateCheckResult {
                        status: "up_to_date".to_string(),
                        current_version: current_version.clone(),
                        latest_version: Some(current_version),
                        can_auto_install: false,
                        release_notes: None,
                        published_at: None,
                        release_url: GITHUB_RELEASES_PAGE.to_string(),
                        download_url: None,
                        asset_name: None,
                        asset_size: None,
                        source: "tauri-updater".to_string(),
                        message: Some("当前已是最新版本".to_string()),
                        error: None,
                    });
                }
                Err(_) => {
                    // Fall through to native GitHub Releases direct in-app updater
                }
            }
        }
    }

    // 2. Native GitHub Releases direct in-app updater (downloads & installs in-place)
    let (result, direct_asset) = check_github_releases_api(&current_version).await;
    if let Some(asset) = direct_asset {
        let mut guard = state.pending_update.lock().await;
        *guard = Some(PendingUpdate::DirectAsset(asset));
    }

    Ok(result)
}

fn emit_progress(app: &AppHandle, event: UpdateProgressEvent) {
    let _ = app.emit("updater:progress", event);
}

/// Walk ancestor paths to locate the enclosing `.app` bundle directory (macOS).
pub fn find_app_bundle_ancestor(exe_path: &Path) -> Option<PathBuf> {
    for ancestor in exe_path.ancestors() {
        if ancestor
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("app"))
            && ancestor.is_dir()
        {
            return Some(ancestor.to_path_buf());
        }
    }
    None
}

/// Validate an extracted macOS `.app` bundle before replacing the live application.
pub fn validate_macos_app_bundle(bundle_path: &Path) -> Result<(), String> {
    let plist_path = bundle_path.join("Contents").join("Info.plist");
    if !plist_path.is_file() {
        return Err("更新包缺少 Contents/Info.plist，已中止安装".to_string());
    }
    let plist_bytes =
        fs::read(&plist_path).map_err(|e| format!("无法读取更新包 Info.plist: {e}"))?;
    let plist_text = String::from_utf8_lossy(&plist_bytes);
    if !plist_text.contains(EXPECTED_BUNDLE_IDENTIFIER) {
        return Err("更新包应用标识不匹配，已中止安装".to_string());
    }

    let macos_dir = bundle_path.join("Contents").join("MacOS");
    let has_bin = fs::read_dir(&macos_dir)
        .map_err(|e| format!("更新包缺少 Contents/MacOS 目录: {e}"))?
        .filter_map(Result::ok)
        .any(|entry| entry.path().is_file());
    if !has_bin {
        return Err("更新包缺少可执行文件，已中止安装".to_string());
    }
    Ok(())
}

/// Atomically replace `target_dir` with `staged_dir` using a backup path in the same parent directory.
/// Automatically rolls back to the original directory if swapping in the new bundle fails.
pub fn swap_directory_atomically(
    target_dir: &Path,
    staged_dir: &Path,
    backup_dir: &Path,
) -> Result<(), String> {
    if backup_dir.exists() {
        let _ = fs::remove_dir_all(backup_dir);
    }

    fs::rename(target_dir, backup_dir)
        .map_err(|e| format!("无法备份当前应用目录（可能缺少写入权限）: {e}"))?;

    if let Err(err) = fs::rename(staged_dir, target_dir) {
        let rollback_err = fs::rename(backup_dir, target_dir).err();
        return Err(match rollback_err {
            Some(rb) => format!("替换应用失败 ({err})，回滚异常 ({rb})"),
            None => format!("替换应用失败，已自动恢复原版本: {err}"),
        });
    }

    let _ = fs::remove_dir_all(backup_dir);
    Ok(())
}

#[cfg(target_os = "macos")]
struct TempDirGuard(PathBuf);

#[cfg(target_os = "macos")]
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[cfg(target_os = "macos")]
struct DmgMountGuard(PathBuf);

#[cfg(target_os = "macos")]
impl Drop for DmgMountGuard {
    fn drop(&mut self) {
        let _ = std::process::Command::new("/usr/bin/hdiutil")
            .args(["detach", "-force"])
            .arg(&self.0)
            .output();
    }
}

#[cfg(target_os = "macos")]
fn locate_app_bundle_in_dir(dir: &Path) -> Option<PathBuf> {
    // Check direct children first
    let entries: Vec<PathBuf> = fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .collect();

    for path in &entries {
        if path.is_dir()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("app"))
        {
            return Some(path.clone());
        }
    }
    // Check one level deeper in case archive contains a wrapper folder
    for path in &entries {
        if path.is_dir() {
            if let Ok(sub) = fs::read_dir(path) {
                for entry in sub.filter_map(Result::ok) {
                    let sub_path = entry.path();
                    if sub_path.is_dir()
                        && sub_path
                            .extension()
                            .and_then(|e| e.to_str())
                            .is_some_and(|e| e.eq_ignore_ascii_case("app"))
                    {
                        return Some(sub_path);
                    }
                }
            }
        }
    }
    None
}

#[cfg(target_os = "macos")]
fn install_macos_direct_update(
    downloaded_file: &Path,
    asset_name: &str,
) -> Result<PathBuf, String> {
    let current_exe =
        std::env::current_exe().map_err(|e| format!("无法获取当前可执行文件路径: {e}"))?;
    let target_app = find_app_bundle_ancestor(&current_exe).ok_or_else(|| {
        "当前处于本地开发调试模式，请在打包后的正式 .app 应用内执行应用内更新".to_string()
    })?;

    if target_app.starts_with("/Volumes/") {
        return Err(
            "当前正从只读磁盘镜像 (DMG) 运行，请先将 JSON Pro 拖入「应用程序」文件夹后再更新"
                .to_string(),
        );
    }

    let parent_dir = target_app
        .parent()
        .ok_or_else(|| "无法定位应用程序所在目录".to_string())?;
    let app_file_name = target_app
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("JSON Pro.app");

    let pid = std::process::id();
    let stage_dir = parent_dir.join(format!(".json-pro-update-stage-{pid}"));
    if stage_dir.exists() {
        let _ = fs::remove_dir_all(&stage_dir);
    }
    fs::create_dir_all(&stage_dir).map_err(|e| {
        format!(
            "没有权限写入 {}（{e}），请确认 JSON Pro 安装在当前用户可写的应用程序目录",
            parent_dir.display()
        )
    })?;
    let _stage_guard = TempDirGuard(stage_dir.clone());

    let lower = asset_name.to_ascii_lowercase();
    let extracted_app = if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        let extract_dir = stage_dir.join("extracted");
        fs::create_dir_all(&extract_dir).map_err(|e| format!("无法创建解压目录: {e}"))?;
        let output = std::process::Command::new("/usr/bin/tar")
            .arg("-xzf")
            .arg(downloaded_file)
            .arg("-C")
            .arg(&extract_dir)
            .output()
            .map_err(|e| format!("无法调用 tar 解压更新包: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("解压更新包失败: {}", stderr.trim()));
        }
        locate_app_bundle_in_dir(&extract_dir)
            .ok_or_else(|| "更新归档中未找到 .app 应用包".to_string())?
    } else if lower.ends_with(".zip") {
        let extract_dir = stage_dir.join("extracted");
        fs::create_dir_all(&extract_dir).map_err(|e| format!("无法创建解压目录: {e}"))?;
        let output = std::process::Command::new("/usr/bin/ditto")
            .arg("-xk")
            .arg(downloaded_file)
            .arg(&extract_dir)
            .output()
            .map_err(|e| format!("无法调用 ditto 解压更新包: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("解压 ZIP 更新包失败: {}", stderr.trim()));
        }
        locate_app_bundle_in_dir(&extract_dir)
            .ok_or_else(|| "ZIP 更新包中未找到 .app 应用包".to_string())?
    } else if lower.ends_with(".dmg") {
        let mount_dir = std::env::temp_dir().join(format!("json-pro-dmg-mount-{pid}"));
        if mount_dir.exists() {
            let _ = fs::remove_dir_all(&mount_dir);
        }
        fs::create_dir_all(&mount_dir).map_err(|e| format!("无法创建挂载目录: {e}"))?;
        let _mount_dir_guard = TempDirGuard(mount_dir.clone());

        let attach = std::process::Command::new("/usr/bin/hdiutil")
            .arg("attach")
            .arg(downloaded_file)
            .args(["-nobrowse", "-readonly", "-mountpoint"])
            .arg(&mount_dir)
            .output()
            .map_err(|e| format!("无法静默挂载更新镜像: {e}"))?;
        if !attach.status.success() {
            let stderr = String::from_utf8_lossy(&attach.stderr);
            return Err(format!("挂载更新镜像失败: {}", stderr.trim()));
        }
        let _dmg_guard = DmgMountGuard(mount_dir.clone());

        let mounted_app = locate_app_bundle_in_dir(&mount_dir)
            .ok_or_else(|| "更新镜像中未找到 .app 应用包".to_string())?;
        let copied_app = stage_dir.join(app_file_name);
        let copy = std::process::Command::new("/usr/bin/ditto")
            .arg(&mounted_app)
            .arg(&copied_app)
            .output()
            .map_err(|e| format!("复制新版应用失败: {e}"))?;
        if !copy.status.success() {
            let stderr = String::from_utf8_lossy(&copy.stderr);
            return Err(format!("复制新版应用失败: {}", stderr.trim()));
        }
        copied_app
    } else {
        return Err(format!("暂不支持该更新包格式: {asset_name}"));
    };

    validate_macos_app_bundle(&extracted_app)?;

    // Clear quarantine flag so macOS launches the updated app smoothly
    let _ = std::process::Command::new("/usr/bin/xattr")
        .args(["-dr", "com.apple.quarantine"])
        .arg(&extracted_app)
        .output();

    // Place the validated bundle directly inside parent_dir for an atomic same-volume swap
    let staged_ready_app = stage_dir.join(app_file_name);
    let swap_source = if extracted_app != staged_ready_app {
        fs::rename(&extracted_app, &staged_ready_app)
            .map_err(|e| format!("准备新版应用包失败: {e}"))?;
        staged_ready_app
    } else {
        extracted_app
    };

    let backup_app = parent_dir.join(format!(".{app_file_name}.backup-{pid}"));
    swap_directory_atomically(&target_app, &swap_source, &backup_app)?;

    Ok(target_app)
}

#[cfg(target_os = "windows")]
fn install_windows_direct_update(
    downloaded_file: &Path,
) -> Result<(PathBuf, PathBuf), String> {
    let exe_path =
        std::env::current_exe().map_err(|e| format!("无法获取当前程序路径: {e}"))?;
    if !downloaded_file.is_file() {
        return Err("已下载的更新程序不存在".to_string());
    }
    Ok((downloaded_file.to_path_buf(), exe_path))
}

async fn run_direct_asset_update(
    app: &AppHandle,
    asset: &DirectReleaseAsset,
) -> Result<PendingRelaunch, String> {
    if !is_trusted_release_url(&asset.download_url) {
        return Err("更新下载地址不受信任，已拒绝下载".to_string());
    }

    let current_version = app.package_info().version.to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .user_agent(format!("JSON-Pro/{current_version}"))
        .build()
        .map_err(|e| format!("无法创建下载客户端: {e}"))?;

    // Optional SHA-256 checksum fetch before streaming the binary
    let expected_sha256 = if let Some(sha_url) = &asset.sha256_url {
        if is_trusted_release_url(sha_url) {
            match client.get(sha_url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    resp.text().await.ok().and_then(|t| parse_sha256_text(&t))
                }
                _ => None,
            }
        } else {
            None
        }
    } else {
        None
    };

    let mut response = client
        .get(&asset.download_url)
        .send()
        .await
        .map_err(|e| format!("下载更新包失败，请检查网络连接: {e}"))?;

    if !response.status().is_success() {
        return Err(format!(
            "下载更新包失败: HTTP {}",
            response.status().as_u16()
        ));
    }

    let total_size = response
        .content_length()
        .or_else(|| (asset.asset_size > 0).then_some(asset.asset_size));

    let pid = std::process::id();
    let download_dir =
        std::env::temp_dir().join(format!("json-pro-update-{}-{pid}", asset.version));
    if download_dir.exists() {
        let _ = fs::remove_dir_all(&download_dir);
    }
    fs::create_dir_all(&download_dir).map_err(|e| format!("无法创建临时下载目录: {e}"))?;

    let safe_file_name = Path::new(&asset.asset_name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("json-pro-update.bin");
    let download_file_path = download_dir.join(safe_file_name);

    let mut file =
        File::create(&download_file_path).map_err(|e| format!("无法创建临时更新文件: {e}"))?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("读取更新数据流中断: {e}"))?
    {
        file.write_all(&chunk)
            .map_err(|e| format!("写入临时更新文件失败: {e}"))?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;

        let now = Instant::now();
        let reached_end = total_size.is_some_and(|tot| downloaded >= tot);
        if now.duration_since(last_emit) >= Duration::from_millis(80) || reached_end {
            last_emit = now;
            let percent = total_size.and_then(|tot| {
                (tot > 0).then_some(((downloaded as f64 / tot as f64) * 100.0).min(100.0))
            });
            emit_progress(
                app,
                UpdateProgressEvent {
                    phase: "downloading".to_string(),
                    downloaded,
                    total: total_size,
                    percent,
                    message: None,
                },
            );
        }
    }

    file.flush()
        .map_err(|e| format!("刷新临时更新文件失败: {e}"))?;
    drop(file);

    if downloaded < 100 * 1024 {
        let _ = fs::remove_dir_all(&download_dir);
        return Err("下载的更新包不完整或无效，请稍后重试".to_string());
    }

    if let Some(expected_hex) = expected_sha256 {
        let actual_hex = format_hex_lower(&hasher.finalize());
        if actual_hex != expected_hex {
            let _ = fs::remove_dir_all(&download_dir);
            return Err("更新包 SHA-256 完整性校验失败，已自动丢弃并中止安装".to_string());
        }
    }

    emit_progress(
        app,
        UpdateProgressEvent {
            phase: "installing".to_string(),
            downloaded,
            total: total_size.or(Some(downloaded)),
            percent: Some(100.0),
            message: Some("下载完成，正在应用内原地安装更新...".to_string()),
        },
    );

    #[cfg(target_os = "macos")]
    {
        let dl_path = download_file_path.clone();
        let name = asset.asset_name.clone();
        let install_res =
            tokio::task::spawn_blocking(move || install_macos_direct_update(&dl_path, &name))
                .await
                .map_err(|e| format!("安装更新后台任务异常: {e}"))?;

        // Clean up temporary downloaded archive after swapping the app bundle
        let _ = fs::remove_dir_all(&download_dir);

        let target_app = install_res?;
        emit_progress(
            app,
            UpdateProgressEvent {
                phase: "ready".to_string(),
                downloaded,
                total: total_size.or(Some(downloaded)),
                percent: Some(100.0),
                message: Some("更新已在应用内安装完成，重启应用即可生效".to_string()),
            },
        );
        Ok(PendingRelaunch::MacAppBundle(target_app))
    }

    #[cfg(target_os = "windows")]
    {
        let (installer_path, exe_path) = install_windows_direct_update(&download_file_path)?;
        emit_progress(
            app,
            UpdateProgressEvent {
                phase: "ready".to_string(),
                downloaded,
                total: total_size.or(Some(downloaded)),
                percent: Some(100.0),
                message: Some("更新已就绪，点击「立即重启应用」将自动静默升级并重启".to_string()),
            },
        );
        Ok(PendingRelaunch::WindowsSilentInstaller {
            installer_path,
            exe_path,
        })
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = fs::remove_dir_all(&download_dir);
        Err("当前操作系统暂不支持应用内自动替换，请前往 GitHub Releases 更新".to_string())
    }
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    state: State<'_, ManagedUpdaterState>,
) -> Result<InstallUpdateResult, String> {
    if state
        .is_downloading
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok(InstallUpdateResult {
            success: false,
            error: Some("正在下载更新中，请稍候".to_string()),
        });
    }

    let update_opt = {
        let mut guard = state.pending_update.lock().await;
        guard.take()
    };

    let Some(pending) = update_opt else {
        state.is_downloading.store(false, Ordering::SeqCst);
        return Ok(InstallUpdateResult {
            success: false,
            error: Some("没有可安装的待更新包，请先重新检查更新".to_string()),
        });
    };

    match pending {
        PendingUpdate::DirectAsset(asset) => {
            let outcome = run_direct_asset_update(&app, &asset).await;
            state.is_downloading.store(false, Ordering::SeqCst);
            match outcome {
                Ok(relaunch_mode) => {
                    let mut relaunch_guard = state.pending_relaunch.lock().await;
                    *relaunch_guard = Some(relaunch_mode);
                    Ok(InstallUpdateResult {
                        success: true,
                        error: None,
                    })
                }
                Err(err_msg) => {
                    // Restore pending asset so the user can retry directly without re-checking
                    let mut guard = state.pending_update.lock().await;
                    *guard = Some(PendingUpdate::DirectAsset(asset));
                    emit_progress(
                        &app,
                        UpdateProgressEvent {
                            phase: "error".to_string(),
                            downloaded: 0,
                            total: None,
                            percent: None,
                            message: Some(err_msg.clone()),
                        },
                    );
                    Ok(InstallUpdateResult {
                        success: false,
                        error: Some(err_msg),
                    })
                }
            }
        }
        PendingUpdate::Signed(update) => {
            let app_for_progress = app.clone();
            let app_for_finish = app.clone();
            let downloaded_bytes = Arc::new(std::sync::atomic::AtomicU64::new(0));
            let total_bytes = Arc::new(std::sync::atomic::AtomicU64::new(0));
            let last_emit =
                Arc::new(std::sync::Mutex::new(Instant::now() - Duration::from_secs(1)));

            let downloaded_clone = downloaded_bytes.clone();
            let total_clone = total_bytes.clone();
            let last_emit_clone = last_emit.clone();

            let downloaded_finish = downloaded_bytes.clone();
            let total_finish = total_bytes.clone();

            let result = update
                .download_and_install(
                    move |chunk_len, content_length| {
                        let downloaded = downloaded_clone
                            .fetch_add(chunk_len as u64, Ordering::Relaxed)
                            + chunk_len as u64;
                        if let Some(total) = content_length {
                            total_clone.store(total, Ordering::Relaxed);
                        }
                        let total = content_length.or_else(|| {
                            let stored = total_clone.load(Ordering::Relaxed);
                            (stored > 0).then_some(stored)
                        });
                        let should_emit = last_emit_clone
                            .lock()
                            .map(|mut t| {
                                let now = Instant::now();
                                if now.duration_since(*t) >= Duration::from_millis(80)
                                    || total.is_some_and(|tot| downloaded >= tot)
                                {
                                    *t = now;
                                    true
                                } else {
                                    false
                                }
                            })
                            .unwrap_or(true);

                        if should_emit {
                            let percent = total.and_then(|tot| {
                                (tot > 0).then_some(
                                    ((downloaded as f64 / tot as f64) * 100.0).min(100.0),
                                )
                            });
                            emit_progress(
                                &app_for_progress,
                                UpdateProgressEvent {
                                    phase: "downloading".to_string(),
                                    downloaded,
                                    total,
                                    percent,
                                    message: None,
                                },
                            );
                        }
                    },
                    move || {
                        let downloaded = downloaded_finish.load(Ordering::Relaxed);
                        let total = total_finish.load(Ordering::Relaxed);
                        emit_progress(
                            &app_for_finish,
                            UpdateProgressEvent {
                                phase: "installing".to_string(),
                                downloaded,
                                total: (total > 0).then_some(total),
                                percent: Some(100.0),
                                message: Some("下载并校验签名完成，正在安装更新...".to_string()),
                            },
                        );
                    },
                )
                .await;

            state.is_downloading.store(false, Ordering::SeqCst);

            match result {
                Ok(()) => {
                    let downloaded = downloaded_bytes.load(Ordering::Relaxed);
                    let total = total_bytes.load(Ordering::Relaxed);
                    let mut relaunch_guard = state.pending_relaunch.lock().await;
                    #[cfg(target_os = "macos")]
                    {
                        *relaunch_guard = std::env::current_exe()
                            .ok()
                            .and_then(|exe| find_app_bundle_ancestor(&exe))
                            .map(PendingRelaunch::MacAppBundle)
                            .or(Some(PendingRelaunch::Standard));
                    }
                    #[cfg(not(target_os = "macos"))]
                    {
                        *relaunch_guard = Some(PendingRelaunch::Standard);
                    }

                    emit_progress(
                        &app,
                        UpdateProgressEvent {
                            phase: "ready".to_string(),
                            downloaded,
                            total: (total > 0).then_some(total),
                            percent: Some(100.0),
                            message: Some("更新安装完成，重启应用即可生效".to_string()),
                        },
                    );
                    Ok(InstallUpdateResult {
                        success: true,
                        error: None,
                    })
                }
                Err(err) => {
                    let err_msg = format!("下载或安装更新失败: {err}");
                    emit_progress(
                        &app,
                        UpdateProgressEvent {
                            phase: "error".to_string(),
                            downloaded: downloaded_bytes.load(Ordering::Relaxed),
                            total: None,
                            percent: None,
                            message: Some(err_msg.clone()),
                        },
                    );
                    Ok(InstallUpdateResult {
                        success: false,
                        error: Some(err_msg),
                    })
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn spawn_windows_silent_upgrade_and_relaunch(
    installer_path: &Path,
    exe_path: &Path,
    current_pid: u32,
) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let script_path = std::env::temp_dir().join(format!("json-pro-apply-{current_pid}.cmd"));
    let is_msi = installer_path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("msi"));

    let install_cmd = if is_msi {
        format!(
            "msiexec /i \"{}\" /passive /norestart",
            installer_path.display()
        )
    } else {
        format!("\"{}\" /S", installer_path.display())
    };

    let script = format!(
        "@echo off\r\n\
         setlocal\r\n\
         :wait\r\n\
         tasklist /FI \"PID eq {current_pid}\" 2>NUL | find \"{current_pid}\" >NUL\r\n\
         if not errorlevel 1 (\r\n\
           timeout /t 1 /nobreak >NUL\r\n\
           goto wait\r\n\
         )\r\n\
         {install_cmd}\r\n\
         del /F /Q \"{}\" >NUL 2>&1\r\n\
         start \"\" \"{}\"\r\n\
         (goto) 2>NUL & del \"%~f0\"\r\n",
        installer_path.display(),
        exe_path.display(),
    );

    fs::write(&script_path, script).map_err(|e| format!("无法生成静默更新脚本: {e}"))?;

    std::process::Command::new("cmd.exe")
        .args(["/C", &script_path.to_string_lossy()])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("无法启动静默升级进程: {e}"))?;

    Ok(())
}

#[tauri::command]
pub async fn relaunch_app(
    app: AppHandle,
    state: State<'_, ManagedUpdaterState>,
) -> Result<(), String> {
    let pending = {
        let mut guard = state.pending_relaunch.lock().await;
        guard.take()
    };

    match pending {
        #[cfg(target_os = "macos")]
        Some(PendingRelaunch::MacAppBundle(app_path)) => {
            let pid = std::process::id();
            let spawned = std::process::Command::new("/bin/sh")
                .arg("-c")
                .arg("pid=\"$1\"; app=\"$2\"; i=0; while kill -0 \"$pid\" 2>/dev/null && [ \"$i\" -lt 100 ]; do sleep 0.1; i=$((i+1)); done; open -n \"$app\"")
                .arg("_")
                .arg(pid.to_string())
                .arg(&app_path)
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn();

            if spawned.is_ok() {
                app.exit(0);
                return Ok(());
            }
            app.restart();
        }
        #[cfg(target_os = "windows")]
        Some(PendingRelaunch::WindowsSilentInstaller {
            installer_path,
            exe_path,
        }) => {
            let pid = std::process::id();
            if spawn_windows_silent_upgrade_and_relaunch(&installer_path, &exe_path, pid).is_ok() {
                app.exit(0);
                return Ok(());
            }
            app.restart();
        }
        Some(PendingRelaunch::Standard) | None => {
            app.restart();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn compares_semver_versions_correctly() {
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.0", "v1.1.0"));
        assert!(is_newer_version("1.2.3", "V2.0.0"));
        assert!(!is_newer_version("1.0.0", "1.0.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
        assert!(!is_newer_version("1.0.0", "1.0.0-beta.1"));
        assert!(is_newer_version("1.0.0-beta.1", "1.0.0"));
    }

    #[test]
    fn validates_trusted_release_urls_and_sha256_digests() {
        assert!(is_trusted_release_url(
            "https://github.com/towersip/json-pro/releases/download/v1.0.2/JSON.Pro_1.0.2_aarch64.app.tar.gz"
        ));
        assert!(!is_trusted_release_url(
            "https://evil.example.com/releases/download/v1.0.2/fake.dmg"
        ));
        assert!(!is_trusted_release_url(
            "http://github.com/towersip/json-pro/releases/download/v1.0.2/fake.dmg"
        ));

        let digest = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
        assert_eq!(
            parse_sha256_text(&format!("{digest}  JSON.Pro_1.0.2_aarch64.app.tar.gz\n")),
            Some(digest.to_string())
        );
        assert_eq!(parse_sha256_text("not-a-valid-sha"), None);
    }

    #[test]
    fn picks_best_in_app_asset_for_macos_and_windows() {
        let assets = vec![
            GitHubAsset {
                name: "latest.json".into(),
                size: 1200,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/latest.json".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_aarch64.app.tar.gz".into(),
                size: 7_500_000,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/JSON.Pro_1.1.0_aarch64.app.tar.gz".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_aarch64.app.tar.gz.sha256".into(),
                size: 96,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/JSON.Pro_1.1.0_aarch64.app.tar.gz.sha256".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_aarch64.dmg".into(),
                size: 8_000_000,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/JSON.Pro_1.1.0_aarch64.dmg".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_x64.dmg".into(),
                size: 8_500_000,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/JSON.Pro_1.1.0_x64.dmg".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_x64-setup.exe".into(),
                size: 10_000_000,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/JSON.Pro_1.1.0_x64-setup.exe".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_x64-setup.exe.sig".into(),
                size: 200,
                browser_download_url: "https://github.com/towersip/json-pro/releases/download/v1.1.0/JSON.Pro_1.1.0_x64-setup.exe.sig".into(),
            },
        ];

        // Prefers .app.tar.gz on macOS ARM64 when available
        let mac_arm = select_platform_asset(&assets, "macos", "aarch64").unwrap();
        assert_eq!(mac_arm.name, "JSON.Pro_1.1.0_aarch64.app.tar.gz");
        assert!(find_sha256_asset(&assets, &mac_arm.name).is_some());

        // Falls back cleanly to .dmg on macOS Intel when only .dmg exists for x64
        let mac_x64 = select_platform_asset(&assets, "macos", "x86_64").unwrap();
        assert_eq!(mac_x64.name, "JSON.Pro_1.1.0_x64.dmg");

        let win_x64 = select_platform_asset(&assets, "windows", "x86_64").unwrap();
        assert_eq!(win_x64.name, "JSON.Pro_1.1.0_x64-setup.exe");

        let win_arm = select_platform_asset(&assets, "windows", "aarch64").unwrap();
        assert_eq!(win_arm.name, "JSON.Pro_1.1.0_x64-setup.exe");
    }

    #[test]
    fn validates_and_atomically_swaps_app_bundles_with_rollback() {
        let tmp = TempDir::new().expect("temp dir");
        let target_app = tmp.path().join("JSON Pro.app");
        let staged_app = tmp.path().join("staged.app");
        let backup_app = tmp.path().join(".JSON Pro.app.backup");

        // Build old and new fake .app bundles
        for (bundle, ver) in [(&target_app, "1.0.0"), (&staged_app, "1.0.2")] {
            fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
            fs::write(
                bundle.join("Contents/Info.plist"),
                format!("<dict><string>{EXPECTED_BUNDLE_IDENTIFIER}</string><string>{ver}</string></dict>"),
            )
            .unwrap();
            fs::write(bundle.join("Contents/MacOS/json-pro"), ver).unwrap();
        }

        assert!(validate_macos_app_bundle(&staged_app).is_ok());
        assert_eq!(
            find_app_bundle_ancestor(&target_app.join("Contents/MacOS/json-pro")),
            Some(target_app.clone())
        );

        swap_directory_atomically(&target_app, &staged_app, &backup_app).expect("atomic swap");
        assert!(!backup_app.exists());
        assert!(!staged_app.exists());
        assert_eq!(
            fs::read_to_string(target_app.join("Contents/MacOS/json-pro")).unwrap(),
            "1.0.2"
        );

        // Verify rollback restores original bundle when staged path is missing
        let missing_staged = tmp.path().join("does-not-exist.app");
        let err = swap_directory_atomically(&target_app, &missing_staged, &backup_app)
            .expect_err("swap with missing staged dir must fail and roll back");
        assert!(err.contains("已自动恢复原版本"));
        assert_eq!(
            fs::read_to_string(target_app.join("Contents/MacOS/json-pro")).unwrap(),
            "1.0.2"
        );
    }

    #[test]
    fn rejects_invalid_macos_app_bundle_identifier() {
        let tmp = TempDir::new().expect("temp dir");
        let bad_app = tmp.path().join("Other.app");
        fs::create_dir_all(bad_app.join("Contents/MacOS")).unwrap();
        fs::write(
            bad_app.join("Contents/Info.plist"),
            "<dict><string>com.example.other</string></dict>",
        )
        .unwrap();
        fs::write(bad_app.join("Contents/MacOS/other"), "bin").unwrap();

        let err = validate_macos_app_bundle(&bad_app).expect_err("wrong bundle id must fail");
        assert!(err.contains("应用标识不匹配"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn extracts_and_verifies_real_macos_tar_gz_bundle() {
        let tmp = TempDir::new().expect("temp dir");
        let src_dir = tmp.path().join("src");
        let app_dir = src_dir.join("JSON Pro.app");
        fs::create_dir_all(app_dir.join("Contents/MacOS")).unwrap();
        fs::write(
            app_dir.join("Contents/Info.plist"),
            format!("<plist><dict><string>{EXPECTED_BUNDLE_IDENTIFIER}</string></dict></plist>"),
        )
        .unwrap();
        fs::write(app_dir.join("Contents/MacOS/json-pro"), "v1.0.2-binary").unwrap();

        let archive = tmp.path().join("JSON.Pro_1.0.2_aarch64.app.tar.gz");
        let pack = std::process::Command::new("/usr/bin/tar")
            .env("COPYFILE_DISABLE", "1")
            .args(["-czf"])
            .arg(&archive)
            .arg("-C")
            .arg(&src_dir)
            .arg("JSON Pro.app")
            .output()
            .expect("tar pack");
        assert!(pack.status.success());

        // Compute SHA-256 and parse it back cleanly
        let bytes = fs::read(&archive).unwrap();
        let digest = format_hex_lower(&Sha256::digest(&bytes));
        assert_eq!(
            parse_sha256_text(&format!("{digest}  JSON.Pro_1.0.2_aarch64.app.tar.gz\n")),
            Some(digest)
        );

        let extract_dir = tmp.path().join("extract");
        fs::create_dir_all(&extract_dir).unwrap();
        let unpack = std::process::Command::new("/usr/bin/tar")
            .args(["-xzf"])
            .arg(&archive)
            .arg("-C")
            .arg(&extract_dir)
            .output()
            .expect("tar unpack");
        assert!(unpack.status.success());

        let located = locate_app_bundle_in_dir(&extract_dir).expect("locate .app");
        assert!(validate_macos_app_bundle(&located).is_ok());
        assert_eq!(
            fs::read_to_string(located.join("Contents/MacOS/json-pro")).unwrap(),
            "v1.0.2-binary"
        );
    }
}
