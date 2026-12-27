//! Ventana de escritorio de Companion Mitsu: abre la build web y ofrece lo que el
//! navegador no puede hacer. La lógica de negocio vive en la app, no aquí.

mod auth_callback;
mod escpos;
mod printing;
mod secrets;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::webview::NewWindowResponse;
use tauri::{App, AppHandle, Url, WebviewWindowBuilder};

/// Desde dónde sirve Tauri en Windows los archivos que van dentro del programa.
const APP_SCHEME: &str = "http";
const APP_HOST: &str = "tauri.localhost";

/// La versión instalada de la app de escritorio.
#[tauri::command]
fn shell_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Si la dirección es de la propia app.
fn is_app_url(url: &Url) -> bool {
    url.scheme() == APP_SCHEME && url.host_str() == Some(APP_HOST) && url.port().is_none()
}

/// Deja cargar la app una sola vez, sin ir a otro sitio ni recargarse.
///
/// Cambiar de pantalla no pasa por aquí: la app lo hace sin navegar. Recargar (F5 o
/// el menú del botón derecho) perdería lo que se está capturando.
fn single_load() -> impl Fn(&Url) -> bool + Send {
    let loaded = AtomicBool::new(false);
    move |url| is_app_url(url) && !loaded.swap(true, Ordering::Relaxed)
}

/// Abre las ventanas de `tauri.conf.json` sin dejar que salgan de la app ni que
/// abran otras.
fn open_windows(app: &App) -> tauri::Result<()> {
    for window in &app.config().app.windows {
        WebviewWindowBuilder::from_config(app, window)?
            .on_navigation(single_load())
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .build()?;
    }
    Ok(())
}

/// Arranca la app de escritorio y regresa cuando la persona la cierra.
pub fn run() {
    tauri::Builder::default()
        .manage(Arc::new(auth_callback::AuthCallback::default()))
        .invoke_handler(tauri::generate_handler![
            shell_version,
            auth_callback::auth_callback_start,
            auth_callback::auth_callback_wait,
            auth_callback::auth_callback_cancel,
            secrets::secret_read,
            secrets::secret_write,
            secrets::secret_delete,
            printing::list_printers,
            printing::print_ticket,
            printing::open_cash_drawer,
        ])
        .setup(|app| Ok(open_windows(app)?))
        .run(tauri::generate_context!())
        .expect("no se pudo abrir la ventana de Companion Mitsu");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allows(address: &str) -> bool {
        is_app_url(&Url::parse(address).expect("dirección de prueba válida"))
    }

    #[test]
    fn stays_inside_the_app() {
        assert!(allows("http://tauri.localhost/"));
        assert!(allows("http://tauri.localhost/sales/history?page=2"));
    }

    #[test]
    fn loads_the_app_only_once() {
        let allows = single_load();
        let app = Url::parse("http://tauri.localhost/").expect("dirección de prueba válida");
        let other = Url::parse("https://example.com/").expect("dirección de prueba válida");

        assert!(!allows(&other));
        assert!(allows(&app));
        assert!(!allows(&app), "se recargó");
        assert!(!allows(&other));
    }

    #[test]
    fn never_leaves_the_app() {
        for address in [
            "https://example.com/",
            "https://tauri.localhost/",
            "http://localhost:8010/",
            "http://tauri.localhost:8081/",
            "http://tauri.localhost.example.com/",
            "http://otro.tauri.localhost/",
            "http://tauri.localhost@example.com/",
            "file:///C:/Windows/win.ini",
            "data:text/html,hola",
            "about:blank",
        ] {
            assert!(!allows(address), "dejó pasar {address}");
        }
    }
}
