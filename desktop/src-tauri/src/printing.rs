//! La impresora de tickets, por la cola de impresión de Windows. Solo se usa la que la
//! app nombra: nunca la predeterminada, que además queda como estaba.

use std::ffi::c_void;

use serde::Serialize;
use windows::Win32::Foundation::ERROR_WRITE_FAULT;
use windows::Win32::Graphics::Printing::{
    AbortPrinter, ClosePrinter, DOC_INFO_1W, EndDocPrinter, EndPagePrinter, EnumPrintersW,
    GetDefaultPrinterW, GetPrinterW, OpenPrinterW, PRINTER_ATTRIBUTE_WORK_OFFLINE,
    PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_HANDLE, PRINTER_INFO_2W, PRINTER_INFO_4W,
    PRINTER_STATUS_DOOR_OPEN, PRINTER_STATUS_ERROR, PRINTER_STATUS_NOT_AVAILABLE,
    PRINTER_STATUS_OFFLINE, PRINTER_STATUS_PAPER_JAM, PRINTER_STATUS_PAPER_OUT,
    PRINTER_STATUS_PAUSED, SetDefaultPrinterW, StartDocPrinterW, StartPagePrinter, WritePrinter,
};
use windows::core::{Error, HSTRING, PCWSTR, PWSTR, Result as WindowsResult, w};

use crate::escpos::{self, Ticket};

/// Estados en que el trabajo se quedaría esperando y saldría más tarde, sin nadie viendo.
const NOT_READY: u32 = PRINTER_STATUS_OFFLINE
    | PRINTER_STATUS_NOT_AVAILABLE
    | PRINTER_STATUS_ERROR
    | PRINTER_STATUS_PAUSED
    | PRINTER_STATUS_PAPER_OUT
    | PRINTER_STATUS_PAPER_JAM
    | PRINTER_STATUS_DOOR_OPEN;

/// Por qué no se imprimió. La app lo recibe como `{ code, detail? }` y pone el texto.
#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum PrintError {
    /// No se indicó impresora.
    PrinterRequired,
    /// Windows ya no tiene una impresora con ese nombre.
    PrinterNotFound,
    /// Apagada, desconectada, en pausa, sin papel o con la tapa abierta.
    PrinterNotReady,
    /// La cola de Windows rechazó el trabajo.
    QueueFailed { detail: String },
    /// El ticket no cabe en el papel o trae algo que la impresora no puede escribir.
    InvalidTicket,
}

impl From<Error> for PrintError {
    fn from(error: Error) -> Self {
        Self::QueueFailed {
            detail: error.to_string(),
        }
    }
}

/// Memoria para lo que entrega Windows, alineada para sus estructuras con punteros.
fn buffer(bytes: u32) -> Vec<u64> {
    vec![0; (bytes as usize).div_ceil(size_of::<u64>())]
}

/// La misma memoria, como la piden las funciones de impresión.
fn as_bytes(buffer: &mut [u64]) -> &mut [u8] {
    // SAFETY: toda la memoria está iniciada y cualquier `u64` son ocho bytes válidos.
    unsafe { std::slice::from_raw_parts_mut(buffer.as_mut_ptr().cast(), size_of_val(buffer)) }
}

/// Los nombres de las impresoras de esta cuenta de Windows, sin tocar ninguna.
fn printer_names() -> WindowsResult<Vec<String>> {
    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    let (mut needed, mut count) = (0, 0);
    // SAFETY: cada llamada escribe solo en la memoria que recibe, y los nombres se copian
    // antes de soltarla. La primera falla a propósito: solo dice cuánta memoria hace falta.
    unsafe {
        let _ = EnumPrintersW(flags, PCWSTR::null(), 4, None, &mut needed, &mut count);
        let mut memory = buffer(needed);
        EnumPrintersW(
            flags,
            PCWSTR::null(),
            4,
            Some(as_bytes(&mut memory)),
            &mut needed,
            &mut count,
        )?;
        let printers = memory.as_ptr().cast::<PRINTER_INFO_4W>();
        (0..count as usize)
            .map(|index| Ok((*printers.add(index)).pPrinterName.to_string()?))
            .collect()
    }
}

/// Una impresora abierta, que se cierra sola.
struct Printer(PRINTER_HANDLE);

impl Drop for Printer {
    fn drop(&mut self) {
        // SAFETY: el identificador es de `open` y nadie más lo cierra.
        let _ = unsafe { ClosePrinter(self.0) };
    }
}

impl Printer {
    /// Abre la impresora con ese nombre exacto. Se busca antes en la lista porque Windows
    /// acepta también nombres que no son de una impresora, como el de un servidor.
    fn open(name: &str) -> Result<Self, PrintError> {
        if name.trim().is_empty() {
            return Err(PrintError::PrinterRequired);
        }
        if !printer_names()?.iter().any(|known| known == name) {
            return Err(PrintError::PrinterNotFound);
        }
        let mut handle = PRINTER_HANDLE::default();
        // SAFETY: el nombre vive hasta que la llamada regresa.
        unsafe { OpenPrinterW(&HSTRING::from(name), &mut handle, None)? };
        Ok(Self(handle))
    }

    fn is_ready(&self) -> WindowsResult<bool> {
        let mut needed = 0;
        // SAFETY: igual que en `printer_names`.
        unsafe {
            let _ = GetPrinterW(self.0, 2, None, &mut needed);
            let mut memory = buffer(needed);
            GetPrinterW(self.0, 2, Some(as_bytes(&mut memory)), &mut needed)?;
            let info = &*memory.as_ptr().cast::<PRINTER_INFO_2W>();
            Ok(is_ready(info.Status, info.Attributes))
        }
    }

    /// Manda los bytes tal cual, sin que el controlador los convierta en un dibujo.
    fn send(&self, title: &str, bytes: &[u8]) -> WindowsResult<()> {
        let title = HSTRING::from(title);
        // Windows declara estos textos como modificables, pero solo los lee.
        let document = DOC_INFO_1W {
            pDocName: PWSTR(title.as_ptr().cast_mut()),
            pOutputFile: PWSTR::null(),
            pDatatype: PWSTR(w!("RAW").as_ptr().cast_mut()),
        };
        // SAFETY: el documento y sus textos viven hasta que la llamada regresa.
        if unsafe { StartDocPrinterW(self.0, 1, &document) } == 0 {
            return Err(Error::from_thread());
        }
        let sent = self.write_page(bytes);
        if sent.is_err() {
            // Medio ticket no sirve: se quita de la cola.
            // SAFETY: hay un trabajo abierto en esta impresora.
            let _ = unsafe { AbortPrinter(self.0) };
        }
        sent
    }

    fn write_page(&self, bytes: &[u8]) -> WindowsResult<()> {
        let length = u32::try_from(bytes.len()).expect("un ticket no llega a 4 GB");
        let mut written = 0;
        // SAFETY: `bytes` vive hasta que la llamada regresa y `length` es su tamaño.
        unsafe {
            StartPagePrinter(self.0).ok()?;
            WritePrinter(
                self.0,
                bytes.as_ptr().cast::<c_void>(),
                length,
                &mut written,
            )
            .ok()?;
            if written != length {
                return Err(ERROR_WRITE_FAULT.into());
            }
            EndPagePrinter(self.0).ok()?;
            EndDocPrinter(self.0).ok()
        }
    }
}

fn is_ready(status: u32, attributes: u32) -> bool {
    status & NOT_READY == 0 && attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE == 0
}

/// La impresora predeterminada de esta cuenta, o `None` si no hay.
fn default_printer() -> Option<HSTRING> {
    let mut length = 0;
    // SAFETY: igual que en `printer_names`; `length` cuenta letras de 16 bits.
    unsafe {
        let _ = GetDefaultPrinterW(None, &mut length);
        let mut name = vec![0; length as usize];
        GetDefaultPrinterW(Some(PWSTR(name.as_mut_ptr())), &mut length)
            .as_bool()
            .then(|| HSTRING::from_wide(name.strip_suffix(&[0]).unwrap_or(&name)))
    }
}

/// Deja la predeterminada como estaba. De fábrica, Windows la cambia por la última que se
/// usó: después de un ticket, los documentos de la persona saldrían en la térmica.
fn restore_default(before: Option<HSTRING>) {
    if let Some(name) = before
        && default_printer().as_ref() != Some(&name)
    {
        // El ticket ya salió: si esto falla, no hay que decir que no se imprimió.
        // SAFETY: el nombre vive hasta que la llamada regresa.
        let _ = unsafe { SetDefaultPrinterW(&name) };
    }
}

fn send(printer: &str, title: &str, bytes: &[u8]) -> Result<(), PrintError> {
    let printer = Printer::open(printer)?;
    if !printer.is_ready()? {
        return Err(PrintError::PrinterNotReady);
    }
    let default = default_printer();
    let sent = printer.send(title, bytes);
    restore_default(default);
    Ok(sent?)
}

/// Las impresoras que hay en la cola de Windows.
#[tauri::command(async)]
pub fn list_printers() -> Result<Vec<String>, PrintError> {
    Ok(printer_names()?)
}

/// Imprime un ticket ya armado. Termina cuando la cola de Windows lo recibe.
#[tauri::command(async)]
pub fn print_ticket(printer: &str, ticket: Ticket) -> Result<(), PrintError> {
    let bytes = escpos::ticket_bytes(&ticket).ok_or(PrintError::InvalidTicket)?;
    send(printer, "Ticket", &bytes)
}

/// Abre el cajón conectado a la impresora.
#[tauri::command(async)]
pub fn open_cash_drawer(printer: &str) -> Result<(), PrintError> {
    send(printer, "Cajón", escpos::drawer_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::escpos::tests::{sample, ticket};
    use windows::Win32::Graphics::Printing::{PRINTER_ATTRIBUTE_LOCAL, PRINTER_STATUS_PRINTING};

    /// La cola simulada: su puerto es el archivo de `COMPANION_TEST_PRINTER_FILE`.
    const SIMULATED_PRINTER: &str = "COMPANION-PRUEBA";

    #[test]
    fn never_prints_without_a_chosen_printer() {
        for name in ["", "  "] {
            let printed = print_ticket(name, sample().0);
            assert_eq!(printed, Err(PrintError::PrinterRequired));
            assert_eq!(open_cash_drawer(name), Err(PrintError::PrinterRequired));
        }
    }

    #[test]
    fn only_accepts_the_name_of_a_printer() {
        // Los dos últimos los abriría Windows, pero son el servidor y un puerto.
        for name in [
            "COMPANION no existe",
            "\\\\localhost",
            ",XcvMonitor Local Port",
        ] {
            let printed = print_ticket(name, sample().0);
            assert_eq!(printed, Err(PrintError::PrinterNotFound));
            assert_eq!(open_cash_drawer(name), Err(PrintError::PrinterNotFound));
        }
    }

    #[test]
    fn a_bad_ticket_never_reaches_the_queue() {
        let printed = print_ticket("COMPANION no existe", ticket(80, vec![]));
        assert_eq!(printed, Err(PrintError::InvalidTicket));
    }

    #[test]
    fn waits_for_a_printer_that_can_print_now() {
        assert!(is_ready(0, 0));
        // Ocupada con otro trabajo sí recibe el siguiente.
        assert!(is_ready(PRINTER_STATUS_PRINTING, PRINTER_ATTRIBUTE_LOCAL));
        assert!(!is_ready(0, PRINTER_ATTRIBUTE_WORK_OFFLINE));
        for status in [
            PRINTER_STATUS_OFFLINE,
            PRINTER_STATUS_NOT_AVAILABLE,
            PRINTER_STATUS_ERROR,
            PRINTER_STATUS_PAUSED,
            PRINTER_STATUS_PAPER_OUT,
            PRINTER_STATUS_PAPER_JAM,
            PRINTER_STATUS_DOOR_OPEN,
        ] {
            assert!(!is_ready(status | PRINTER_STATUS_PRINTING, 0));
        }
    }

    /// Por la cola real de Windows, contra una impresora temporal que escribe en un archivo:
    /// `cargo test -- --ignored`.
    #[test]
    #[ignore = "necesita la impresora simulada"]
    fn sends_the_exact_bytes_through_the_queue() {
        let file = std::env::var("COMPANION_TEST_PRINTER_FILE").expect("archivo del puerto");
        let (ticket, expected) = sample();
        assert!(
            list_printers()
                .expect("lista")
                .contains(&SIMULATED_PRINTER.into())
        );

        let default = default_printer();
        print_ticket(SIMULATED_PRINTER, ticket).expect("imprimir");
        assert_eq!(wait_for(&file), expected);

        open_cash_drawer(SIMULATED_PRINTER).expect("abrir el cajón");
        assert_eq!(wait_for(&file), escpos::drawer_bytes());
        assert_eq!(default_printer(), default);
    }

    /// Lo que la cola escribió en el archivo, que se borra para el siguiente trabajo.
    fn wait_for(file: &str) -> Vec<u8> {
        for _ in 0..50 {
            std::thread::sleep(std::time::Duration::from_millis(200));
            if let Ok(bytes) = std::fs::read(file)
                && !bytes.is_empty()
                && std::fs::remove_file(file).is_ok()
            {
                return bytes;
            }
        }
        panic!("la cola no escribió en {file}");
    }
}
