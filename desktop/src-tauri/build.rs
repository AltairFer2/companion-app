fn main() {
    // Al declararlos aquí, la ventana solo puede llamar a los que su capacidad permite.
    let commands = tauri_build::AppManifest::new().commands(&["shell_version"]);
    let attributes = tauri_build::Attributes::new().app_manifest(commands);
    tauri_build::try_build(attributes).expect("no se pudo preparar la compilación de Tauri");
}
