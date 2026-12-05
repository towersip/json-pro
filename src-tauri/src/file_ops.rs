//! Native Rust file I/O, large-file commands, CORS-free remote HTTP fetch, and system info.

use crate::large_json::{
    inspect_json_range, read_json_rows, search_large_json_text, JsonNodeKey,
    LargeJsonInspectOptions, LargeJsonInspectResult, LargeJsonRowsResult, LargeJsonSearchOptions,
    LargeJsonSearchResult,
};
use serde::Serialize;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::time::{Duration, UNIX_EPOCH};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const MAX_CHUNK_BYTES: usize = 64 * 1024 * 1024;
const MAX_REMOTE_FETCH_BYTES: usize = 100 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadFileResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadChunkResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SimpleResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStats {
    pub size: u64,
    pub mtime: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectNodeResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<LargeJsonInspectResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadRowsResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<LargeJsonRowsResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchFileResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<LargeJsonSearchResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchUrlResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub platform: String,
    pub arch: String,
    pub app_version: String,
    pub tauri_version: String,
    pub runtime: String,
    pub engine: String,
}

fn validate_range_args(
    file_path: &str,
    start: u64,
    end: u64,
    limit: usize,
) -> Option<String> {
    if file_path.is_empty() {
        return Some("文件路径无效".to_string());
    }
    if end <= start {
        return Some("JSON 范围参数无效".to_string());
    }
    if limit == 0 || limit > 500 {
        return Some("JSON 分页大小无效".to_string());
    }
    None
}

#[tauri::command]
pub async fn read_file_text(file_path: String) -> ReadFileResult {
    if file_path.is_empty() {
        return ReadFileResult {
            success: false,
            content: None,
            size: None,
            error: Some("文件路径无效".to_string()),
        };
    }

    let task = tokio::task::spawn_blocking(move || -> Result<(String, u64), String> {
        let meta = fs::metadata(&file_path).map_err(|e| format!("无法获取文件信息: {e}"))?;
        let size = meta.len();
        let bytes = fs::read(&file_path).map_err(|e| format!("读取文件失败: {e}"))?;
        let content = match String::from_utf8(bytes) {
            Ok(s) => s,
            Err(err) => String::from_utf8_lossy(err.as_bytes()).into_owned(),
        };
        Ok((content, size))
    })
    .await;

    match task {
        Ok(Ok((content, size))) => ReadFileResult {
            success: true,
            content: Some(content),
            size: Some(size),
            error: None,
        },
        Ok(Err(err)) => ReadFileResult {
            success: false,
            content: None,
            size: None,
            error: Some(err),
        },
        Err(err) => ReadFileResult {
            success: false,
            content: None,
            size: None,
            error: Some(format!("后台读取任务异常: {err}")),
        },
    }
}

#[tauri::command]
pub async fn read_file_chunk(file_path: String, start: u64, length: usize) -> ReadChunkResult {
    if file_path.is_empty() || length == 0 || length > MAX_CHUNK_BYTES {
        return ReadChunkResult {
            success: false,
            data: None,
            error: Some("文件分块参数无效".to_string()),
        };
    }

    let task = tokio::task::spawn_blocking(move || -> Result<String, String> {
        let mut file = File::open(&file_path).map_err(|e| format!("无法打开文件: {e}"))?;
        file.seek(SeekFrom::Start(start))
            .map_err(|e| format!("文件定位失败: {e}"))?;
        let mut buf = vec![0u8; length];
        let mut filled = 0;
        while filled < length {
            let n = file
                .read(&mut buf[filled..])
                .map_err(|e| format!("读取数据块失败: {e}"))?;
            if n == 0 {
                break;
            }
            filled += n;
        }
        buf.truncate(filled);
        Ok(String::from_utf8_lossy(&buf).into_owned())
    })
    .await;

    match task {
        Ok(Ok(data)) => ReadChunkResult {
            success: true,
            data: Some(data),
            error: None,
        },
        Ok(Err(err)) => ReadChunkResult {
            success: false,
            data: None,
            error: Some(err),
        },
        Err(err) => ReadChunkResult {
            success: false,
            data: None,
            error: Some(format!("分块读取任务异常: {err}")),
        },
    }
}

#[tauri::command]
pub async fn save_file_text(file_path: String, content: String) -> SimpleResult {
    if file_path.is_empty() {
        return SimpleResult {
            success: false,
            error: Some("保存参数无效".to_string()),
        };
    }

    let task = tokio::task::spawn_blocking(move || fs::write(&file_path, content.as_bytes())).await;

    match task {
        Ok(Ok(())) => SimpleResult {
            success: true,
            error: None,
        },
        Ok(Err(err)) => SimpleResult {
            success: false,
            error: Some(format!("保存文件失败: {err}")),
        },
        Err(err) => SimpleResult {
            success: false,
            error: Some(format!("保存任务异常: {err}")),
        },
    }
}

#[tauri::command]
pub async fn copy_file_path(source_path: String, target_path: String) -> SimpleResult {
    if source_path.is_empty() || target_path.is_empty() {
        return SimpleResult {
            success: false,
            error: Some("复制文件参数无效".to_string()),
        };
    }

    let task = tokio::task::spawn_blocking(move || fs::copy(&source_path, &target_path)).await;

    match task {
        Ok(Ok(_)) => SimpleResult {
            success: true,
            error: None,
        },
        Ok(Err(err)) => SimpleResult {
            success: false,
            error: Some(format!("复制文件失败: {err}")),
        },
        Err(err) => SimpleResult {
            success: false,
            error: Some(format!("复制任务异常: {err}")),
        },
    }
}

#[tauri::command]
pub async fn get_file_stats(file_path: String) -> Option<FileStats> {
    if file_path.is_empty() {
        return None;
    }

    tokio::task::spawn_blocking(move || {
        let meta = fs::metadata(&file_path).ok()?;
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64() * 1000.0)
            .unwrap_or(0.0);
        Some(FileStats {
            size: meta.len(),
            mtime,
        })
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn inspect_json_node(
    file_path: String,
    start: u64,
    end: u64,
    offset: Option<usize>,
    limit: Option<usize>,
    is_json_l: Option<bool>,
    root_path: Option<String>,
    root_key: Option<JsonNodeKey>,
) -> InspectNodeResult {
    let limit = limit.unwrap_or(200);
    if let Some(err) = validate_range_args(&file_path, start, end, limit) {
        return InspectNodeResult {
            success: false,
            data: None,
            error: Some(err),
        };
    }

    let options = LargeJsonInspectOptions {
        start,
        end,
        offset: offset.unwrap_or(0),
        limit,
        is_json_l: is_json_l.unwrap_or(false),
        root_path: root_path.unwrap_or_else(|| "$".to_string()),
        root_key: root_key.unwrap_or_else(|| JsonNodeKey::String("root".to_string())),
    };

    let task = tokio::task::spawn_blocking(move || {
        inspect_json_range(&PathBuf::from(file_path), options)
    })
    .await;

    match task {
        Ok(Ok(data)) => InspectNodeResult {
            success: true,
            data: Some(data),
            error: None,
        },
        Ok(Err(err)) => InspectNodeResult {
            success: false,
            data: None,
            error: Some(err),
        },
        Err(err) => InspectNodeResult {
            success: false,
            data: None,
            error: Some(format!("扫描 JSON 结构任务异常: {err}")),
        },
    }
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn read_json_rows_cmd(
    file_path: String,
    start: u64,
    end: u64,
    offset: Option<usize>,
    limit: Option<usize>,
    is_json_l: Option<bool>,
    root_path: Option<String>,
    root_key: Option<JsonNodeKey>,
) -> ReadRowsResult {
    let limit = limit.unwrap_or(200);
    if let Some(err) = validate_range_args(&file_path, start, end, limit) {
        return ReadRowsResult {
            success: false,
            data: None,
            error: Some(err),
        };
    }

    let options = LargeJsonInspectOptions {
        start,
        end,
        offset: offset.unwrap_or(0),
        limit,
        is_json_l: is_json_l.unwrap_or(false),
        root_path: root_path.unwrap_or_else(|| "$".to_string()),
        root_key: root_key.unwrap_or_else(|| JsonNodeKey::String("root".to_string())),
    };

    let task = tokio::task::spawn_blocking(move || {
        read_json_rows(&PathBuf::from(file_path), options)
    })
    .await;

    match task {
        Ok(Ok(data)) => ReadRowsResult {
            success: true,
            data: Some(data),
            error: None,
        },
        Ok(Err(err)) => ReadRowsResult {
            success: false,
            data: None,
            error: Some(err),
        },
        Err(err) => ReadRowsResult {
            success: false,
            data: None,
            error: Some(format!("读取表格行任务异常: {err}")),
        },
    }
}

#[tauri::command]
pub async fn search_large_file(
    file_path: String,
    query: String,
    options: Option<LargeJsonSearchOptions>,
) -> SearchFileResult {
    if file_path.is_empty() {
        return SearchFileResult {
            success: false,
            data: None,
            error: Some("搜索参数无效".to_string()),
        };
    }

    let opts = options.unwrap_or_default();
    let task = tokio::task::spawn_blocking(move || {
        search_large_json_text(&PathBuf::from(file_path), &query, opts)
    })
    .await;

    match task {
        Ok(Ok(data)) => SearchFileResult {
            success: true,
            data: Some(data),
            error: None,
        },
        Ok(Err(err)) => SearchFileResult {
            success: false,
            data: None,
            error: Some(err),
        },
        Err(err) => SearchFileResult {
            success: false,
            data: None,
            error: Some(format!("大文件搜索任务异常: {err}")),
        },
    }
}

/// Native Rust HTTP GET fetcher — bypasses browser WebView CORS restrictions
/// so users can load any remote JSON / API endpoint directly.
#[tauri::command]
pub async fn fetch_remote_url(
    app: AppHandle,
    url: String,
    auth_header: Option<String>,
) -> FetchUrlResult {
    let trimmed = url.trim().to_string();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return FetchUrlResult {
            success: false,
            content: None,
            status: None,
            content_type: None,
            error: Some("仅支持 http:// 或 https:// 协议地址".to_string()),
        };
    }

    let user_agent = format!("JSON-Pro/{}", app.package_info().version);
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent(user_agent)
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return FetchUrlResult {
                success: false,
                content: None,
                status: None,
                content_type: None,
                error: Some(format!("初始化 HTTP 客户端失败: {e}")),
            };
        }
    };

    let mut req = client.get(&trimmed).header(
        reqwest::header::ACCEPT,
        "application/json, application/x-ndjson, text/plain, */*",
    );
    if let Some(auth) = auth_header {
        let auth_trimmed = auth.trim();
        if !auth_trimmed.is_empty() {
            req = req.header(reqwest::header::AUTHORIZATION, auth_trimmed);
        }
    }

    match req.send().await {
        Ok(resp) => {
            let status = resp.status();
            let content_type = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());

            if !status.is_success() {
                return FetchUrlResult {
                    success: false,
                    content: None,
                    status: Some(status.as_u16()),
                    content_type,
                    error: Some(format!(
                        "请求失败: HTTP {} {}",
                        status.as_u16(),
                        status.canonical_reason().unwrap_or("")
                    )),
                };
            }

            if let Some(len) = resp.content_length() {
                if len as usize > MAX_REMOTE_FETCH_BYTES {
                    return FetchUrlResult {
                        success: false,
                        content: None,
                        status: Some(status.as_u16()),
                        content_type,
                        error: Some("远程响应超过 100 MB 限制，建议先下载到本地打开".to_string()),
                    };
                }
            }

            match resp.bytes().await {
                Ok(bytes) => {
                    if bytes.len() > MAX_REMOTE_FETCH_BYTES {
                        return FetchUrlResult {
                            success: false,
                            content: None,
                            status: Some(status.as_u16()),
                            content_type,
                            error: Some("远程响应超过 100 MB 限制，建议先下载到本地打开".to_string()),
                        };
                    }
                    let text = String::from_utf8_lossy(&bytes).into_owned();
                    FetchUrlResult {
                        success: true,
                        content: Some(text),
                        status: Some(status.as_u16()),
                        content_type,
                        error: None,
                    }
                }
                Err(e) => FetchUrlResult {
                    success: false,
                    content: None,
                    status: Some(status.as_u16()),
                    content_type,
                    error: Some(format!("读取响应内容失败: {e}")),
                },
            }
        }
        Err(e) => FetchUrlResult {
            success: false,
            content: None,
            status: None,
            content_type: None,
            error: Some(format!("网络请求失败: {e}")),
        },
    }
}

#[tauri::command]
pub fn reveal_in_folder(app: AppHandle, file_path: String) -> Result<(), String> {
    if file_path.is_empty() {
        return Err("文件路径无效".to_string());
    }
    app.opener()
        .reveal_item_in_dir(PathBuf::from(file_path))
        .map_err(|e| format!("无法在文件管理器中显示: {e}"))
}

#[tauri::command]
pub fn open_external_url(app: AppHandle, target_url: String) -> Result<bool, String> {
    let trimmed = target_url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Ok(false);
    }
    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("无法打开外部链接: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub fn get_system_info(app: AppHandle) -> SystemInfo {
    let platform = match std::env::consts::OS {
        "macos" => "darwin",
        "windows" => "win32",
        other => other,
    }
    .to_string();

    let engine = match std::env::consts::OS {
        "macos" => "Native Rust Core · WKWebView",
        "windows" => "Native Rust Core · WebView2",
        _ => "Native Rust Core · WebKitGTK",
    }
    .to_string();

    SystemInfo {
        platform,
        arch: std::env::consts::ARCH.to_string(),
        app_version: app.package_info().version.to_string(),
        tauri_version: tauri::VERSION.to_string(),
        runtime: format!("Rust · Tauri v{}", tauri::VERSION),
        engine,
    }
}
