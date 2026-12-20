# Tier list

Application Windows pour faire des tier lists d'images : on choisit un dossier, on glisse les images sur les lignes (S, A, B...), on exporte le résultat en PNG. Rust + Tauri 2, interface en HTML/CSS/JS.

## Utilisation

- Installer avec le [Launcher](https://github.com/Kymoa/launcher) (bouton **Installer**), ou télécharger `TierList.exe` dans les [versions](https://github.com/Kymoa/tierlist/releases).
- Choisir un dossier d'images : elles restent où elles sont, rien n'est copié.
- Le placement des images est mémorisé par l'application (stockage local de la fenêtre).
- Bouton **Télécharger le pack Yo-kai** : télécharge une fois un pack d'images dans le dossier de données de l'appli, puis l'ouvre.
- Export PNG : fenêtre « Enregistrer sous ».
- Besoin d'internet : le style (Bootstrap) et les icônes (Font Awesome) sont chargés depuis un CDN.

## Développement

```powershell
cargo build --release --manifest-path src-tauri/Cargo.toml
```

Pas de npm : l'interface est dans `src/` (fichiers statiques embarqués dans l'exe). Windows 11 (WebView2 déjà présent).

## Publication

Changer `version` dans `src-tauri/Cargo.toml` **et** `src-tauri/tauri.conf.json`, commit, puis `git tag vX.Y.Z` et `git push origin main vX.Y.Z`. GitHub Actions compile et publie `TierList.exe`.

## Crédits et licences

Interface web basée sur [SuperFola/TierListMaker](https://github.com/SuperFola/TierListMaker) (MIT, © 2021 Alexandre Plateau), voir `src/LICENSE`. Tauri 2 (MIT/Apache-2.0), rfd (MIT), Bootstrap 5 (MIT), Font Awesome Free (icônes CC BY 4.0, polices SIL OFL, code MIT).
