//! Lo que la app guarda en secreto en este equipo (la sesión y la credencial del
//! dispositivo), cifrado con DPAPI: solo lo abre la misma cuenta de Windows. Va en
//! archivos porque el Administrador de credenciales no admite más de 2.5 KB.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};
use windows::Win32::Foundation::{HLOCAL, LocalFree};
use windows::Win32::Security::Cryptography::{
    CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
};
use windows::core::PCWSTR;

/// Dentro de la carpeta de datos del entorno: `%LOCALAPPDATA%\<identificador>`.
const FOLDER: &str = "secrets";
const MAX_NAME_LENGTH: usize = 120;

fn blob(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(bytes.len()).expect("un secreto no llega a 4 GB"),
        pbData: bytes.as_ptr().cast_mut(),
    }
}

/// Copia lo que entregó DPAPI y libera su memoria.
///
/// # Safety
/// `output` es el resultado de una llamada a DPAPI que terminó bien.
unsafe fn take(output: CRYPT_INTEGER_BLOB) -> Vec<u8> {
    unsafe {
        let bytes = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(Some(HLOCAL(output.pbData.cast())));
        bytes
    }
}

/// Cifra el valor. Su nombre entra en el cifrado: un archivo no sirve con el nombre de otro.
fn protect(name: &str, value: &str) -> io::Result<Vec<u8>> {
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: DPAPI solo lee las entradas, que viven hasta que la llamada regresa.
    unsafe {
        CryptProtectData(
            &blob(value.as_bytes()),
            PCWSTR::null(),
            Some(&blob(name.as_bytes())),
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )?;
        Ok(take(output))
    }
}

fn unprotect(name: &str, encrypted: &[u8]) -> io::Result<String> {
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: igual que en `protect`.
    let value = unsafe {
        CryptUnprotectData(
            &blob(encrypted),
            None,
            Some(&blob(name.as_bytes())),
            None,
            None,
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )?;
        take(output)
    };
    String::from_utf8(value).map_err(|_| io::ErrorKind::InvalidData.into())
}

/// El archivo de un secreto. Su nombre nunca sale de la carpeta.
fn file_of(folder: &Path, name: &str) -> io::Result<PathBuf> {
    let is_plain = (1..=MAX_NAME_LENGTH).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'));
    if is_plain {
        Ok(folder.join(format!("{name}.bin")))
    } else {
        Err(io::ErrorKind::InvalidInput.into())
    }
}

fn read(folder: &Path, name: &str) -> io::Result<Option<String>> {
    match fs::read(file_of(folder, name)?) {
        Ok(encrypted) => unprotect(name, &encrypted).map(Some),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Escribe aparte y cambia el archivo de un golpe: si se va la luz queda el anterior o
/// el nuevo, nunca uno a medias.
fn write(folder: &Path, name: &str, value: &str) -> io::Result<()> {
    let file = file_of(folder, name)?;
    let encrypted = protect(name, value)?;
    fs::create_dir_all(folder)?;
    let draft = file.with_extension("tmp");
    let mut output = File::create(&draft)?;
    output.write_all(&encrypted)?;
    output.sync_all()?;
    drop(output);
    fs::rename(draft, file)
}

fn delete(folder: &Path, name: &str) -> io::Result<()> {
    match fs::remove_file(file_of(folder, name)?) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Corre la operación en la carpeta de secretos de este entorno.
fn in_folder<T>(
    app: &AppHandle,
    operation: impl FnOnce(&Path) -> io::Result<T>,
) -> Result<T, String> {
    let data = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    operation(&data.join(FOLDER)).map_err(|error| error.to_string())
}

/// Lee un secreto. `null` si no existe.
#[tauri::command(async)]
pub fn secret_read(app: AppHandle, name: String) -> Result<Option<String>, String> {
    in_folder(&app, |folder| read(folder, &name))
}

/// Guarda un secreto, o reemplaza el que había.
#[tauri::command(async)]
pub fn secret_write(app: AppHandle, name: String, value: String) -> Result<(), String> {
    in_folder(&app, |folder| write(folder, &name, &value))
}

/// Borra un secreto. Si no existe, no hay nada que hacer.
#[tauri::command(async)]
pub fn secret_delete(app: AppHandle, name: String) -> Result<(), String> {
    in_folder(&app, |folder| delete(folder, &name))
}

#[cfg(test)]
mod tests {
    use super::*;

    const NAME: &str = "companion_dev_session";

    /// Una carpeta propia para cada prueba, que se borra al terminar.
    struct TestFolder(PathBuf);

    impl TestFolder {
        fn new(test: &str) -> Self {
            let id = std::process::id();
            Self(std::env::temp_dir().join(format!("companion-secrets-{test}-{id}")))
        }
    }

    impl Drop for TestFolder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn saves_replaces_and_deletes() {
        let folder = TestFolder::new("ciclo");
        // Una sesión con sus permisos pasa de los 2.5 KB del Administrador de credenciales.
        let long = "ñ".repeat(20_000);

        assert_eq!(read(&folder.0, NAME).expect("sin archivo"), None);
        write(&folder.0, NAME, "primero").expect("guardar");
        write(&folder.0, NAME, &long).expect("reemplazar");
        assert_eq!(read(&folder.0, NAME).expect("leer"), Some(long));
        assert_eq!(fs::read_dir(&folder.0).expect("carpeta").count(), 1);

        delete(&folder.0, NAME).expect("borrar");
        delete(&folder.0, NAME).expect("borrar lo que ya no está");
        assert_eq!(fs::read_dir(&folder.0).expect("carpeta").count(), 0);
    }

    #[test]
    fn never_writes_in_the_clear() {
        let folder = TestFolder::new("cifrado");
        write(&folder.0, NAME, "token-secreto").expect("guardar");

        let stored = fs::read(file_of(&folder.0, NAME).expect("archivo")).expect("leer");
        let secret = b"token-secreto";
        assert!(!stored.windows(secret.len()).any(|part| part == secret));
    }

    #[test]
    fn rejects_damaged_or_swapped_files() {
        let folder = TestFolder::new("ajeno");
        write(&folder.0, NAME, "token").expect("guardar");
        let file = file_of(&folder.0, NAME).expect("archivo");

        fs::copy(&file, file_of(&folder.0, "otro").expect("archivo")).expect("copiar");
        assert!(read(&folder.0, "otro").is_err());
        fs::write(&file, "token").expect("dañar");
        assert!(read(&folder.0, NAME).is_err());
    }

    #[test]
    fn names_never_leave_the_folder() {
        let long = "a".repeat(MAX_NAME_LENGTH + 1);
        for name in ["", "..", "../otro", "a\\b", "C:x", "a.b", "sesión", &long] {
            assert!(file_of(Path::new("."), name).is_err(), "aceptó {name}");
        }
    }
}
