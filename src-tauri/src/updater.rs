//! GitHub Releases version detection & signed in-app auto-updater.
//!
//! Architecture:
//! 1. Primary path: `tauri-plugin-updater` checking
//!    `https://github.com/945967063/json-pro/releases/latest/download/latest.json`
//!    with Ed25519 signature verification and seamless in-app download + install + restart.
//! 2. Companion / Fallback path: GitHub Releases REST API
//!    `https://api.github.com/repos/945967063/json-pro/releases/latest`
//!    so version checks, release notes, and platform-matched installer downloads
//!    still work gracefully even if `latest.json` or signing keys are not yet configured.

use semver::Version;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

pub const GITHUB_REPO_URL: &str = "https://github.com/945967063/json-pro";
pub const GITHUB_RELEASES_PAGE: &str = "https://github.com/945967063/json-pro/releases";
pub const GITHUB_LATEST_API: &str =
    "https://api.github.com/repos/945967063/json-pro/releases/latest";

/// Compile-time override for updater public key (optional CI injection)
const COMPILE_TIME_PUBKEY: Option<&str> = option_env!("TAURI_UPDATER_PUBKEY");

pub struct ManagedUpdaterState {
    pub pending_update: Mutex<Option<Update>>,
    pub is_downloading: AtomicBool,
}

impl Default for ManagedUpdaterState {
    fn default() -> Self {
        Self {
            pending_update: Mutex::new(None),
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
                let is_dmg = lower.ends_with(".dmg");
                let is_tar = lower.ends_with(".app.tar.gz") || lower.ends_with(".zip");
                if !is_dmg && !is_tar {
                    return -50;
                }
                let mut s = if is_dmg { 50 } else { 20 };
                let is_arm = lower.contains("aarch64") || lower.contains("arm64");
                let is_x64 = lower.contains("x64") || lower.contains("x86_64");
                let is_universal = lower.contains("universal");
                if arch == "aarch64" {
                    if is_arm {
                        s += 40;
                    } else if is_universal {
                        s += 30;
                    } else if is_x64 {
                        s -= 20;
                    }
                } else if arch == "x86_64" {
                    if is_x64 {
                        s += 40;
                    } else if is_universal {
                        s += 30;
                    } else if is_arm {
                        s -= 40;
                    }
                }
                s
            }
            "windows" => {
                let is_exe = lower.ends_with(".exe");
                let is_msi = lower.ends_with(".msi");
                let is_zip = lower.ends_with(".zip");
                if !is_exe && !is_msi && !is_zip {
                    return -50;
                }
                let mut s = if is_exe {
                    50
                } else if is_msi {
                    40
                } else {
                    15
                };
                if lower.contains("setup") || lower.contains("nsis") {
                    s += 10;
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
                    s -= 40;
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

async fn check_github_releases_api(
    current_version: &str,
    fallback_note: Option<String>,
) -> UpdateCheckResult {
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("JSON-Pro/{current_version}"))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return UpdateCheckResult {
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
                error: Some(format!("无法创建网络客户端: {e}")),
            };
        }
    };

    let response = match client
        .get(GITHUB_LATEST_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return UpdateCheckResult {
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
                error: Some(format!("无法连接 GitHub 检查更新，请检查网络: {e}")),
            };
        }
    };

    let status_code = response.status();
    if status_code == reqwest::StatusCode::NOT_FOUND {
        return UpdateCheckResult {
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
            message: Some(
                "GitHub 仓库尚未发布正式 Release 版本，当前已是最新版本。".to_string(),
            ),
            error: None,
        };
    }

    if !status_code.is_success() {
        let hint = if status_code == reqwest::StatusCode::FORBIDDEN {
            "GitHub API 访问频率受限，请稍后再试或直接打开 GitHub Releases 页面查看".to_string()
        } else {
            format!("GitHub API 返回状态码 HTTP {}", status_code.as_u16())
        };
        return UpdateCheckResult {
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
            error: Some(hint),
        };
    }

    let release: GitHubRelease = match response.json().await {
        Ok(r) => r,
        Err(e) => {
            return UpdateCheckResult {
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
                error: Some(format!("解析 GitHub Release 元数据失败: {e}")),
            };
        }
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
        return UpdateCheckResult {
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
        };
    }

    let best_asset =
        select_platform_asset(&release.assets, std::env::consts::OS, std::env::consts::ARCH);

    UpdateCheckResult {
        status: "available".to_string(),
        current_version: current_version.to_string(),
        latest_version: Some(latest_version),
        can_auto_install: false,
        release_notes,
        published_at: release.published_at,
        release_url,
        download_url: best_asset.map(|a| a.browser_download_url.clone()),
        asset_name: best_asset.map(|a| a.name.clone()),
        asset_size: best_asset.map(|a| a.size),
        source: "github-api".to_string(),
        message: fallback_note.or_else(|| {
            Some("检测到 GitHub 新版本。此版本未附带应用内签名清单，请点击下方按钮前往下载安装。".to_string())
        }),
        error: None,
    }
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, ManagedUpdaterState>,
) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();

    // Clear any stale pending update before a fresh check
    {
        let mut guard = state.pending_update.lock().await;
        *guard = None;
    }

    // 1. Try native signed Tauri updater when a public signing key is configured
    if let Some(pubkey) = resolve_configured_pubkey(&app) {
        let updater_res = app.updater_builder().pubkey(pubkey).build();
        if let Ok(updater) = updater_res {
            match updater.check().await {
                Ok(Some(update)) => {
                    let latest_version = update.version.clone();
                    let release_notes = update.body.clone();
                    let published_at = update.date.map(|d| d.to_string());
                    let download_url = Some(update.download_url.to_string());
                    let release_url = format!("{GITHUB_RELEASES_PAGE}/tag/v{latest_version}");

                    let mut guard = state.pending_update.lock().await;
                    *guard = Some(update);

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
                Err(err) => {
                    // Gracefully fall back to GitHub Releases API so users still see new versions
                    let note = format!(
                        "已通过 GitHub Releases 检测到版本信息（应用内签名清单暂不可用: {err}）"
                    );
                    return Ok(check_github_releases_api(&current_version, Some(note)).await);
                }
            }
        }
    }

    // 2. Fallback / unsigned mode: query GitHub Releases API directly
    Ok(check_github_releases_api(&current_version, None).await)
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

    let Some(update) = update_opt else {
        state.is_downloading.store(false, Ordering::SeqCst);
        return Ok(InstallUpdateResult {
            success: false,
            error: Some("没有可安装的待更新包，请先重新检查更新".to_string()),
        });
    };

    let app_for_progress = app.clone();
    let app_for_finish = app.clone();
    let downloaded_bytes = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let total_bytes = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let last_emit = Arc::new(std::sync::Mutex::new(Instant::now() - Duration::from_secs(1)));

    let downloaded_clone = downloaded_bytes.clone();
    let total_clone = total_bytes.clone();
    let last_emit_clone = last_emit.clone();

    let downloaded_finish = downloaded_bytes.clone();
    let total_finish = total_bytes.clone();

    let result = update
        .download_and_install(
            move |chunk_len, content_length| {
                let downloaded =
                    downloaded_clone.fetch_add(chunk_len as u64, Ordering::Relaxed) + chunk_len as u64;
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
                            || total.map(|tot| downloaded >= tot).unwrap_or(false)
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
                        (tot > 0).then_some(((downloaded as f64 / tot as f64) * 100.0).min(100.0))
                    });
                    let _ = app_for_progress.emit(
                        "updater:progress",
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
                let _ = app_for_finish.emit(
                    "updater:progress",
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
            let _ = app.emit(
                "updater:progress",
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
            let _ = app.emit(
                "updater:progress",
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

#[tauri::command]
pub fn relaunch_app(app: AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn picks_best_asset_for_macos_and_windows() {
        let assets = vec![
            GitHubAsset {
                name: "latest.json".into(),
                size: 1200,
                browser_download_url: "https://example.com/latest.json".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_aarch64.dmg".into(),
                size: 12_000_000,
                browser_download_url: "https://example.com/mac-arm64.dmg".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_x64.dmg".into(),
                size: 12_500_000,
                browser_download_url: "https://example.com/mac-x64.dmg".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_x64-setup.exe".into(),
                size: 10_000_000,
                browser_download_url: "https://example.com/win-x64.exe".into(),
            },
            GitHubAsset {
                name: "JSON.Pro_1.1.0_x64-setup.exe.sig".into(),
                size: 200,
                browser_download_url: "https://example.com/win-x64.exe.sig".into(),
            },
        ];

        let mac_arm = select_platform_asset(&assets, "macos", "aarch64").unwrap();
        assert_eq!(mac_arm.name, "JSON.Pro_1.1.0_aarch64.dmg");

        let mac_x64 = select_platform_asset(&assets, "macos", "x86_64").unwrap();
        assert_eq!(mac_x64.name, "JSON.Pro_1.1.0_x64.dmg");

        let win_x64 = select_platform_asset(&assets, "windows", "x86_64").unwrap();
        assert_eq!(win_x64.name, "JSON.Pro_1.1.0_x64-setup.exe");

        let win_arm = select_platform_asset(&assets, "windows", "aarch64").unwrap();
        assert_eq!(win_arm.name, "JSON.Pro_1.1.0_x64-setup.exe");
    }
}
