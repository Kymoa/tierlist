# Fabrique les packs d'images : un zip par dossier, et packs.json (la liste lue par l'appli).
#   powershell -ExecutionPolicy Bypass -File tools\packs.ps1 -Source <dossier> -Dest <dossier vide> [-Yokai <dossier>] [-Sauf <fichier>]
# Source : un sous-dossier par pack. Yokai : dossier du pack Yo-kai (noms codés « %C3%82 » acceptés).
# Sauf : fichier texte, une image à laisser de côté par ligne (« Dossier/image.png »).
# Les dossiers d'images sont seulement lus. Rien n'est envoyé en ligne.
param([Parameter(Mandatory)][string]$Source, [Parameter(Mandatory)][string]$Dest, [string]$Yokai, [string]$Sauf)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

# dossier -> identifiant et nom affiché ; un autre dossier garde son nom. L'identifiant ne doit plus changer une fois publié.
$special = @{ 'Yo-kai Watch' = @('yokai-boss', 'Yo-kai Watch : boss'); 'Pokemon' = @('pokemon', 'Pokémon'); 'Luigi Mansion' = @('luigi-mansion', "Luigi's Mansion") }
$exts = '.png', '.jpg', '.jpeg', '.jfif', '.webp', '.gif', '.bmp'

$skip = @{}
if ($Sauf) { Get-Content -LiteralPath $Sauf -Encoding UTF8 | Where-Object { $_ -match '/' } | ForEach-Object { $skip[$_.Trim()] = $false } }

function Test-Image([string]$path) {
    $b = New-Object byte[] 12
    $s = [IO.File]::OpenRead($path)
    try { $n = $s.Read($b, 0, 12) } finally { $s.Dispose() }
    if ($n -lt 12) { return $false }
    $h = [BitConverter]::ToString($b)
    return $h.StartsWith('89-50-4E-47') -or $h.StartsWith('FF-D8-FF') -or $h.StartsWith('47-49-46-38') -or $h.StartsWith('42-4D') -or ($h.StartsWith('52-49-46-46') -and $h.EndsWith('57-45-42-50'))
}

function New-Pack([string]$dir, [string]$id, [string]$name) {
    if ($id -cnotmatch '^[a-z0-9-]{1,40}$') { throw "Identifiant refusé : $id" }
    $seen = @{}
    $files = foreach ($f in Get-ChildItem -LiteralPath $dir -File) {
        $key = (Split-Path $dir -Leaf) + '/' + $f.Name
        if ($skip.ContainsKey($key)) { $skip[$key] = $true; continue }
        if ($exts -notcontains $f.Extension.ToLower()) { Write-Warning "$name : ignoré, pas une image : $($f.Name)"; continue }
        if (-not (Test-Image $f.FullName)) { Write-Warning "$name : ignoré, contenu qui n'est pas une image : $($f.Name)"; continue }
        $clean = [Uri]::UnescapeDataString($f.Name)
        if ($clean.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) { throw "$name : nom interdit : $clean" }
        if ($seen[$clean.ToLower()]) { throw "$name : deux images du même nom : $clean" }
        $seen[$clean.ToLower()] = $true
        [pscustomobject]@{ Name = $clean; Path = $f.FullName; Hash = (Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash }
    }
    $files = @($files | Sort-Object Name)
    if ($files.Count -eq 0) { Write-Warning "$name : aucune image, pack sauté"; return }
    $zip = Join-Path $Dest "$id.zip"
    $out = [IO.Compression.ZipFile]::Open($zip, 'Create', [Text.Encoding]::UTF8)
    try { foreach ($f in $files) { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($out, $f.Path, $f.Name) } } finally { $out.Dispose() }
    # la version dépend seulement des images : refaire un pack identique ne force aucun téléchargement
    $sha = [Security.Cryptography.SHA256]::Create()
    $text = ($files | ForEach-Object { "$($_.Name)|$($_.Hash)" }) -join "`n"
    $version = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($text))).Replace('-', '').Substring(0, 12).ToLower()
    [ordered]@{ id = $id; name = $name; images = $files.Count; size = (Get-Item -LiteralPath $zip).Length; version = $version }
}

$Dest = (New-Item -ItemType Directory -Force $Dest).FullName
if (Get-ChildItem -LiteralPath $Dest) { throw "Le dossier de sortie n'est pas vide : choisis-en un autre." }
$packs = @()
if ($Yokai) { $packs += New-Pack $Yokai 'yokai' 'Yo-kai' }
foreach ($d in Get-ChildItem -LiteralPath $Source -Directory | Sort-Object Name) {
    $id, $name = if ($special[$d.Name]) { $special[$d.Name] } else { $d.Name.ToLower().Replace(' ', '-'), $d.Name }
    $packs += New-Pack $d.FullName $id $name
}
$skip.Keys | Where-Object { -not $skip[$_] } | ForEach-Object { Write-Warning "À laisser de côté, mais introuvable : $_" }
$json = ConvertTo-Json -Depth 4 ([ordered]@{ format = 1; packs = @($packs | Where-Object { $_ }) })
[IO.File]::WriteAllText((Join-Path $Dest 'packs.json'), $json, (New-Object Text.UTF8Encoding $false))
$packs | ForEach-Object { '{0,-16} {1,5} images {2,8:N1} Mo  {3}' -f $_.id, $_.images, ($_.size / 1e6), $_.version }
