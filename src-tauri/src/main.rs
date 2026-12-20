#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::ipc::{InvokeBody, Request};

/// Enregistre le PNG exporté : ouvre « Enregistrer sous » et écrit les octets reçus.
/// Renvoie le chemin choisi, ou une chaîne vide si l'utilisateur annule.
#[tauri::command]
fn save_png(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("données d'image absentes".into());
    };
    let Some(path) = rfd::FileDialog::new().set_file_name("tierlist.png").add_filter("Image PNG", &["png"]).save_file() else {
        return Ok(String::new());
    };
    std::fs::write(&path, bytes).map_err(|e| format!("écriture impossible : {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![save_png])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'application");
}
