// Прибирає консольне вікно у release-збірці на Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    lifeos_workspace_lib::run()
}
