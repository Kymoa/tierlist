#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};

/// Pack d'images Yo-kai : asset de la dernière version publiée sur GitHub.
const PACK_URL: &str = "https://github.com/Kymoa/tierlist/releases/latest/download/yokai-pack.zip";
const PACK_DIR: &str = "yokai";
const MIN_ZIP_SIZE: u64 = 1_000_000;
const IMAGE_EXTS: [&str; 7] = ["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp"];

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

// ------------------------------------------------------------------ pack Yo-kai

/// Dossier de données de l'appli (jamais le dossier de l'utilisateur ni le Bureau).
/// `TIERLIST_DATA_DIR` ne sert qu'aux essais, pour ne pas toucher au vrai profil.
fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(d) = std::env::var_os("TIERLIST_DATA_DIR") {
        return Ok(PathBuf::from(d));
    }
    app.path().app_data_dir().map_err(|e| format!("dossier de données introuvable : {e}"))
}

fn is_image_name(name: &str) -> bool {
    Path::new(name).extension().and_then(|e| e.to_str()).is_some_and(|e| IMAGE_EXTS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Images d'un dossier, triées par nom.
fn list_images(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| is_image_name(n))
        .collect();
    names.sort();
    names
}

/// Vérifie qu'un fichier ressemble à un vrai zip : commence par `PK`, plus de 1 Mo.
fn check_zip(path: &Path) -> Result<(), String> {
    use std::io::Read;
    let size = fs::metadata(path).map_err(|e| format!("fichier téléchargé introuvable : {e}"))?.len();
    let mut head = [0u8; 2];
    let ok = fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"PK";
    if !ok || size < MIN_ZIP_SIZE {
        return Err("le fichier téléchargé n'est pas un pack valide (vérifie ta connexion et réessaie)".into());
    }
    Ok(())
}

/// Décompresse les images du zip (noms à plat, rien d'autre) dans `dest`.
fn extract_zip(zip_path: &Path, dest: &Path, mut progress: impl FnMut(usize, usize)) -> Result<usize, String> {
    let file = fs::File::open(zip_path).map_err(|e| format!("lecture impossible : {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("zip invalide : {e}"))?;
    fs::create_dir_all(dest).map_err(|e| format!("création du dossier impossible : {e}"))?;
    let total = archive.len();
    let mut count = 0;
    for i in 0..total {
        let mut entry = archive.by_index(i).map_err(|e| format!("zip invalide : {e}"))?;
        // enclosed_name écarte les chemins dangereux (.. ou absolus) ; on garde seulement le nom
        let Some(name) = entry.enclosed_name().and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned())) else {
            continue;
        };
        if entry.is_dir() || !is_image_name(&name) {
            continue;
        }
        let mut out = fs::File::create(dest.join(&name)).map_err(|e| format!("écriture impossible : {e}"))?;
        io::copy(&mut entry, &mut out).map_err(|e| format!("décompression impossible : {e}"))?;
        count += 1;
        if count % 20 == 0 {
            progress(i + 1, total);
        }
    }
    if count == 0 {
        return Err("le pack ne contient aucune image".into());
    }
    Ok(count)
}

/// Télécharge avec `curl.exe` (fourni par Windows), sans fenêtre.
fn download(url: &str, to: &Path) -> Result<(), String> {
    let mut cmd = Command::new("curl.exe");
    cmd.args(["-L", "--fail", "--silent", "--show-error", "--connect-timeout", "20", "-o"]).arg(to).arg(url);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("curl.exe n'a pas pu être lancé : {e}"))?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr);
        return Err(format!("téléchargement impossible (internet ? pack pas encore publié ?) : {}", why.trim()));
    }
    Ok(())
}

/// Taille du zip en ligne (requête d'un seul octet, redirections suivies), si joignable.
fn remote_size(url: &str) -> Option<u64> {
    let mut cmd = Command::new("curl.exe");
    cmd.args(["-L", "--silent", "--connect-timeout", "10", "--max-time", "20", "-r", "0-0", "-D", "-", "-o", "NUL"]).arg(url);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().ok()?;
    parse_total_size(&String::from_utf8_lossy(&out.stdout))
}

/// Dernier `Content-Range: bytes 0-0/TOTAL` d'un texte d'en-têtes HTTP.
fn parse_total_size(headers: &str) -> Option<u64> {
    headers
        .lines()
        .filter_map(|l| {
            let (name, value) = l.split_once(':')?;
            name.trim().eq_ignore_ascii_case("content-range").then(|| value.rsplit('/').next()?.trim().parse::<u64>().ok())?
        })
        .next_back()
}

#[derive(Clone, serde::Serialize)]
struct Step {
    text: String,
}

fn say(app: &AppHandle, text: impl Into<String>) {
    let _ = app.emit("pack-progress", Step { text: text.into() });
}

/// Télécharge et installe le pack s'il manque. Renvoie le nombre d'images.
fn install_pack(app: &AppHandle) -> Result<usize, String> {
    let root = data_dir(app)?;
    let dir = root.join(PACK_DIR);
    let ready = list_images(&dir).len();
    let url = std::env::var("TIERLIST_PACK_URL").unwrap_or_else(|_| PACK_URL.to_string());
    let size_file = root.join("yokai.size");
    let mut update = false;
    if ready > 0 {
        // Pack déjà là : on ne le retélécharge que si celui en ligne a changé (taille différente).
        let known: Option<u64> = fs::read_to_string(&size_file).ok().and_then(|t| t.trim().parse().ok());
        match remote_size(&url) {
            Some(online) if Some(online) != known => update = true,
            _ => return Ok(ready),
        }
        say(app, "Nouveau pack disponible, mise à jour…");
    }
    fs::create_dir_all(&root).map_err(|e| format!("création du dossier de données impossible : {e}"))?;
    let zip_path = root.join("yokai-pack.zip.part");
    let tmp_dir = root.join("yokai.tmp");
    let _ = fs::remove_file(&zip_path);
    let _ = fs::remove_dir_all(&tmp_dir);

    say(app, "Téléchargement du pack… 0 Mo");
    let result = std::thread::scope(|s| {
        let job = s.spawn(|| download(&url, &zip_path));
        while !job.is_finished() {
            std::thread::sleep(std::time::Duration::from_millis(300));
            let mo = fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0) / 1_000_000;
            say(app, format!("Téléchargement du pack… {mo} Mo"));
        }
        job.join().unwrap_or_else(|_| Err("le téléchargement a planté".into()))
    });
    let result = result.and_then(|()| check_zip(&zip_path)).and_then(|()| {
        say(app, "Décompression du pack…");
        extract_zip(&zip_path, &tmp_dir, |done, total| say(app, format!("Décompression du pack… {done} / {total}")))
    });
    let zip_size = fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0);
    let _ = fs::remove_file(&zip_path);
    match result {
        Ok(count) => {
            let _ = fs::remove_dir_all(&dir);
            fs::rename(&tmp_dir, &dir).map_err(|e| format!("installation impossible : {e}"))?;
            let _ = fs::write(&size_file, zip_size.to_string());
            Ok(count)
        }
        Err(e) => {
            let _ = fs::remove_dir_all(&tmp_dir);
            // une mise à jour qui échoue ne casse pas le pack déjà installé
            if update {
                return Ok(ready);
            }
            Err(e)
        }
    }
}

/// Le pack est-il déjà là ? (nombre d'images, 0 sinon)
#[tauri::command]
fn pack_count(app: AppHandle) -> Result<usize, String> {
    Ok(list_images(&data_dir(&app)?.join(PACK_DIR)).len())
}

/// Télécharge le pack si besoin, puis renvoie les noms des images.
#[tauri::command]
async fn pack_install(app: AppHandle) -> Result<Vec<String>, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        install_pack(&handle)?;
        Ok(list_images(&data_dir(&handle)?.join(PACK_DIR)))
    })
    .await
    .map_err(|e| format!("tâche interrompue : {e}"))?
}

/// Octets d'une image du pack (le nom ne doit pas contenir de chemin).
#[tauri::command]
fn pack_read(app: AppHandle, name: String) -> Result<Response, String> {
    if name.contains(['/', '\\']) || name.contains("..") || !is_image_name(&name) {
        return Err("nom d'image refusé".into());
    }
    let bytes = fs::read(data_dir(&app)?.join(PACK_DIR).join(&name)).map_err(|e| format!("lecture impossible : {e}"))?;
    Ok(Response::new(bytes))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![save_png, pack_count, pack_install, pack_read])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noms_d_images() {
        assert!(is_image_name("Âmiral.png"));
        assert!(is_image_name("x.JPG"));
        assert!(!is_image_name("notes.txt"));
        assert!(!is_image_name("png"));
    }

    #[test]
    fn taille_en_ligne() {
        let h = "HTTP/2 302\r\nlocation: x\r\n\r\nHTTP/2 206\r\nContent-Range: bytes 0-0/78761406\r\n\r\n";
        assert_eq!(parse_total_size(h), Some(78_761_406));
        assert_eq!(parse_total_size("HTTP/2 404\r\n"), None);
    }

    #[test]
    fn zip_trop_petit_ou_faux() {
        let d = std::env::temp_dir().join(format!("tierlist-test-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        let f = d.join("a.zip");
        fs::write(&f, b"<html>404</html>").unwrap();
        assert!(check_zip(&f).is_err());
        fs::write(&f, vec![b'x'; 2_000_000]).unwrap();
        assert!(check_zip(&f).is_err());
        let _ = fs::remove_dir_all(&d);
    }

    /// Essai réel avec le vrai pack : `TIERLIST_TEST_ZIP=chemin cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn vrai_pack() {
        let zip = PathBuf::from(std::env::var("TIERLIST_TEST_ZIP").unwrap());
        let d = std::env::temp_dir().join(format!("tierlist-pack-{}", std::process::id()));
        let got = d.join("dl.zip");
        fs::create_dir_all(&d).unwrap();
        // téléchargement par curl.exe depuis une URL file:// (même chemin de code que https)
        download(&format!("file:///{}", zip.to_string_lossy().replace('\\', "/").replace(' ', "%20")), &got).unwrap();
        check_zip(&got).unwrap();
        let n = extract_zip(&got, &d.join("yokai"), |_, _| {}).unwrap();
        let names = list_images(&d.join("yokai"));
        assert_eq!(n, names.len());
        println!("{n} images ; accents : {:?}", names.iter().filter(|x| !x.is_ascii()).take(6).collect::<Vec<_>>());
        assert!(names.iter().any(|x| x == "Âmiral.png") && names.iter().any(|x| x.starts_with('Œ')));
        assert!(download("file:///inexistant.zip", &d.join("x.zip")).is_err());
        let _ = fs::remove_dir_all(&d);
    }
}
