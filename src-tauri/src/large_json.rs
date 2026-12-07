//! Range-backed native Rust JSON & JSONL inspection and streaming search engine.
//!
//! Designed for 250MB ~ 1GB+ files: never loads the full document into RAM.
//! Uses a 4 MiB sliding byte window to inspect structure, paginate table rows,
//! and stream literal/regex searches with bounded memory.

use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const SCAN_CHUNK_SIZE: usize = 4 * 1024 * 1024;
const BACKWARD_CHUNK_SIZE: usize = 64 * 1024;
const MAX_DECODED_STRING_BYTES: u64 = 2 * 1024 * 1024;
const MAX_TABLE_ROW_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LargeJsonValueType {
    Object,
    Array,
    String,
    Number,
    Boolean,
    Null,
}

impl LargeJsonValueType {
    #[inline]
    fn is_container(self) -> bool {
        matches!(self, Self::Object | Self::Array)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum JsonNodeKey {
    String(String),
    Index(usize),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeJsonNode {
    pub key: JsonNodeKey,
    pub path: String,
    #[serde(rename = "type")]
    pub node_type: LargeJsonValueType,
    pub start: u64,
    pub end: u64,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub child_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<String>,
    pub is_expandable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeJsonInspectResult {
    pub root: LargeJsonNode,
    pub children: Vec<LargeJsonNode>,
    pub total_children: usize,
    pub total_children_known: bool,
    pub offset: usize,
    pub limit: usize,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeJsonRowsResult {
    pub rows: Vec<Value>,
    pub columns: Vec<String>,
    pub total_rows: usize,
    pub total_rows_known: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeJsonSearchMatch {
    pub offset: u64,
    pub length: usize,
    pub line_number: usize,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeJsonSearchResult {
    pub matches: Vec<LargeJsonSearchMatch>,
    pub scanned_bytes: u64,
    pub truncated: bool,
}

#[derive(Debug, Clone)]
pub struct LargeJsonInspectOptions {
    pub start: u64,
    pub end: u64,
    pub offset: usize,
    pub limit: usize,
    pub is_json_l: bool,
    pub root_path: String,
    pub root_key: JsonNodeKey,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LargeJsonSearchOptions {
    pub case_sensitive: Option<bool>,
    pub is_regex: Option<bool>,
    pub max_matches: Option<usize>,
    pub max_scan_bytes: Option<u64>,
}

#[inline]
fn is_whitespace(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r')
}

fn value_type_from_byte(byte: Option<u8>) -> Result<LargeJsonValueType, String> {
    match byte {
        Some(b'{') => Ok(LargeJsonValueType::Object),
        Some(b'[') => Ok(LargeJsonValueType::Array),
        Some(b'"') => Ok(LargeJsonValueType::String),
        Some(b't') | Some(b'f') => Ok(LargeJsonValueType::Boolean),
        Some(b'n') => Ok(LargeJsonValueType::Null),
        Some(b'-') | Some(b'0'..=b'9') => Ok(LargeJsonValueType::Number),
        _ => Err("JSON 结构无效：无法识别值类型".to_string()),
    }
}

fn is_valid_js_identifier(key: &str) -> bool {
    let mut chars = key.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphabetic() || first == '_' || first == '$') {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
}

fn path_for_key(parent_path: &str, key: &JsonNodeKey) -> String {
    match key {
        JsonNodeKey::Index(idx) => format!("{parent_path}[{idx}]"),
        JsonNodeKey::String(s) => {
            if is_valid_js_identifier(s) {
                if parent_path == "$" {
                    format!("$.{s}")
                } else {
                    format!("{parent_path}.{s}")
                }
            } else {
                let escaped = serde_json::to_string(s).unwrap_or_else(|_| format!("\"{s}\""));
                format!("{parent_path}[{escaped}]")
            }
        }
    }
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    let mut iter = value.chars();
    let prefix: String = iter.by_ref().take(max_chars).collect();
    if iter.next().is_some() {
        format!("{prefix}…")
    } else {
        prefix
    }
}

fn format_number_commas(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    for (idx, ch) in s.chars().rev().enumerate() {
        if idx > 0 && idx % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out.chars().rev().collect()
}

struct CachedFileReader {
    file: File,
    file_size: u64,
    cache_start: u64,
    cache_end: u64,
    cache: Vec<u8>,
}

impl CachedFileReader {
    fn open(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|e| format!("无法打开文件: {e}"))?;
        let metadata = file
            .metadata()
            .map_err(|e| format!("无法获取文件元信息: {e}"))?;
        Ok(Self {
            file,
            file_size: metadata.len(),
            cache_start: 0,
            cache_end: 0,
            cache: Vec::new(),
        })
    }

    fn size(&self) -> u64 {
        self.file_size
    }

    #[inline]
    fn has(&self, pos: u64) -> bool {
        pos >= self.cache_start && pos < self.cache_end
    }

    #[inline]
    fn byte_cached(&self, pos: u64) -> Option<u8> {
        if pos < self.cache_start || pos >= self.cache_end {
            return None;
        }
        Some(self.cache[(pos - self.cache_start) as usize])
    }

    fn ensure(&mut self, position: u64) -> Result<(), String> {
        if position >= self.file_size || self.has(position) {
            return Ok(());
        }
        let to_read = (self.file_size - position).min(SCAN_CHUNK_SIZE as u64) as usize;
        self.load_window(position, to_read)
    }

    fn ensure_backward(&mut self, position: u64) -> Result<(), String> {
        if position >= self.file_size || self.has(position) {
            return Ok(());
        }
        let window_start = position.saturating_sub(BACKWARD_CHUNK_SIZE as u64);
        let to_read = (self.file_size - window_start).min(SCAN_CHUNK_SIZE as u64) as usize;
        self.load_window(window_start, to_read)
    }

    fn load_window(&mut self, start: u64, to_read: usize) -> Result<(), String> {
        self.file
            .seek(SeekFrom::Start(start))
            .map_err(|e| format!("文件定位失败 (offset {start}): {e}"))?;
        self.cache.resize(to_read, 0);
        let mut filled = 0;
        while filled < to_read {
            let n = self
                .file
                .read(&mut self.cache[filled..])
                .map_err(|e| format!("读取文件字节 {start} 失败: {e}"))?;
            if n == 0 {
                break;
            }
            filled += n;
        }
        self.cache.truncate(filled);
        if filled == 0 {
            return Err(format!("无法读取文件字节 {start}"));
        }
        self.cache_start = start;
        self.cache_end = start + filled as u64;
        Ok(())
    }

    fn read_bytes(&mut self, start: u64, len: usize) -> Result<Vec<u8>, String> {
        if len == 0 || start >= self.file_size {
            return Ok(Vec::new());
        }
        let safe_len = (self.file_size - start).min(len as u64) as usize;
        let end = start + safe_len as u64;
        if start >= self.cache_start && end <= self.cache_end {
            let s = (start - self.cache_start) as usize;
            let e = s + safe_len;
            return Ok(self.cache[s..e].to_vec());
        }

        self.file
            .seek(SeekFrom::Start(start))
            .map_err(|e| format!("文件定位失败: {e}"))?;
        let mut buf = vec![0u8; safe_len];
        let mut filled = 0;
        while filled < safe_len {
            let n = self
                .file
                .read(&mut buf[filled..])
                .map_err(|e| format!("读取数据块失败: {e}"))?;
            if n == 0 {
                break;
            }
            filled += n;
        }
        buf.truncate(filled);
        Ok(buf)
    }

    fn read_text(&mut self, start: u64, end: u64) -> Result<String, String> {
        if end <= start {
            return Ok(String::new());
        }
        let len = (end - start) as usize;
        let bytes = self.read_bytes(start, len)?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    fn byte_at(&mut self, pos: u64) -> Result<Option<u8>, String> {
        if pos >= self.file_size {
            return Ok(None);
        }
        if !self.has(pos) {
            self.ensure(pos)?;
        }
        Ok(self.byte_cached(pos))
    }

    fn skip_bom(&mut self, start: u64, end: u64) -> Result<u64, String> {
        if start == 0 && end >= 3 {
            let b0 = self.byte_at(0)?;
            let b1 = self.byte_at(1)?;
            let b2 = self.byte_at(2)?;
            if b0 == Some(0xEF) && b1 == Some(0xBB) && b2 == Some(0xBF) {
                return Ok(3);
            }
        }
        Ok(start)
    }

    fn skip_whitespace(&mut self, position: u64, end: u64) -> Result<u64, String> {
        let mut cursor = position;
        while cursor < end {
            if !self.has(cursor) {
                self.ensure(cursor)?;
            }
            let slice_start = (cursor - self.cache_start) as usize;
            let slice_end = (end.min(self.cache_end) - self.cache_start) as usize;
            let slice = &self.cache[slice_start..slice_end];
            if let Some(rel) = slice.iter().position(|&b| !is_whitespace(b)) {
                return Ok(cursor + rel as u64);
            }
            cursor += (slice_end - slice_start) as u64;
        }
        Ok(cursor)
    }

    fn trim_whitespace_end(&mut self, start: u64, end: u64) -> Result<u64, String> {
        let mut cursor = end;
        while cursor > start {
            let check_pos = cursor - 1;
            if !self.has(check_pos) {
                self.ensure_backward(check_pos)?;
            }
            let Some(b) = self.byte_cached(check_pos) else {
                break;
            };
            if !is_whitespace(b) {
                break;
            }
            cursor -= 1;
        }
        Ok(cursor)
    }

    fn scan_string_end(&mut self, start: u64, end: u64) -> Result<u64, String> {
        if self.byte_at(start)? != Some(b'"') {
            return Err("JSON 结构无效：字符串必须以引号开始".to_string());
        }
        let mut cursor = start + 1;
        while cursor < end {
            if !self.has(cursor) {
                self.ensure(cursor)?;
            }
            let slice_start = (cursor - self.cache_start) as usize;
            let slice_end = (end.min(self.cache_end) - self.cache_start) as usize;
            let slice = &self.cache[slice_start..slice_end];

            let mut i = 0;
            while i < slice.len() {
                match slice[i] {
                    b'\\' => {
                        if i + 1 < slice.len() {
                            i += 2;
                        } else {
                            // Escape sequence crosses chunk boundary
                            cursor += (i as u64) + 2;
                            i = slice.len() + 1; // signal already advanced
                            break;
                        }
                    }
                    b'"' => {
                        return Ok(cursor + i as u64 + 1);
                    }
                    _ => {
                        i += 1;
                    }
                }
            }
            if i == slice.len() {
                cursor += slice.len() as u64;
            }
        }
        Err("JSON 结构无效：字符串未闭合".to_string())
    }

    fn scan_value_end(&mut self, start: u64, end: u64) -> Result<u64, String> {
        let value_start = self.skip_whitespace(start, end)?;
        let first_byte = self.byte_at(value_start)?;
        let value_type = value_type_from_byte(first_byte)?;

        if value_type == LargeJsonValueType::String {
            return self.scan_string_end(value_start, end);
        }

        if !value_type.is_container() {
            let mut cursor = value_start;
            while cursor < end {
                if !self.has(cursor) {
                    self.ensure(cursor)?;
                }
                let Some(b) = self.byte_cached(cursor) else {
                    break;
                };
                if is_whitespace(b) || b == b',' || b == b']' || b == b'}' {
                    break;
                }
                cursor += 1;
            }
            return Ok(cursor);
        }

        let mut stack: Vec<u8> = Vec::with_capacity(32);
        stack.push(if first_byte == Some(b'{') { b'}' } else { b']' });
        let mut cursor = value_start + 1;

        while cursor < end {
            if !self.has(cursor) {
                self.ensure(cursor)?;
            }
            let slice_start = (cursor - self.cache_start) as usize;
            let slice_end = (end.min(self.cache_end) - self.cache_start) as usize;
            let slice_len = slice_end - slice_start;

            let mut string_at: Option<u64> = None;
            let mut closed_at: Option<u64> = None;
            {
                let slice = &self.cache[slice_start..slice_end];
                for (i, &b) in slice.iter().enumerate() {
                    if b == b'"' {
                        string_at = Some(cursor + i as u64);
                        break;
                    } else if b == b'{' {
                        stack.push(b'}');
                    } else if b == b'[' {
                        stack.push(b']');
                    } else if b == b'}' || b == b']' {
                        if stack.last().copied() != Some(b) {
                            return Err("JSON 结构无效：对象和数组未正确嵌套".to_string());
                        }
                        stack.pop();
                        if stack.is_empty() {
                            closed_at = Some(cursor + i as u64 + 1);
                            break;
                        }
                    }
                }
            }

            if let Some(pos) = closed_at {
                return Ok(pos);
            }
            if let Some(str_pos) = string_at {
                cursor = self.scan_string_end(str_pos, end)?;
            } else {
                cursor += slice_len as u64;
            }
        }
        Err("JSON 结构无效：容器未闭合".to_string())
    }

    fn make_node(
        &mut self,
        key: JsonNodeKey,
        path: String,
        start: u64,
        end: u64,
        child_count: Option<usize>,
    ) -> Result<LargeJsonNode, String> {
        let value_start = self.skip_whitespace(start, end)?;
        let value_end = self.trim_whitespace_end(value_start, end)?;
        let node_type = value_type_from_byte(self.byte_at(value_start)?)?;
        let size = value_end.saturating_sub(value_start);

        let mut node = LargeJsonNode {
            key,
            path,
            node_type,
            start: value_start,
            end: value_end,
            size,
            child_count,
            value: None,
            preview: None,
            is_expandable: node_type.is_container(),
        };

        if node_type == LargeJsonValueType::String {
            if size <= MAX_DECODED_STRING_BYTES {
                let raw = self.read_text(value_start, value_end)?;
                let parsed: String = serde_json::from_str(&raw)
                    .map_err(|_| "JSON 结构无效：字符串内容无法解析".to_string())?;
                if parsed.chars().count() <= 4096 {
                    node.value = Some(Value::String(parsed.clone()));
                }
                let truncated = truncate_chars(&parsed, 180);
                node.preview = Some(
                    serde_json::to_string(&truncated)
                        .unwrap_or_else(|_| format!("\"{truncated}\"")),
                );
            }
            if node.preview.is_none() {
                node.preview = Some(format!("\"… ({} B 字符串)\"", format_number_commas(size)));
            }
        } else if matches!(
            node_type,
            LargeJsonValueType::Number | LargeJsonValueType::Boolean | LargeJsonValueType::Null
        ) {
            let raw = self.read_text(value_start, value_end)?;
            let parsed: Value = serde_json::from_str(&raw)
                .map_err(|_| "JSON 结构无效：基础值无法解析".to_string())?;
            let preview_str = match &parsed {
                Value::Null => "null".to_string(),
                Value::Bool(b) => b.to_string(),
                Value::Number(n) => n.to_string(),
                other => other.to_string(),
            };
            node.value = Some(parsed);
            node.preview = Some(preview_str);
        }

        Ok(node)
    }

    fn list_children(
        &mut self,
        container_type: LargeJsonValueType,
        start: u64,
        end: u64,
        offset: usize,
        limit: usize,
        parent_path: &str,
    ) -> Result<(Vec<LargeJsonNode>, usize, bool, bool), String> {
        let open_expected = if container_type == LargeJsonValueType::Object {
            b'{'
        } else {
            b'['
        };
        let close_expected = if container_type == LargeJsonValueType::Object {
            b'}'
        } else {
            b']'
        };

        if self.byte_at(start)? != Some(open_expected) {
            return Err("JSON 结构无效：容器起始位置错误".to_string());
        }

        let mut children: Vec<LargeJsonNode> = Vec::new();
        let mut cursor = start + 1;
        let mut index: usize = 0;
        let mut total_children_known = false;
        let mut has_more = false;

        while cursor < end {
            cursor = self.skip_whitespace(cursor, end)?;
            let current = self.byte_at(cursor)?;
            if current == Some(close_expected) {
                total_children_known = true;
                break;
            }
            if current.is_none() {
                return Err("JSON 结构无效：容器未闭合".to_string());
            }

            let key = if container_type == LargeJsonValueType::Object {
                if current != Some(b'"') {
                    return Err("JSON 结构无效：对象键必须是字符串".to_string());
                }
                let key_start = cursor;
                let key_end = self.scan_string_end(cursor, end)?;
                let raw_key = self.read_text(key_start, key_end)?;
                let parsed_key: String = serde_json::from_str(&raw_key)
                    .map_err(|_| "JSON 结构无效：对象键无法解析".to_string())?;
                cursor = self.skip_whitespace(key_end, end)?;
                if self.byte_at(cursor)? != Some(b':') {
                    return Err("JSON 结构无效：对象键后缺少冒号".to_string());
                }
                cursor += 1;
                JsonNodeKey::String(parsed_key)
            } else {
                JsonNodeKey::Index(index)
            };

            let value_start = self.skip_whitespace(cursor, end)?;
            let value_end = self.scan_value_end(value_start, end)?;

            if index >= offset && index < offset.saturating_add(limit) {
                let child_path = path_for_key(parent_path, &key);
                children.push(self.make_node(key, child_path, value_start, value_end, None)?);
            }
            index += 1;

            cursor = self.skip_whitespace(value_end, end)?;
            let delimiter = self.byte_at(cursor)?;
            if delimiter == Some(b',') {
                cursor += 1;
                if index >= offset.saturating_add(limit) {
                    let next = self.skip_whitespace(cursor, end)?;
                    let next_byte = self.byte_at(next)?;
                    if next_byte == Some(close_expected) {
                        return Err("JSON 结构无效：容器末尾不允许逗号".to_string());
                    }
                    if next_byte.is_none() || next >= end {
                        return Err("JSON 结构无效：容器未闭合".to_string());
                    }
                    has_more = true;
                    return Ok((children, index, false, has_more));
                }
                continue;
            }
            if delimiter == Some(close_expected) {
                total_children_known = true;
                break;
            }
            return Err("JSON 结构无效：元素之间缺少逗号".to_string());
        }

        if self.byte_at(cursor)? != Some(close_expected) {
            return Err("JSON 结构无效：容器未闭合".to_string());
        }
        Ok((children, index, total_children_known, has_more))
    }

    fn find_line_end(&mut self, from: u64, end: u64) -> Result<u64, String> {
        let mut cursor = from;
        while cursor < end {
            if !self.has(cursor) {
                self.ensure(cursor)?;
            }
            let slice_start = (cursor - self.cache_start) as usize;
            let slice_end = (end.min(self.cache_end) - self.cache_start) as usize;
            let slice = &self.cache[slice_start..slice_end];
            if let Some(rel) = slice.iter().position(|&b| b == b'\n') {
                return Ok(cursor + rel as u64);
            }
            cursor += (slice_end - slice_start) as u64;
        }
        Ok(end)
    }
}

fn inspect_json_lines_root(
    scanner: &mut CachedFileReader,
    start: u64,
    end: u64,
    offset: usize,
    limit: usize,
) -> Result<LargeJsonInspectResult, String> {
    let mut children: Vec<LargeJsonNode> = Vec::new();
    let mut cursor = scanner.skip_bom(start, end)?;
    let mut index: usize = 0;
    let mut total_children_known = false;
    let mut has_more = false;

    while cursor < end {
        let line_end = scanner.find_line_end(cursor, end)?;
        let content_end = scanner.trim_whitespace_end(cursor, line_end)?;
        let content_start = scanner.skip_whitespace(cursor, content_end)?;

        if content_start < content_end {
            let is_valid_line = match scanner.scan_value_end(content_start, content_end) {
                Ok(val_end) => scanner
                    .skip_whitespace(val_end, content_end)
                    .map(|p| p == content_end)
                    .unwrap_or(false),
                Err(_) => false,
            };

            if index >= offset && index < offset.saturating_add(limit) {
                let key = JsonNodeKey::Index(index);
                let path = format!("$[{index}]");
                let node_opt = if is_valid_line {
                    scanner
                        .make_node(key.clone(), path.clone(), content_start, content_end, None)
                        .ok()
                } else {
                    None
                };

                if let Some(node) = node_opt {
                    children.push(node);
                } else {
                    let snippet_end = content_end.min(content_start + 240);
                    let raw_snippet = scanner.read_text(content_start, snippet_end)?;
                    children.push(LargeJsonNode {
                        key,
                        path,
                        node_type: LargeJsonValueType::String,
                        start: content_start,
                        end: content_end,
                        size: content_end.saturating_sub(content_start),
                        child_count: None,
                        value: Some(Value::String(raw_snippet.clone())),
                        preview: Some(format!(
                            "\"[解析失败行] {}\"",
                            truncate_chars(&raw_snippet, 140)
                        )),
                        is_expandable: false,
                    });
                }
            }

            index += 1;
            if index >= offset.saturating_add(limit) {
                let mut probe = if line_end < end { line_end + 1 } else { end };
                while probe < end {
                    let next_line_end = scanner.find_line_end(probe, end)?;
                    let next_end = scanner.trim_whitespace_end(probe, next_line_end)?;
                    let next_start = scanner.skip_whitespace(probe, next_end)?;
                    if next_start < next_end {
                        has_more = true;
                        break;
                    }
                    probe = if next_line_end < end {
                        next_line_end + 1
                    } else {
                        end
                    };
                }
                if has_more {
                    break;
                }
                total_children_known = true;
                break;
            }
        }

        cursor = if line_end < end { line_end + 1 } else { end };
    }

    if !has_more {
        total_children_known = true;
    }

    let root = LargeJsonNode {
        key: JsonNodeKey::String("root".to_string()),
        path: "$".to_string(),
        node_type: LargeJsonValueType::Array,
        start,
        end,
        size: end.saturating_sub(start),
        child_count: if total_children_known {
            Some(index)
        } else {
            None
        },
        value: None,
        preview: None,
        is_expandable: index > 0 || has_more,
    };

    Ok(LargeJsonInspectResult {
        root,
        children,
        total_children: index,
        total_children_known,
        offset,
        limit,
        has_more,
    })
}

pub fn inspect_json_range(
    path: &Path,
    options: LargeJsonInspectOptions,
) -> Result<LargeJsonInspectResult, String> {
    let mut scanner = CachedFileReader::open(path)?;
    if options.end <= options.start || options.end > scanner.size() {
        return Err("JSON 范围超出文件边界".to_string());
    }

    let offset = options.offset;
    let limit = options.limit.clamp(1, 500);

    if options.is_json_l {
        return inspect_json_lines_root(&mut scanner, options.start, options.end, offset, limit);
    }

    let effective_start = scanner.skip_bom(options.start, options.end)?;
    let value_start = scanner.skip_whitespace(effective_start, options.end)?;
    let node_type = value_type_from_byte(scanner.byte_at(value_start)?)?;
    let root_path = if options.root_path.is_empty() {
        "$".to_string()
    } else {
        options.root_path
    };

    let mut value_end = options.end;
    let mut children = Vec::new();
    let mut total_children = 0usize;
    let mut total_children_known = true;
    let mut has_more = false;

    if node_type.is_container() {
        let (list, total, known, more) = scanner.list_children(
            node_type,
            value_start,
            options.end,
            offset,
            limit,
            &root_path,
        )?;
        children = list;
        total_children = total;
        total_children_known = known;
        has_more = more;
    } else {
        value_end = scanner.scan_value_end(value_start, options.end)?;
        let trailing = scanner.skip_whitespace(value_end, options.end)?;
        if trailing != options.end {
            return Err("JSON 结构无效：根值后存在多余内容".to_string());
        }
    }

    let mut root = scanner.make_node(
        options.root_key,
        root_path,
        value_start,
        value_end,
        if node_type.is_container() && total_children_known {
            Some(total_children)
        } else {
            None
        },
    )?;
    root.is_expandable = node_type.is_container() && (total_children > 0 || has_more);

    Ok(LargeJsonInspectResult {
        root,
        children,
        total_children,
        total_children_known,
        offset,
        limit,
        has_more,
    })
}

pub fn read_json_rows(
    path: &Path,
    options: LargeJsonInspectOptions,
) -> Result<LargeJsonRowsResult, String> {
    let inspected = inspect_json_range(path, options)?;
    let mut reader = CachedFileReader::open(path)?;
    let mut rows: Vec<Value> = Vec::with_capacity(inspected.children.len());
    let mut columns: Vec<String> = Vec::new();
    let mut seen_columns: HashSet<String> = HashSet::new();

    let mut add_col = |col: &str| {
        if seen_columns.insert(col.to_string()) {
            columns.push(col.to_string());
        }
    };

    for child in &inspected.children {
        if child.size > MAX_TABLE_ROW_BYTES {
            rows.push(json!({
                "__large_value": true,
                "__bytes": child.size,
                "__path": child.path,
            }));
            add_col("__large_value");
            add_col("__bytes");
            add_col("__path");
            continue;
        }
        let raw = reader.read_text(child.start, child.end)?;
        match serde_json::from_str::<Value>(&raw) {
            Ok(val) => {
                if let Value::Object(map) = &val {
                    for key in map.keys() {
                        add_col(key);
                    }
                }
                rows.push(val);
            }
            Err(_) => {
                rows.push(json!({
                    "__raw_value": truncate_chars(&raw, 4096),
                    "__parse_error": true,
                }));
                add_col("__raw_value");
                add_col("__parse_error");
            }
        }
    }

    if columns.is_empty() {
        columns.push("value".to_string());
    }

    Ok(LargeJsonRowsResult {
        rows,
        columns,
        total_rows: inspected.total_children,
        total_rows_known: inspected.total_children_known,
    })
}

/// Streaming chunked literal/regex search over a range-backed large file.
/// Memory usage stays bounded to ~4 MiB per chunk even on multi-GB files.
pub fn search_large_json_text(
    path: &Path,
    query: &str,
    options: LargeJsonSearchOptions,
) -> Result<LargeJsonSearchResult, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(LargeJsonSearchResult {
            matches: Vec::new(),
            scanned_bytes: 0,
            truncated: false,
        });
    }

    let mut file = File::open(path).map_err(|e| format!("无法打开文件: {e}"))?;
    let file_size = file
        .metadata()
        .map_err(|e| format!("无法获取文件大小: {e}"))?
        .len();

    let max_matches = options.max_matches.unwrap_or(200).clamp(1, 500);
    let max_scan_bytes = options.max_scan_bytes.unwrap_or(file_size).min(file_size);
    let case_sensitive = options.case_sensitive.unwrap_or(false);
    let is_regex = options.is_regex.unwrap_or(false);

    let pattern = if is_regex {
        trimmed.to_string()
    } else {
        regex::escape(trimmed)
    };
    let regex = RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .build()
        .map_err(|_| "正则表达式语法无效".to_string())?;

    let mut matches: Vec<LargeJsonSearchMatch> = Vec::new();
    let overlap = (trimmed.len().saturating_mul(4)).clamp(128, 1024);

    let mut position: u64 = 0;
    let mut line_count_before_chunk: usize = 1;
    let mut truncated = false;
    let mut seen_offsets: HashSet<u64> = HashSet::new();
    let mut buf = vec![0u8; SCAN_CHUNK_SIZE];

    while position < max_scan_bytes && matches.len() < max_matches {
        let to_read = (max_scan_bytes - position).min(SCAN_CHUNK_SIZE as u64) as usize;
        file.seek(SeekFrom::Start(position))
            .map_err(|e| format!("文件定位失败: {e}"))?;

        let mut bytes_read = 0;
        while bytes_read < to_read {
            let n = file
                .read(&mut buf[bytes_read..to_read])
                .map_err(|e| format!("读取搜索分块失败: {e}"))?;
            if n == 0 {
                break;
            }
            bytes_read += n;
        }
        if bytes_read == 0 {
            break;
        }

        let raw_chunk = &buf[..bytes_read];
        let text_cow = String::from_utf8_lossy(raw_chunk);
        let text = text_cow.as_ref();

        let mut last_checked_byte = 0usize;
        let mut current_line = line_count_before_chunk;

        for m in regex.find_iter(text) {
            if m.start() == m.end() {
                continue;
            }

            let match_start = m.start();
            let match_end = m.end();

            // Incrementally count newlines up to match_start
            current_line += text.as_bytes()[last_checked_byte..match_start]
                .iter()
                .filter(|&&b| b == b'\n')
                .count();
            last_checked_byte = match_start;

            let byte_offset = position + match_start as u64;
            if seen_offsets.insert(byte_offset) {
                let snippet = build_utf8_snippet(text, match_start, match_end);
                matches.push(LargeJsonSearchMatch {
                    offset: byte_offset,
                    length: match_end - match_start,
                    line_number: current_line,
                    snippet,
                });

                if matches.len() >= max_matches {
                    truncated = true;
                    position += match_end as u64;
                    break;
                }
            }
        }

        if truncated {
            break;
        }

        if position + bytes_read as u64 >= max_scan_bytes {
            position = max_scan_bytes;
            break;
        }

        let mut advance = bytes_read.saturating_sub(overlap).max(1).min(bytes_read);
        // Align advance backwards onto a UTF-8 character boundary so multi-byte characters are not split
        while advance > 1 && advance < bytes_read && (raw_chunk[advance] & 0xC0) == 0x80 {
            advance -= 1;
        }

        line_count_before_chunk += raw_chunk[..advance].iter().filter(|&&b| b == b'\n').count();
        position += advance as u64;
    }

    Ok(LargeJsonSearchResult {
        matches,
        scanned_bytes: position,
        truncated: truncated || position < file_size,
    })
}

fn build_utf8_snippet(text: &str, match_start: usize, match_end: usize) -> String {
    let mut start_idx = match_start;
    let mut back_chars = 0;
    for (idx, _) in text[..match_start].char_indices().rev() {
        start_idx = idx;
        back_chars += 1;
        if back_chars >= 48 {
            break;
        }
    }

    let mut end_idx = match_end;
    let mut fwd_chars = 0;
    for (rel_idx, ch) in text[match_end..].char_indices() {
        end_idx = match_end + rel_idx + ch.len_utf8();
        fwd_chars += 1;
        if fwd_chars >= 72 {
            break;
        }
    }

    let raw_slice = &text[start_idx..end_idx];
    let collapsed = raw_slice
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");

    format!(
        "{}{}{}",
        if start_idx > 0 { "…" } else { "" },
        collapsed,
        if end_idx < text.len() { "…" } else { "" }
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;

    fn write_temp(content: &str) -> NamedTempFile {
        let mut f = NamedTempFile::new().expect("create temp file");
        f.write_all(content.as_bytes()).expect("write temp file");
        f.flush().expect("flush temp file");
        f
    }

    #[test]
    fn inspects_nested_object_and_pagination() {
        let sample = r#"{
            "name": "JSON Pro",
            "version": 2,
            "active": true,
            "empty": null,
            "items": [{"id": 1, "label": "中文测试"}, {"id": 2, "label": "escaped \"quote\""}]
        }"#;
        let f = write_temp(sample);
        let len = sample.len() as u64;

        let page1 = inspect_json_range(
            f.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: len,
                offset: 0,
                limit: 3,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("page1");

        assert_eq!(page1.root.node_type, LargeJsonValueType::Object);
        assert_eq!(page1.children.len(), 3);
        assert!(page1.has_more);
        assert!(!page1.total_children_known);
        assert_eq!(page1.children[0].path, "$.name");
        assert_eq!(page1.children[0].value, Some(json!("JSON Pro")));

        let page2 = inspect_json_range(
            f.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: len,
                offset: 3,
                limit: 10,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("page2");

        assert_eq!(page2.children.len(), 2);
        assert!(!page2.has_more);
        assert!(page2.total_children_known);
        assert_eq!(page2.total_children, 5);
        assert_eq!(page2.children[0].node_type, LargeJsonValueType::Null);
        assert_eq!(page2.children[0].value, Some(Value::Null));

        let items_node = &page2.children[1];
        assert_eq!(items_node.node_type, LargeJsonValueType::Array);
        assert_eq!(items_node.path, "$.items");

        let rows = read_json_rows(
            f.path(),
            LargeJsonInspectOptions {
                start: items_node.start,
                end: items_node.end,
                offset: 0,
                limit: 10,
                is_json_l: false,
                root_path: items_node.path.clone(),
                root_key: items_node.key.clone(),
            },
        )
        .expect("read rows");

        assert_eq!(rows.rows.len(), 2);
        assert_eq!(rows.columns, vec!["id", "label"]);
        assert_eq!(rows.rows[0]["label"], json!("中文测试"));
    }

    #[test]
    fn inspects_jsonl_with_malformed_lines() {
        let sample = "\u{feff}{\"id\": 1, \"msg\": \"ok\"}\nnot-json-line\n{\"id\": 3}\n";
        let f = write_temp(sample);
        let len = sample.len() as u64;

        let res = inspect_json_range(
            f.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: len,
                offset: 0,
                limit: 10,
                is_json_l: true,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("jsonl inspect");

        assert_eq!(res.root.node_type, LargeJsonValueType::Array);
        assert_eq!(res.total_children, 3);
        assert!(res.total_children_known);
        assert_eq!(res.children[0].node_type, LargeJsonValueType::Object);
        assert!(res.children[1]
            .preview
            .as_deref()
            .unwrap_or("")
            .contains("解析失败行"));
        assert_eq!(res.children[2].node_type, LargeJsonValueType::Object);
    }

    #[test]
    fn searches_literal_and_regex_with_utf8_and_line_numbers() {
        let sample = "line1: {\"user\": \"Alice\", \"note\": \"你好世界\"}\nline2: {\"user\": \"bob\", \"note\": \"JSON_PRO_42\"}\nline3: {\"user\": \"ALICE\"}\n";
        let f = write_temp(sample);

        let literal = search_large_json_text(
            f.path(),
            "alice",
            LargeJsonSearchOptions {
                case_sensitive: Some(false),
                is_regex: Some(false),
                max_matches: Some(10),
                max_scan_bytes: None,
            },
        )
        .expect("literal search");

        assert_eq!(literal.matches.len(), 2);
        assert_eq!(literal.matches[0].line_number, 1);
        assert_eq!(literal.matches[1].line_number, 3);
        assert!(!literal.truncated);

        let regex_res = search_large_json_text(
            f.path(),
            r"JSON_PRO_\d+",
            LargeJsonSearchOptions {
                case_sensitive: Some(true),
                is_regex: Some(true),
                max_matches: Some(10),
                max_scan_bytes: None,
            },
        )
        .expect("regex search");

        assert_eq!(regex_res.matches.len(), 1);
        assert_eq!(regex_res.matches[0].line_number, 2);
        assert!(regex_res.matches[0].snippet.contains("JSON_PRO_42"));

        let utf8_res = search_large_json_text(
            f.path(),
            "你好",
            LargeJsonSearchOptions::default(),
        )
        .expect("utf8 search");
        assert_eq!(utf8_res.matches.len(), 1);
        assert_eq!(utf8_res.matches[0].line_number, 1);
        assert!(utf8_res.matches[0].snippet.contains("你好世界"));
    }

    #[test]
    fn handles_multi_chunk_file_crossing_4mb_boundary() {
        // Generate a ~4.6 MiB JSON array to exercise sliding 4 MiB chunk windows in both
        // inspection and streaming search (including escaped quotes and UTF-8 across boundaries).
        let mut content = String::with_capacity(5 * 1024 * 1024);
        content.push('[');
        let padding = "x".repeat(400);
        for i in 0..10_500usize {
            if i > 0 {
                content.push(',');
            }
            content.push_str(&format!(
                "{{\"idx\":{i},\"pad\":\"{padding}\",\"tag\":\"边界标记_{i}\",\"esc\":\"a\\\\\\\"b\"}}\n"
            ));
        }
        content.push(']');

        assert!(content.len() > SCAN_CHUNK_SIZE);
        let f = write_temp(&content);
        let file_len = content.len() as u64;

        let tail_page = inspect_json_range(
            f.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: file_len,
                offset: 10_495,
                limit: 10,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("tail page");

        assert_eq!(tail_page.children.len(), 5);
        assert_eq!(tail_page.total_children, 10_500);
        assert!(tail_page.total_children_known);
        assert!(!tail_page.has_more);
        assert_eq!(tail_page.children[4].path, "$[10499]");

        let search = search_large_json_text(
            f.path(),
            "边界标记_10499",
            LargeJsonSearchOptions {
                case_sensitive: Some(true),
                is_regex: Some(false),
                max_matches: Some(10),
                max_scan_bytes: None,
            },
        )
        .expect("multi-chunk search");

        assert_eq!(search.matches.len(), 1);
        assert_eq!(search.matches[0].line_number, 10_500);
        assert!(!search.truncated);
    }

    #[test]
    fn rejects_trailing_comma_and_handles_empty_containers() {
        let bad = write_temp(r#"{"a": 1,}"#);
        let err = inspect_json_range(
            bad.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: 9,
                offset: 0,
                limit: 1,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect_err("trailing comma must error");
        assert!(err.contains("逗号"));

        let empty = write_temp("{}");
        let ok = inspect_json_range(
            empty.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: 2,
                offset: 0,
                limit: 10,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("empty object");
        assert_eq!(ok.children.len(), 0);
        assert_eq!(ok.total_children, 0);
        assert!(!ok.root.is_expandable);
    }

    #[test]
    fn handles_empty_strings_escaped_keys_and_truncated_comma_eof() {
        let sample = r#"{"Color":"","a.b":"dot","quote\"key":"val","nested":{"emptyArr":[],"emptyStr":""}}"#;
        let f = write_temp(sample);
        let len = sample.len() as u64;

        let res = inspect_json_range(
            f.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: len,
                offset: 0,
                limit: 20,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("inspect empty strings and special keys");

        assert_eq!(res.children.len(), 4);
        assert_eq!(res.children[0].path, "$.Color");
        assert_eq!(res.children[0].node_type, LargeJsonValueType::String);
        assert_eq!(res.children[0].value, Some(json!("")));
        assert_eq!(res.children[0].preview.as_deref(), Some("\"\""));

        assert_eq!(res.children[1].path, "$[\"a.b\"]");
        assert_eq!(res.children[2].path, "$[\"quote\\\"key\"]");

        // Truncated right after comma when limit is reached must return error (not has_more=true)
        let truncated = write_temp(r#"{"a":1,"#);
        let trunc_err = inspect_json_range(
            truncated.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: 7,
                offset: 0,
                limit: 1,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect_err("truncated after comma must error");
        assert!(trunc_err.contains("未闭合"));
    }

    #[test]
    fn search_respects_max_matches_truncation_and_rejects_invalid_regex() {
        let sample = "hit 1\nhit 2\nhit 3\nhit 4\nhit 5\n";
        let f = write_temp(sample);

        let limited = search_large_json_text(
            f.path(),
            "hit",
            LargeJsonSearchOptions {
                case_sensitive: Some(true),
                is_regex: Some(false),
                max_matches: Some(2),
                max_scan_bytes: None,
            },
        )
        .expect("limited search");
        assert_eq!(limited.matches.len(), 2);
        assert!(limited.truncated);
        assert!(limited.scanned_bytes < sample.len() as u64);

        let bad_regex = search_large_json_text(
            f.path(),
            "[unclosed",
            LargeJsonSearchOptions {
                case_sensitive: Some(false),
                is_regex: Some(true),
                max_matches: Some(10),
                max_scan_bytes: None,
            },
        )
        .expect_err("invalid regex must error");
        assert!(bad_regex.contains("正则"));
    }

    #[test]
    fn reads_rows_for_primitive_and_nested_arrays() {
        let sample = r#"[[1,2],[3,4]]"#;
        let f = write_temp(sample);
        let rows = read_json_rows(
            f.path(),
            LargeJsonInspectOptions {
                start: 0,
                end: sample.len() as u64,
                offset: 0,
                limit: 10,
                is_json_l: false,
                root_path: "$".to_string(),
                root_key: JsonNodeKey::String("root".to_string()),
            },
        )
        .expect("read nested arrays");
        assert_eq!(rows.columns, vec!["value"]);
        assert_eq!(rows.rows.len(), 2);
        assert_eq!(rows.rows[0], json!([1, 2]));
    }
}
