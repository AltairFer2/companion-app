fn main() {
    // Al declararlos aquí, la ventana solo puede llamar a los que su capacidad permite.
    let commands = tauri_build::AppManifest::new().commands(&[
        "shell_version",
        "auth_callback_start",
        "auth_callback_wait",
        "auth_callback_cancel",
        "secret_read",
        "secret_write",
        "secret_delete",
        "list_printers",
        "print_ticket",
        "open_cash_drawer",
    ]);
    let attributes = tauri_build::Attributes::new().app_manifest(commands);
    tauri_build::try_build(attributes).expect("no se pudo preparar la compilación de Tauri");
}
