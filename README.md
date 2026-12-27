# Tier list

Application Windows pour faire des tier lists d'images : on choisit un dossier, on glisse les images sur les lignes (S, A, B...), on exporte le résultat en PNG. Rust + Tauri 2, interface en HTML/CSS/JS.

## Utilisation

- Installer avec le [Launcher](https://github.com/Kymoa/launcher) (bouton **Installer**), ou télécharger `TierList.exe` dans les [versions](https://github.com/Kymoa/tierlist/releases).
- La page d'accueil montre toutes les tier lists. On en crée autant qu'on veut, avec un pack, un dossier d'images ou vides. Chacune garde ses lignes, ses places et ses images retirées ; on la renomme en cliquant sur son titre.
- Avec un dossier : les images restent où elles sont, rien n'est copié. Il faut rouvrir le dossier pour les revoir.
- **Packs d'images** : la liste vient d'internet. On en coche un ou plusieurs, ils sont téléchargés s'il le faut et leurs images vont dans la même tier list. On peut aussi ajouter un pack à une tier list commencée. Un pack téléchargé s'ouvre aussi sans internet.
- Tout est enregistré au fur et à mesure (stockage local de la fenêtre). Le classement d'avant la 0.3.0 est repris comme première tier list.
- Export PNG : fenêtre « Enregistrer sous ».
- Besoin d'internet : le style (Bootstrap) et les icônes (Font Awesome) sont chargés depuis un CDN.

## Développement

```powershell
cargo build --release --manifest-path src-tauri/Cargo.toml
```

Pas de npm : l'interface est dans `src/` (fichiers statiques embarqués dans l'exe). Windows 11 (WebView2 déjà présent).

## Publication

Changer `version` dans `src-tauri/Cargo.toml` **et** `src-tauri/tauri.conf.json`, commit, puis `git tag vX.Y.Z` et `git push origin main vX.Y.Z`. GitHub Actions compile et publie `TierList.exe`.

Les packs d'images sont à part, dans la version « packs » : un `<id>.zip` par pack et `packs.json`, la liste lue par l'appli. `tools/packs.ps1` les fabrique à partir de dossiers d'images. Cette version ne doit jamais être marquée « dernière version » (le launcher s'en sert).

## Crédits et licences

Interface web basée sur [SuperFola/TierListMaker](https://github.com/SuperFola/TierListMaker) (MIT, © 2021 Alexandre Plateau), voir `src/LICENSE`. Tauri 2 (MIT/Apache-2.0), rfd (MIT), Bootstrap 5 (MIT), Font Awesome Free (icônes CC BY 4.0, polices SIL OFL, code MIT).
