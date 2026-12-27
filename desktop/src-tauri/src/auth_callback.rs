//! Retorno local del inicio de sesión: abre el navegador del sistema y espera, en un
//! puerto efímero de este equipo, a que regrese con la respuesta (ADR 0002 de
//! companion-api). Qué se pide y qué se hace con la respuesta lo decide la app.

use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::{State, Url};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

/// Cuánto se espera a la persona antes de soltar el puerto.
const WAIT_LIMIT: Duration = Duration::from_secs(10 * 60);
/// Cada cuánto se revisa si llegó el navegador o si se canceló.
const POLL: Duration = Duration::from_millis(100);
/// Una conexión que no manda su petición no detiene a las demás.
const READ_LIMIT: Duration = Duration::from_secs(2);
const MAX_REQUEST_BYTES: usize = 16 * 1024;
/// `ShellExecuteW` responde un número mayor que este cuando abrió.
const SHELL_ERROR_LIMIT: usize = 32;

const DONE_PAGE: &str = include_str!("auth_callback.html");

/// El retorno que está abierto. Abrir otro, o cancelar, termina con el anterior.
#[derive(Default)]
pub struct AuthCallback {
    turn: AtomicU64,
    listener: Mutex<Option<TcpListener>>,
}

impl AuthCallback {
    fn start(&self) -> io::Result<u16> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        self.replace(Some(listener));
        Ok(port)
    }

    fn cancel(&self) {
        self.replace(None);
    }

    fn replace(&self, listener: Option<TcpListener>) {
        let mut current = self.listener.lock().expect("retorno local");
        self.turn.fetch_add(1, Ordering::SeqCst);
        *current = listener;
    }

    /// Toma el puerto abierto y el turno que le toca.
    fn take(&self) -> Option<(TcpListener, u64)> {
        let mut current = self.listener.lock().expect("retorno local");
        current
            .take()
            .map(|listener| (listener, self.turn.load(Ordering::SeqCst)))
    }

    /// Los datos con que regresó el navegador, o `None` si se canceló o venció la espera.
    fn wait(&self, listener: &TcpListener, turn: u64, state: &str) -> Option<String> {
        let deadline = Instant::now() + WAIT_LIMIT;
        while self.turn.load(Ordering::SeqCst) == turn && Instant::now() < deadline {
            match listener.accept() {
                // Una conexión que falla no termina la espera: el navegador abre varias.
                Ok((stream, _)) => {
                    if let Ok(Some(query)) = answer(stream, state) {
                        return Some(query);
                    }
                }
                Err(_) => std::thread::sleep(POLL),
            }
        }
        None
    }
}

/// Lee la petición y responde. Entrega sus datos solo si trae el `state` de este intento.
fn answer(mut stream: TcpStream, state: &str) -> io::Result<Option<String>> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(READ_LIMIT))?;
    stream.set_write_timeout(Some(READ_LIMIT))?;
    let query = callback_query(&read_request(&mut stream)?, state);
    let (status, body) = match query {
        Some(_) => ("200 OK", DONE_PAGE),
        None => ("404 Not Found", ""),
    };
    // Que la página de aviso no llegue a verse no invalida la respuesta recibida.
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\n\
         Content-Type: text/html; charset=utf-8\r\n\
         Content-Length: {}\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Referrer-Policy: no-referrer\r\n\
         Cache-Control: no-store\r\n\
         Connection: close\r\n\r\n{body}",
        body.len(),
    );
    Ok(query)
}

/// Los encabezados de la petición, hasta su límite.
fn read_request(stream: &mut TcpStream) -> io::Result<String> {
    let mut request = Vec::new();
    let mut chunk = [0; 1024];
    while !request.windows(4).any(|end| end == b"\r\n\r\n") {
        let read = stream.read(&mut chunk)?;
        if read == 0 || request.len() + read > MAX_REQUEST_BYTES {
            return Err(io::ErrorKind::InvalidData.into());
        }
        request.extend_from_slice(&chunk[..read]);
    }
    String::from_utf8(request).map_err(|_| io::ErrorKind::InvalidData.into())
}

/// Lo que va después de `?` en `GET /?...`, si trae el `state` esperado.
fn callback_query(request: &str, state: &str) -> Option<String> {
    let target = request.strip_prefix("GET ")?.split(' ').next()?;
    let query = target.strip_prefix("/?")?;
    let url = Url::parse(&format!("http://{}/?{query}", Ipv4Addr::LOCALHOST)).ok()?;
    let mut states = url.query_pairs().filter(|(name, _)| name == "state");
    let is_expected = states.next().is_some_and(|(_, value)| value == state);
    (is_expected && states.next().is_none()).then(|| query.to_owned())
}

/// Las únicas páginas que la app puede abrir en el navegador: el acceso de Google y,
/// en `dev`, el emulador de Firebase de este equipo.
fn is_sign_in_page(url: &Url) -> bool {
    match url.scheme() {
        "https" => url.host_str() == Some("accounts.google.com") && url.port().is_none(),
        "http" => matches!(url.host_str(), Some("127.0.0.1" | "localhost")),
        _ => false,
    }
}

/// Abre la página en el navegador que la persona tiene por omisión.
fn open_browser(url: &Url) -> Result<(), String> {
    let address = HSTRING::from(url.as_str());
    // SAFETY: las cadenas terminan en cero y viven hasta que la llamada regresa.
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &address,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if result.0 as usize > SHELL_ERROR_LIMIT {
        Ok(())
    } else {
        Err("no se pudo abrir el navegador".into())
    }
}

/// Abre el puerto del retorno y dice cuál es.
#[tauri::command]
pub fn auth_callback_start(callback: State<'_, Arc<AuthCallback>>) -> Result<u16, String> {
    callback.start().map_err(|error| error.to_string())
}

/// Abre la página de acceso en el navegador y espera su regreso. `null` si se canceló.
#[tauri::command]
pub async fn auth_callback_wait(
    callback: State<'_, Arc<AuthCallback>>,
    url: Url,
    state: String,
) -> Result<Option<String>, String> {
    if !is_sign_in_page(&url) {
        return Err("esa página no es de inicio de sesión".into());
    }
    let callback = Arc::clone(&callback);
    let Some((listener, turn)) = callback.take() else {
        return Ok(None);
    };
    open_browser(&url)?;
    tauri::async_runtime::spawn_blocking(move || callback.wait(&listener, turn, &state))
        .await
        .map_err(|error| error.to_string())
}

/// Deja de esperar al navegador y suelta el puerto.
#[tauri::command]
pub fn auth_callback_cancel(callback: State<'_, Arc<AuthCallback>>) {
    callback.cancel();
}

#[cfg(test)]
mod tests {
    use super::*;

    const STATE: &str = "estado-1";

    fn page(address: &str) -> bool {
        is_sign_in_page(&Url::parse(address).expect("dirección de prueba válida"))
    }

    fn request(port: u16, target: &str) -> String {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).expect("conexión");
        write!(stream, "GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").expect("petición");
        let mut response = String::new();
        stream.read_to_string(&mut response).expect("respuesta");
        response
    }

    #[test]
    fn returns_what_the_browser_brings_and_ignores_the_rest() {
        let callback = Arc::new(AuthCallback::default());
        let port = callback.start().expect("puerto");
        let (listener, turn) = callback.take().expect("retorno abierto");
        assert!(listener.local_addr().expect("dirección").ip().is_loopback());
        let waiting = {
            let callback = Arc::clone(&callback);
            std::thread::spawn(move || callback.wait(&listener, turn, STATE))
        };

        // Lo que no es el retorno de este intento no lo termina.
        drop(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).expect("conexión vacía"));
        assert!(request(port, "/favicon.ico").starts_with("HTTP/1.1 404"));
        assert!(request(port, "/?state=otro&code=ajeno").starts_with("HTTP/1.1 404"));
        let response = request(port, "/?state=estado-1&code=4%2Fabc");

        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(response.contains("Companion Mitsu"));
        assert!(!response.contains("abc"), "la página repitió el código");
        let query = waiting.join().expect("espera");
        assert_eq!(query.as_deref(), Some("state=estado-1&code=4%2Fabc"));
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
    }

    #[test]
    fn stops_waiting_when_cancelled_or_replaced() {
        for stop in [
            AuthCallback::cancel as fn(&AuthCallback),
            |callback: &AuthCallback| {
                callback.start().expect("otro puerto");
            },
        ] {
            let callback = Arc::new(AuthCallback::default());
            callback.start().expect("puerto");
            let (listener, turn) = callback.take().expect("retorno abierto");
            let waiting = {
                let callback = Arc::clone(&callback);
                std::thread::spawn(move || callback.wait(&listener, turn, STATE))
            };
            stop(&callback);
            assert_eq!(waiting.join().expect("espera"), None);
        }
    }

    #[test]
    fn cancelling_before_waiting_leaves_nothing_open() {
        let callback = AuthCallback::default();
        let port = callback.start().expect("puerto");
        callback.cancel();
        assert!(callback.take().is_none());
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
    }

    #[test]
    fn only_accepts_one_matching_state() {
        let query = |line: &str| callback_query(line, STATE);
        assert_eq!(
            query("GET /?error=access_denied&state=estado-1 HTTP/1.1\r\n").as_deref(),
            Some("error=access_denied&state=estado-1")
        );
        for line in [
            "GET / HTTP/1.1\r\n",
            "GET /?code=1 HTTP/1.1\r\n",
            "GET /?state= HTTP/1.1\r\n",
            "GET /?state=estado-1&state=otro HTTP/1.1\r\n",
            "GET /otra?state=estado-1 HTTP/1.1\r\n",
            "POST /?state=estado-1 HTTP/1.1\r\n",
            "",
        ] {
            assert_eq!(query(line), None, "aceptó {line}");
        }
    }

    #[test]
    fn only_opens_sign_in_pages() {
        assert!(page("https://accounts.google.com/o/oauth2/v2/auth?x=1"));
        assert!(page("http://127.0.0.1:9099/emulator/auth/handler"));
        assert!(page("http://localhost:9099/"));
        for address in [
            "http://accounts.google.com/",
            "https://accounts.google.com.example.com/",
            "https://accounts.google.com:8443/",
            "https://accounts.google.com@example.com/",
            "https://example.com/",
            "http://192.168.1.10/",
            "file:///C:/Windows/System32/calc.exe",
            "ms-settings:privacy",
            "javascript:alert(1)",
        ] {
            assert!(!page(address), "dejó abrir {address}");
        }
    }
}
