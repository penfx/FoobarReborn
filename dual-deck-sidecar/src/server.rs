use crate::engine::{wav_stream_header, EngineHandle};
use crate::protocol::Command;
use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use serde_json::json;
use std::convert::Infallible;
use std::net::SocketAddr;
use tokio::sync::broadcast;
use tokio::time::{interval, Duration};

#[derive(Clone)]
struct AppState {
    engine: EngineHandle,
    port: u16,
}

pub async fn serve(port: u16) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let engine = EngineHandle::start();
    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await?;
    let bound = listener.local_addr()?;
    println!("listening 127.0.0.1:{}", bound.port());
    let _ = std::io::Write::flush(&mut std::io::stdout());

    let state = AppState {
        engine,
        port: bound.port(),
    };
    let app = Router::new()
        .route("/health", get(health))
        .route("/stream/live.pcm", get(live_pcm))
        .route("/stream/live.wav", get(live_wav))
        .route("/dual-deck/live.wav", get(live_wav))
        .route("/ws", get(ws_upgrade))
        .layer(middleware::from_fn(allow_local_webview))
        .with_state(state);
    axum::serve(listener, app).await?;
    Ok(())
}

async fn allow_local_webview(req: axum::extract::Request, next: Next) -> Response {
    if req.method() == Method::OPTIONS {
        let mut res = StatusCode::NO_CONTENT.into_response();
        let headers = res.headers_mut();
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
        headers.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, OPTIONS"));
        headers.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("*"));
        return res;
    }
    let mut res = next.run(req).await;
    res.headers_mut()
        .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    res
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "amv": "dual-deck",
        "port": state.port
    }))
}

async fn live_pcm(State(state): State<AppState>) -> Response {
    stream_response(state.engine.subscribe(), false, "application/octet-stream")
}

async fn live_wav(State(state): State<AppState>) -> Response {
    stream_response(state.engine.subscribe(), true, "audio/wav")
}

fn stream_response(
    rx: broadcast::Receiver<Vec<u8>>,
    wav: bool,
    content_type: &'static str,
) -> Response {
    let header = if wav { wav_stream_header() } else { Vec::new() };
    let stream = futures_util::stream::unfold(
        (rx, Some(header)),
        |(mut rx, mut header)| async move {
            if let Some(h) = header.take() {
                if !h.is_empty() {
                    return Some((Ok::<_, Infallible>(h), (rx, header)));
                }
            }
            loop {
                match rx.recv().await {
                    Ok(chunk) => return Some((Ok(chunk), (rx, None))),
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => return None,
                }
            }
        },
    );
    let mut response = Body::from_stream(stream).into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(content_type),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn ws_upgrade(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| ws_session(socket, state.engine))
}

async fn ws_session(socket: WebSocket, engine: EngineHandle) {
    let (mut sink, mut stream) = socket.split();
    let mut ticker = interval(Duration::from_millis(100));
    loop {
        tokio::select! {
            _ = ticker.tick() => {
                let tel = engine.telemetry();
                if let Ok(text) = serde_json::to_string(&tel) {
                    if sink.send(Message::Text(text.into())).await.is_err() {
                        break;
                    }
                }
            }
            msg = stream.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let ack = match serde_json::from_str::<Command>(&text) {
                            Ok(cmd) => engine.handle(cmd),
                            Err(e) => crate::protocol::Ack::err("parse", e.to_string()),
                        };
                        if let Ok(body) = serde_json::to_string(&ack) {
                            if sink.send(Message::Text(body.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
        }
    }
}

#[allow(dead_code)]
fn _status() -> StatusCode {
    StatusCode::OK
}
