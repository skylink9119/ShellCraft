use super::{
    config::{Kind, Spec},
    Result,
};
use reqwest::{header::HeaderValue, Client, RequestBuilder};
use serde_json::{json, Value};
use std::time::Duration;

const BAD: &str = "AI_STREAM";
const LIMIT: &str = "AI_LIMIT";
const MAX: usize = 512 * 1024;
pub type Turns = Vec<(String, String)>;

fn request(
    client: &Client,
    s: &Spec,
    key: Option<&str>,
    system: &str,
    turns: &Turns,
    user: &str,
) -> Result<RequestBuilder> {
    let mut req = client.post(s.url()?);
    if let Some(secret) = key {
        let k = if matches!(s.kind, Kind::Openai | Kind::Ollama) {
            format!("Bearer {secret}")
        } else {
            secret.into()
        };
        let mut value = HeaderValue::from_str(&k).map_err(|_| "AI_CONFIG")?;
        value.set_sensitive(true);
        let name = match s.kind {
            Kind::Anthropic => "x-api-key",
            Kind::Gemini => "x-goog-api-key",
            _ => "authorization",
        };
        req = req.header(name, value)
    }
    let mut messages = vec![];
    let mut push = |assistant: bool, text: &str| {
        let role = if assistant { "assistant" } else { "user" };
        messages.push(if s.kind == Kind::Gemini {
            json!({"role":if assistant{"model"}else{"user"},"parts":[{"text":text}]})
        } else {
            json!({"role":role,"content":text})
        });
    };
    for (q, a) in turns {
        push(false, q);
        push(true, a)
    }
    push(false, user);
    let body = match s.kind {
        Kind::Anthropic => {
            req = req.header("anthropic-version", "2023-06-01");
            json!({"model":s.model,"messages":messages,"stream":true,"system":system,"max_tokens":2048,"temperature":s.temperature})
        }
        Kind::Gemini => {
            json!({"contents":messages,"systemInstruction":{"parts":[{"text":system}]},"generationConfig":{"temperature":s.temperature}})
        }
        Kind::Openai | Kind::Ollama => {
            messages.insert(0, json!({"role":"system","content":system}));
            let mut body = json!({"model":s.model,"messages":messages,"stream":true});
            if s.kind == Kind::Ollama {
                body["options"] = json!({"temperature":s.temperature,"num_predict":2048})
            } else {
                body["temperature"] = json!(s.temperature)
            }
            body
        }
    };
    Ok(req.json(&body))
}

// Assemble bytes before decoding Unicode. SSE dispatches on empty lines,
// whereas Ollama's native endpoint emits one JSON object per line.
#[derive(Default)]
struct Frames {
    line: Vec<u8>,
    data: String,
    ndjson: bool,
    cr: bool,
}
impl Frames {
    fn feed(&mut self, chunk: &[u8], eof: bool) -> Result<Vec<String>> {
        let mut out = vec![];
        for &b in chunk {
            if self.cr && b == b'\n' {
                self.cr = false;
                continue;
            }
            self.cr = b == b'\r';
            if b == b'\n' || self.cr {
                self.flush(&mut out)?
            } else {
                self.line.push(b);
                if self.line.len() + self.data.len() > MAX {
                    return Err(LIMIT);
                }
            }
        }
        if eof {
            self.flush(&mut out)?;
            self.flush(&mut out)?
        }
        Ok(out)
    }
    fn flush(&mut self, out: &mut Vec<String>) -> Result<()> {
        let raw = std::str::from_utf8(&self.line)
            .map_err(|_| BAD)?
            .trim_start_matches('\u{feff}');
        if self.ndjson {
            if !raw.trim().is_empty() {
                out.push(raw.into())
            }
        } else if raw.is_empty() {
            if !self.data.is_empty() {
                out.push(std::mem::take(&mut self.data))
            }
        } else if let Some(value) = raw.strip_prefix("data:") {
            if !self.data.is_empty() {
                self.data.push('\n')
            }
            self.data.push_str(value.strip_prefix(' ').unwrap_or(value))
        }
        self.line.clear();
        Ok(())
    }
}
#[derive(Debug, Default)]
struct Delta {
    text: String,
    done: bool,
    limited: bool,
}
fn decode(kind: Kind, data: &str) -> Result<Delta> {
    if data.trim() == "[DONE]" {
        return Ok(Delta {
            done: true,
            ..Default::default()
        });
    }
    let v: Value = serde_json::from_str(data).map_err(|_| BAD)?;
    if v.get("error").is_some_and(|e| !e.is_null()) || v["type"] == "error" {
        return Err("AI_REMOTE");
    }
    let mut d = Delta::default();
    match kind {
        Kind::Openai => {
            let c = &v["choices"][0];
            d.text = c["delta"]["content"].as_str().unwrap_or_default().into();
            d.limited = matches!(
                c["finish_reason"].as_str(),
                Some("length" | "content_filter")
            );
            d.done = c["finish_reason"] == "stop";
        }
        Kind::Anthropic => {
            if v["type"] == "content_block_delta" && v["delta"]["type"] == "text_delta" {
                d.text = v["delta"]["text"].as_str().unwrap_or_default().into()
            }
            d.done = v["type"] == "message_stop";
            d.limited = v["delta"]["stop_reason"] == "max_tokens";
        }
        Kind::Gemini => {
            let c = &v["candidates"][0];
            if let Some(parts) = c["content"]["parts"].as_array() {
                for part in parts.iter().filter(|p| p["thought"] != true) {
                    if let Some(text) = part["text"].as_str() {
                        d.text.push_str(text)
                    }
                }
            }
            d.done = c["finishReason"] == "STOP";
            d.limited = c["finishReason"] == "MAX_TOKENS";
            if c["finishReason"].is_string() && !d.done && !d.limited {
                return Err("AI_REMOTE");
            }
        }
        Kind::Ollama => {
            d.text = v["message"]["content"].as_str().unwrap_or_default().into();
            d.done = v["done"] == true;
            d.limited = v["done_reason"] == "length";
        }
    }
    Ok(d)
}
fn transport(e: reqwest::Error) -> &'static str {
    if e.is_timeout() {
        "AI_TIMEOUT"
    } else {
        "AI_CONNECT"
    }
}
fn check_status(status: u16) -> Result<()> {
    Err(match status {
        200..=299 => return Ok(()),
        401 | 403 => "AI_AUTH",
        429 => "AI_RATE",
        404 => "AI_ENDPOINT",
        400 | 422 => "AI_ARGUMENT",
        _ => "AI_REMOTE",
    })
}
fn pool(proxy: bool) -> Result<&'static Client> {
    use std::sync::OnceLock;
    static DIRECT: OnceLock<Client> = OnceLock::new();
    static SYSTEM: OnceLock<Client> = OnceLock::new();
    let slot = if proxy { &SYSTEM } else { &DIRECT };
    if let Some(c) = slot.get() {
        return Ok(c);
    }
    let builder = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(240));
    let client = if proxy { builder } else { builder.no_proxy() }
        .build()
        .map_err(transport)?;
    Ok(slot.get_or_init(|| client))
}
pub async fn generate(
    s: &Spec,
    key: Option<&str>,
    system: &str,
    turns: &Turns,
    user: &str,
    mut on_text: impl FnMut(&str),
) -> Result<String> {
    let proxy = s.system_proxy
        && !matches!(
            s.url()?.host_str(),
            Some("localhost" | "127.0.0.1" | "[::1]")
        );
    let mut resp = request(pool(proxy)?, s, key, system, turns, user)?
        .send()
        .await
        .map_err(transport)?;
    check_status(resp.status().as_u16())?;
    let mut frames = Frames {
        ndjson: s.kind == Kind::Ollama,
        ..Default::default()
    };
    let mut answer = String::new();
    let mut total = 0;
    loop {
        let chunk = resp.chunk().await.map_err(transport)?;
        let buf = chunk.as_deref().unwrap_or_default();
        total += buf.len();
        if total > 16 * 1024 * 1024 {
            return Err(LIMIT);
        }
        for line in frames.feed(buf, chunk.is_none())? {
            let d = decode(s.kind, &line)?;
            if answer.len() + d.text.len() > 128 * 1024 {
                return Err(LIMIT);
            }
            if !d.text.is_empty() {
                on_text(&d.text);
                answer.push_str(&d.text)
            }
            if d.limited {
                return Err(LIMIT);
            }
            if d.done {
                return if answer.trim().is_empty() {
                    Err(BAD)
                } else {
                    Ok(answer)
                };
            }
        }
        if chunk.is_none() {
            return Err(BAD);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn split_at_every_byte() {
        let input="\u{feff}:ping\r\nevent: message\r\ndata: {\"choices\":\r\ndata: [{\"delta\":{\"content\":\"中文🍵\"}}]}\r\n\r\ndata: [DONE]\n\n";
        let mut s = Frames::default();
        let mut lines = vec![];
        for b in input.bytes() {
            lines.extend(s.feed(&[b], false).unwrap())
        }
        assert_eq!(lines.len(), 2);
        assert_eq!(decode(Kind::Openai, &lines[0]).unwrap().text, "中文🍵");
        assert!(decode(Kind::Openai, &lines[1]).unwrap().done)
    }
    #[test]
    fn protocols() {
        assert_eq!(check_status(401), Err("AI_AUTH"));
        assert_eq!(check_status(429), Err("AI_RATE"));
        assert_eq!(check_status(503), Err("AI_REMOTE"));
        assert!(decode(Kind::Ollama, r#"{"error":null,"message":{"content":"ok"}}"#).is_ok());
        let mut f = Frames {
            ndjson: true,
            ..Default::default()
        };
        let lines = f
            .feed(b"{\"message\":{\"content\":\"ok\"}}\n{\"done\":true}", true)
            .unwrap();
        assert_eq!(decode(Kind::Ollama, &lines[0]).unwrap().text, "ok");
        assert!(decode(Kind::Ollama, &lines[1]).unwrap().done);
        assert_eq!(
            decode(
                Kind::Anthropic,
                r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"hello"}}"#
            )
            .unwrap()
            .text,
            "hello"
        );
        let d=decode(Kind::Gemini,r#"{"candidates":[{"content":{"parts":[{"thought":true,"text":"omit"},{"text":"hi"}]},"finishReason":"STOP"}]}"#).unwrap();
        assert!(d.done);
        assert_eq!(d.text, "hi");
        assert!(decode(Kind::Openai, "{").is_err());
        assert!(decode(Kind::Ollama, r#"{"error":"secret"}"#).is_err());
        assert!(f.feed(&[0xff, b'\n'], false).is_err())
    }
    #[tokio::test]
    async fn headers_and_routes() {
        for (kind, path, name) in [
            (Kind::Openai, "/chat/completions", "authorization"),
            (Kind::Anthropic, "/messages", "x-api-key"),
            (
                Kind::Gemini,
                "/models/qwen2.5:0.5b:streamGenerateContent",
                "x-goog-api-key",
            ),
            (Kind::Ollama, "/api/chat", "authorization"),
        ] {
            let spec = super::super::config::sample(kind);
            let req = request(
                &Client::new(),
                &spec,
                Some("test-only-secret"),
                "sys",
                &vec![("q".into(), "a".into())],
                "hello",
            )
            .unwrap()
            .build()
            .unwrap();
            assert_eq!(req.url().path(), path);
            assert!(req.headers()[name].is_sensitive());
            assert!(!req.url().as_str().contains("test-only-secret"));
            let body = std::str::from_utf8(req.body().unwrap().as_bytes().unwrap()).unwrap();
            assert!(!body.contains("test-only-secret") && body.contains("hello"));
        }
    }
}
