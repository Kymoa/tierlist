#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};

/// Packs d'images : une version GitHub à part (étiquette « packs »), avec `packs.json` et un `<id>.zip` par pack.
const PACKS_URL: &str = "https://github.com/Kymoa/tierlist/releases/download/packs/";
const INDEX_FILE: &str = "packs.json";
const MAX_INDEX_SIZE: u64 = 1_000_000;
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

// ------------------------------------------------------------------ packs d'images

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

/// L'identifiant d'un pack sert de nom de dossier et de fichier : lettres minuscules, chiffres et tirets seulement.
fn check_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty() && id.len() <= 40 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if ok { Ok(()) } else { Err("nom de pack refusé".into()) }
}

/// Vérifie qu'un fichier est un zip complet : commence par `PK` et a la taille annoncée (0 = taille inconnue).
fn check_zip(path: &Path, expected: u64) -> Result<(), String> {
    use std::io::Read;
    let size = fs::metadata(path).map_err(|e| format!("fichier téléchargé introuvable : {e}"))?.len();
    let mut head = [0u8; 2];
    let ok = fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"PK";
    if !ok || (expected > 0 && size != expected) {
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

/// Télécharge avec `curl.exe` (fourni par Windows), sans fenêtre. Abandonne si rien n'arrive pendant 30 s.
fn download(url: &str, to: &Path, extra: &[&str]) -> Result<(), String> {
    let mut cmd = Command::new("curl.exe");
    cmd.args(["-L", "--fail", "--silent", "--show-error", "--connect-timeout", "10", "--speed-limit", "1000", "--speed-time", "30"]);
    cmd.args(extra).arg("-o").arg(to).arg(url);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("curl.exe n'a pas pu être lancé : {e}"))?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr);
        return Err(format!("téléchargement impossible (internet ? pack plus en ligne ?) : {}", why.trim()));
    }
    Ok(())
}

#[derive(Clone, serde::Serialize)]
struct Step {
    id: String,
    text: String,
}

fn say(app: &AppHandle, id: &str, text: impl Into<String>) {
    let _ = app.emit("pack-progress", Step { id: id.into(), text: text.into() });
}

fn packs_url() -> String {
    std::env::var("TIERLIST_PACKS_URL").unwrap_or_else(|_| PACKS_URL.to_string())
}

fn read_trimmed(path: PathBuf) -> String {
    fs::read_to_string(path).map(|t| t.trim().to_string()).unwrap_or_default()
}

/// Un pack présent sur le disque.
#[derive(serde::Serialize)]
struct Installed {
    id: String,
    count: usize,
    /// Version notée à l'installation ; vide pour un pack Yo-kai installé avant la 0.3.0.
    version: String,
    /// Taille du zip, notée par les versions d'avant la 0.3.0 (0 sinon).
    old_size: u64,
}

fn installed(root: &Path, id: &str) -> Option<Installed> {
    let count = list_images(&root.join(id)).len();
    (count > 0).then(|| Installed {
        id: id.into(),
        count,
        version: read_trimmed(root.join(format!("{id}.version"))),
        old_size: read_trimmed(root.join(format!("{id}.size"))).parse().unwrap_or(0),
    })
}

/// Le pack installé est-il celui en ligne ? Une version en ligne inconnue ne force jamais un téléchargement.
fn up_to_date(have: &Installed, version: &str, size: u64) -> bool {
    version.is_empty() || have.version == version || (have.version.is_empty() && size > 0 && have.old_size == size)
}

/// Met `fresh` à la place de `dir` ; l'ancien dossier n'est effacé qu'une fois le nouveau en place.
fn swap_dir(fresh: &Path, dir: &Path) -> Result<(), String> {
    let old = dir.with_extension("old");
    let _ = fs::remove_dir_all(&old);
    let had = dir.exists();
    if had {
        fs::rename(dir, &old).map_err(|e| format!("remplacement impossible : {e}"))?;
    }
    if let Err(e) = fs::rename(fresh, dir) {
        if had {
            let _ = fs::rename(&old, dir);
        }
        return Err(format!("installation impossible : {e}"));
    }
    let _ = fs::remove_dir_all(&old);
    Ok(())
}

/// Télécharge et met en place un pack, sans toucher à l'ancien en cas d'échec.
fn fetch_pack(root: &Path, id: &str, version: &str, size: u64, say: impl Fn(String) + Sync) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| format!("création du dossier de données impossible : {e}"))?;
    let zip_path = root.join(format!("{id}.zip.part"));
    let tmp_dir = root.join(format!("{id}.tmp"));
    let _ = fs::remove_file(&zip_path);
    let _ = fs::remove_dir_all(&tmp_dir);
    let url = format!("{}{id}.zip", packs_url());
    let mo = |n: u64| format!("{:.1}", n as f64 / 1e6).replace('.', ",");
    let of = if size > 0 { format!(" / {}", mo(size)) } else { String::new() };

    say("Téléchargement…".into());
    let result = std::thread::scope(|s| {
        let job = s.spawn(|| download(&url, &zip_path, &[]));
        while !job.is_finished() {
            std::thread::sleep(std::time::Duration::from_millis(200));
            let got = fs::metadata(&zip_path).map(|m| m.len()).unwrap_or(0);
            say(format!("Téléchargement… {}{of} Mo", mo(got)));
        }
        job.join().unwrap_or_else(|_| Err("le téléchargement a planté".into()))
    });
    let result = result.and_then(|()| check_zip(&zip_path, size)).and_then(|()| {
        say("Décompression…".into());
        extract_zip(&zip_path, &tmp_dir, |done, total| say(format!("Décompression… {done} / {total}")))?;
        swap_dir(&tmp_dir, &root.join(id))
    });
    let _ = fs::remove_file(&zip_path);
    let _ = fs::remove_dir_all(&tmp_dir);
    result?;
    let _ = fs::write(root.join(format!("{id}.version")), version);
    let _ = fs::remove_file(root.join(format!("{id}.size")));
    Ok(())
}

#[derive(serde::Serialize)]
struct Packs {
    /// Contenu de `packs.json` (celui en ligne, sinon le dernier reçu, sinon vide).
    index: String,
    online: bool,
    installed: Vec<Installed>,
}

/// Liste des packs : ceux déjà sur le disque et ceux proposés en ligne (`online` faux : la dernière liste reçue, sans attendre).
#[tauri::command]
async fn packs_list(app: AppHandle, online: bool) -> Result<Packs, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = data_dir(&app)?;
        fs::create_dir_all(&root).map_err(|e| format!("création du dossier de données impossible : {e}"))?;
        let part = root.join("packs.json.part");
        let kept = root.join(INDEX_FILE);
        let online = online
            && download(&format!("{}{INDEX_FILE}", packs_url()), &part, &["--max-time", "20"]).is_ok()
            && fs::metadata(&part).is_ok_and(|m| m.len() <= MAX_INDEX_SIZE)
            && fs::read_to_string(&part).is_ok_and(|t| t.trim_start_matches('\u{feff}').trim_start().starts_with('{'))
            && fs::rename(&part, &kept).is_ok();
        let _ = fs::remove_file(&part);
        let mut found: Vec<Installed> = fs::read_dir(&root)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| check_id(n).is_ok())
            .filter_map(|n| installed(&root, &n))
            .collect();
        found.sort_by(|a, b| a.id.cmp(&b.id));
        let index = fs::read_to_string(&kept).unwrap_or_default().trim_start_matches('\u{feff}').to_string();
        Ok(Packs { index, online, installed: found })
    })
    .await
    .map_err(|e| format!("tâche interrompue : {e}"))?
}

#[derive(serde::Serialize)]
struct Ready {
    names: Vec<String>,
    /// Mise à jour ratée alors qu'un pack est déjà là : on l'ouvre quand même, en le disant.
    warning: String,
}

/// Télécharge le pack s'il manque ou s'il a changé, puis renvoie les noms de ses images.
#[tauri::command]
async fn pack_install(app: AppHandle, id: String, version: String, size: u64) -> Result<Ready, String> {
    check_id(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let root = data_dir(&app)?;
        let have = installed(&root, &id);
        let mut warning = String::new();
        if !have.as_ref().is_some_and(|h| up_to_date(h, &version, size)) {
            if let Err(e) = fetch_pack(&root, &id, &version, size, |t| say(&app, &id, t)) {
                if have.is_none() {
                    return Err(e);
                }
                warning = e;
            }
        }
        Ok(Ready { names: list_images(&root.join(&id)), warning })
    })
    .await
    .map_err(|e| format!("tâche interrompue : {e}"))?
}

/// Octets d'une image d'un pack (le nom ne doit pas contenir de chemin).
#[tauri::command]
fn pack_read(app: AppHandle, id: String, name: String) -> Result<Response, String> {
    check_id(&id)?;
    if name.contains(['/', '\\', ':']) || name.contains("..") || !is_image_name(&name) {
        return Err("nom d'image refusé".into());
    }
    let bytes = fs::read(data_dir(&app)?.join(&id).join(&name)).map_err(|e| format!("lecture impossible : {e}"))?;
    Ok(Response::new(bytes))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![save_png, packs_list, pack_install, pack_read])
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

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("tierlist-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn identifiants_de_pack() {
        for ok in ["yokai", "god-of-war", "pack2"] {
            assert!(check_id(ok).is_ok());
        }
        for bad in ["", "..", "a/b", "a\\b", "C:", "Zelda", "yokai.tmp", "é"] {
            assert!(check_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn zip_faux_ou_incomplet() {
        let d = temp("zip");
        let f = d.join("a.zip");
        fs::write(&f, b"<html>404</html>").unwrap();
        assert!(check_zip(&f, 0).is_err());
        fs::write(&f, b"PK1234").unwrap();
        assert!(check_zip(&f, 6).is_ok() && check_zip(&f, 0).is_ok());
        assert!(check_zip(&f, 7).is_err());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn pack_a_jour_ou_non() {
        let have = |version: &str, old_size| Installed { id: "x".into(), count: 1, version: version.into(), old_size };
        assert!(up_to_date(&have("a", 0), "a", 5));
        assert!(!up_to_date(&have("a", 0), "b", 5));
        assert!(up_to_date(&have("a", 0), "", 0)); // hors ligne : on garde
        assert!(up_to_date(&have("", 5), "b", 5)); // pack Yo-kai d'avant la 0.3.0, inchangé
        assert!(!up_to_date(&have("", 4), "b", 5));
        assert!(!up_to_date(&have("", 0), "b", 0));
    }

    #[test]
    fn remplacement_de_dossier() {
        let d = temp("swap");
        let (fresh, dir) = (d.join("p.tmp"), d.join("p"));
        for p in [&fresh, &dir] {
            fs::create_dir_all(p).unwrap();
        }
        fs::write(dir.join("vieux.png"), "1").unwrap();
        fs::write(fresh.join("neuf.png"), "2").unwrap();
        swap_dir(&fresh, &dir).unwrap();
        assert_eq!(list_images(&dir), ["neuf.png"]);
        // le nouveau dossier manque : l'ancien revient
        assert!(swap_dir(&d.join("absent"), &dir).is_err());
        assert_eq!(list_images(&dir), ["neuf.png"]);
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
        download(&format!("file:///{}", zip.to_string_lossy().replace('\\', "/").replace(' ', "%20")), &got, &[]).unwrap();
        check_zip(&got, fs::metadata(&zip).unwrap().len()).unwrap();
        let n = extract_zip(&got, &d.join("yokai"), |_, _| {}).unwrap();
        let names = list_images(&d.join("yokai"));
        assert_eq!(n, names.len());
        println!("{n} images ; accents : {:?}", names.iter().filter(|x| !x.is_ascii()).take(6).collect::<Vec<_>>());
        assert!(names.iter().any(|x| x == "Âmiral.png") && names.iter().any(|x| x.starts_with('Œ')));
        assert!(download("file:///inexistant.zip", &d.join("x.zip"), &[]).is_err());
        let _ = fs::remove_dir_all(&d);
    }
}
