// Sin la consola que Windows abre junto a un programa, salvo al depurar.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    companion_desktop::run();
}
