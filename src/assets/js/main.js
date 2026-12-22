const STORE_KEY = 'tiermaker-state-v1';
let restoring = false;

// ---------------------------------------------------------------- sauvegarde
function keyOf(img) {
    return img.dataset.key;
}

// Images d'une ligne : celles affichées, plus celles « en attente » (mémorisées dans tr.dataset.keys,
// mais dont le fichier n'est affiché nulle part), remises à leur place dans l'ordre.
function rowKeys(tr) {
    const shown = new Set(toArray(document.querySelectorAll('img.tlm-img')).map(keyOf));
    const keys = toArray(tr.children[1].querySelectorAll('img')).map(keyOf);
    let at = 0;
    JSON.parse(tr.dataset.keys || '[]').forEach((k) => {
        const i = keys.indexOf(k);
        if (i >= 0) {
            at = i + 1;
        } else if (!shown.has(k) && !removed.has(k)) {
            keys.splice(at++, 0, k);
        }
    });
    return keys;
}

function savedRows() {
    return toArray(document.querySelectorAll('#tableBody tr')).map(rowKeys);
}

// Liste « Double-clic » : une entrée par ligne, on garde la ligne choisie si elle existe encore.
function refreshActiveTier() {
    const select = document.getElementById('activeTier');
    if (!select) {
        return;
    }
    const before = select.value;
    select.innerHTML = '';
    toArray(document.querySelectorAll('#tableBody tr')).forEach((tr) => {
        const option = document.createElement('option');
        option.value = tr.id;
        option.textContent = tr.children[0].innerText.trim() || 'Ligne';
        select.appendChild(option);
    });
    if (before && document.getElementById(before)) {
        select.value = before;
    }
    document.querySelectorAll('#tableBody th').forEach((th) => th.classList.toggle('tlm-active', th.parentElement.id === select.value));
}

function saveState() {
    refreshActiveTier();
    if (restoring) {
        return;
    }
    const trs = toArray(document.querySelectorAll('#tableBody tr'));
    const keysByRow = savedRows();
    const rows = trs.map((tr, i) => ({
        name: tr.children[0].innerText,
        color: tr.children[0].style.backgroundColor || '',
        keys: keysByRow[i],
    }));
    // une image déclassée ou retirée est ainsi oubliée par son ancienne ligne
    trs.forEach((tr, i) => (tr.dataset.keys = JSON.stringify(keysByRow[i])));
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ rows }));
    } catch (e) { /* stockage plein ou interdit : on continue sans sauvegarde */ }
}

function readState() {
    try {
        return JSON.parse(localStorage.getItem(STORE_KEY)) || null;
    } catch (e) {
        return null;
    }
}

function applyRowSettings(state) {
    if (!state || !state.rows || state.rows.length === 0) {
        generateTable();
        return;
    }
    state.rows.forEach((r) => {
        const row = addRow(r.name, r.color);
        row.dataset.keys = JSON.stringify(r.keys || []);
    });
}

function baseName(key) {
    return key.slice(key.lastIndexOf('/') + 1);
}

// Un classement fait avec « Ajouter des images » ne connaît que le nom du fichier : il se retrouve dans « dossier/nom ».
// Pas l'inverse : un fichier isolé « 1.png » ne prend jamais la place de « dossier/1.png » (peut-être une autre image).
function sameName(waiting, incoming) {
    return !waiting.includes('/') && incoming.includes('/') && baseName(incoming) === waiting;
}

// Après un ajout d'images : `keysByRow` = savedRows() lu AVANT l'ajout, `added` = les nouvelles images.
// `replace` : les images reprennent leur ligne enregistrée (sinon l'utilisateur a choisi la ligne lui-même).
function placeAdded(keysByRow, added, replace) {
    const fresh = new Map();
    added.forEach((img) => fresh.has(keyOf(img)) || fresh.set(keyOf(img), img));
    const shown = new Set(toArray(document.querySelectorAll('img.tlm-img')).filter((img) => !added.includes(img)).map(keyOf));
    const all = new Set(keysByRow.flat());
    let waiting = keysByRow.flat().filter((k) => !shown.has(k) && !fresh.has(k));
    fresh.forEach((img, key) => {
        if (all.has(key)) {
            return;
        }
        const found = waiting.filter((k) => sameName(k, key));
        if (found.length === 1) { // plusieurs candidats : on ne devine pas
            const keys = keysByRow.find((row) => row.includes(found[0]));
            keys[keys.indexOf(found[0])] = key;
            waiting = waiting.filter((k) => k !== found[0]);
        }
    });
    toArray(document.querySelectorAll('#tableBody tr')).forEach((tr, i) => {
        tr.dataset.keys = JSON.stringify(keysByRow[i]);
        if (!replace) {
            return;
        }
        const inRow = new Map(toArray(tr.children[1].querySelectorAll('img')).map((img) => [keyOf(img), img]));
        keysByRow[i].forEach((k) => {
            const img = inRow.get(k) || fresh.get(k);
            if (img) {
                tr.children[1].appendChild(img);
                fresh.delete(k);
            }
        });
    });
}

// ------------------------------------------------- images retirées (Maj + clic)
const REMOVED_KEY = 'tiermaker-removed-v1';
let removed = new Set();
try {
    removed = new Set(JSON.parse(localStorage.getItem(REMOVED_KEY)) || []);
} catch (e) { /* rien de mémorisé */ }

function saveRemoved() {
    try {
        localStorage.setItem(REMOVED_KEY, JSON.stringify([...removed]));
    } catch (e) { /* stockage plein ou interdit */ }
    const btn = document.getElementById('btn-restore');
    if (btn) {
        btn.hidden = removed.size === 0;
        btn.textContent = 'Remettre les images retirées (' + removed.size + ')';
    }
}

function removeKey(key) {
    removed.add(key);
    saveRemoved();
}

// ----------------------------------------------------------- chargement
function addFiles(fileList, zone) {
    const files = toArray(fileList).filter(isImage).filter((f) => !removed.has(f.webkitRelativePath || f.name)).sort(byName);
    const known = new Set(toArray(document.querySelectorAll('img.tlm-img')).map(keyOf));
    const added = [];
    const frag = document.createDocumentFragment();
    files.forEach((f) => {
        if (known.has(f.webkitRelativePath || f.name)) {
            return;
        }
        loadImageAndAddToDOM(f, false, (el) => {
            frag.appendChild(el);
            added.push(el);
        });
    });
    zone.appendChild(frag);
    return added;
}

function loadFolder(fileList) {
    restoring = true;
    const keysByRow = savedRows();
    // on repart d'une liste propre : les anciennes images sont libérées
    document.querySelectorAll('img.tlm-img').forEach((img) => URL.revokeObjectURL(img.src));
    document.getElementById('pool').innerHTML = '';
    document.querySelectorAll('#tableBody td.tlm-zone').forEach((z) => (z.innerHTML = ''));
    placeAdded(keysByRow, addFiles(fileList, document.getElementById('pool')), true);
    // ce qui n'est pas revenu est effacé pour de bon (l'utilisateur a été prévenu)
    document.querySelectorAll('#tableBody tr').forEach((tr) => (tr.dataset.keys = '[]'));
    restoring = false;
    refreshPoolCount();
}

// ------------------------------------------ confirmation avant d'effacer
// Clés des images classées, affichées ou en attente.
function placedKeys() {
    return [...new Set(savedRows().flat())];
}

// Une image classée survit-elle à l'ouverture de ces fichiers (clés « dossier/nom ») ?
function keptBy(keys) {
    // même règle que placeAdded : un fichier retiré, ou qui a déjà sa propre place, ne reprend pas celle d'un nom seul
    const placed = new Set(placedKeys());
    const names = new Set([...keys].filter((k) => !placed.has(k) && !removed.has(k)).map(baseName));
    return (k) => keys.has(k) || (!k.includes('/') && names.has(k));
}

// Demande avant de perdre des images classées : `isKept` dit si une clé survivra à l'ouverture,
// `agreed` contient les clés dont la perte est déjà acceptée. Renvoie false si l'utilisateur annule.
async function confirmLoss(isKept, what, agreed = new Set()) {
    const dialog = document.getElementById('replaceDialog');
    while (dialog.open) {
        await new Promise((done) => dialog.addEventListener('close', done, { once: true }));
    }
    const placed = placedKeys().filter((k) => !removed.has(k));
    const lost = placed.filter((k) => !isKept(k) && !agreed.has(k));
    if (lost.length === 0) {
        return true;
    }
    document.getElementById('replaceText').textContent = lost.length === placed.length
        ? what + ' va effacer le classement en cours (' + placed.length + ' image(s) classée(s)).'
        : what + ' va retirer du classement ' + lost.length + ' image(s) sur ' + placed.length + ' : elles n\'y sont pas.';
    dialog.returnValue = ''; // sinon Échap garderait la réponse précédente
    dialog.showModal();
    await new Promise((done) => dialog.addEventListener('close', done, { once: true }));
    if (dialog.returnValue !== 'continue') {
        return false;
    }
    lost.forEach((k) => agreed.add(k));
    return true;
}

async function openFolder(files) {
    const keys = new Set(files.filter(isImage).map((f) => f.webkitRelativePath || f.name));
    const what = keys.size === 0 ? 'Ouvrir ce dossier sans image' : 'Ouvrir ce dossier';
    if (await confirmLoss(keptBy(keys), what)) {
        loadFolder(files);
    }
}

// ------------------------------------------------------------ pack Yo-kai
// Le pack est téléchargé et décompressé par l'application (Rust), dans son dossier de données.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };

function packStatus(text, isError) {
    const p = document.getElementById('packStatus');
    p.hidden = !text;
    p.textContent = text || '';
    p.classList.toggle('pack-error', !!isError);
}

async function loadYokaiPack() {
    const tauri = window.__TAURI__;
    if (!tauri || !tauri.core) {
        return;
    }
    const btn = document.getElementById('btn-yokai');
    btn.disabled = true;
    // on demande avant le téléchargement pour les images d'un autre dossier (pour un nom seul, il faut la liste du pack)
    const agreed = new Set();
    if (!(await confirmLoss((k) => k.startsWith('yokai/') || !k.includes('/'), 'Ouvrir le pack Yo-kai', agreed))) {
        btn.disabled = false;
        return;
    }
    const unlisten = await tauri.event.listen('pack-progress', (ev) => packStatus(ev.payload.text));
    try {
        const count = await tauri.core.invoke('pack_count');
        packStatus(count > 0 ? 'Ouverture du pack…' : 'Téléchargement du pack…');
        const names = await tauri.core.invoke('pack_install');
        const files = new Array(names.length);
        let done = 0;
        let next = 0;
        const worker = async () => {
            while (next < names.length) {
                const i = next++;
                const name = names[i];
                const bytes = await tauri.core.invoke('pack_read', { name });
                const ext = name.split('.').pop().toLowerCase();
                const file = new File([bytes], name, { type: MIME[ext] || '' });
                Object.defineProperty(file, 'webkitRelativePath', { value: 'yokai/' + name });
                files[i] = file;
                done++;
                if (done % 25 === 0 || done === names.length) {
                    packStatus('Chargement des images… ' + done + ' / ' + names.length);
                }
            }
        };
        await Promise.all(Array.from({ length: 8 }, worker));
        // nouvelle question seulement s'il reste une perte pas encore acceptée (image absente du pack, ou classée pendant le chargement)
        const keys = new Set(files.map((f) => f.webkitRelativePath));
        if (await confirmLoss(keptBy(keys), 'Ouvrir le pack Yo-kai', agreed)) {
            loadFolder(files);
            packStatus(names.length + ' images du pack Yo-kai chargées.');
        } else {
            packStatus('Ouverture du pack annulée : le classement est gardé.');
        }
    } catch (e) {
        packStatus('Pack Yo-kai : ' + e, true);
    } finally {
        unlisten();
        btn.disabled = false;
    }
}

function resetAll() {
    const hidden = placedKeys().length - document.querySelectorAll('#tableBody img').length;
    const extra = hidden > 0 ? ' ' + hidden + ' image(s) classée(s) pas encore affichée(s) seront aussi oubliées.' : '';
    if (!confirm('Remettre toutes les images dans les non classés ?' + extra)) {
        return;
    }
    document.querySelectorAll('#tableBody tr').forEach((tr) => (tr.dataset.keys = '[]'));
    const pool = document.getElementById('pool');
    document.querySelectorAll('#tableBody img').forEach((img) => pool.appendChild(img));
    refreshPoolCount();
}

function filterPool(text) {
    const q = text.trim().toLowerCase();
    document.querySelectorAll('#pool img').forEach((img) => {
        img.classList.toggle('tlm-hidden', q !== '' && !img.alt.toLowerCase().includes(q));
    });
}

document.onreadystatechange = () => {
    if (document.readyState !== 'complete') {
        return;
    }

    restoring = true;
    applyRowSettings(readState());
    restoring = false;

    document.getElementById('btn-restore').addEventListener('click', () => {
        removed.clear();
        saveRemoved();
        packStatus('Images remises : rouvre ton dossier ou le pack pour les revoir.');
    });
    saveRemoved();
    document.getElementById('activeTier').addEventListener('change', refreshActiveTier);
    refreshActiveTier();
    document.getElementById('btn-addrow').addEventListener('click', () => {
        const row = addRow();
        refreshPoolCount();
        row.scrollIntoView({ block: 'nearest' });
    });

    attachDropZone(document.getElementById('pool'));

    document.getElementById('btn-export').addEventListener('click', export2image);
    document.getElementById('btn-reset').addEventListener('click', resetAll);
    document.getElementById('btn-folder').addEventListener('click', () => document.getElementById('folderInput').click());
    document.getElementById('btn-files').addEventListener('click', () => document.getElementById('filesInput').click());
    document.getElementById('folderInput').addEventListener('change', (ev) => {
        const files = toArray(ev.target.files); // copie : la liste est vidée à la ligne suivante
        ev.target.value = '';
        openFolder(files);
    });
    document.getElementById('filesInput').addEventListener('change', (ev) => {
        const keysByRow = savedRows();
        placeAdded(keysByRow, addFiles(ev.target.files, document.getElementById('pool')), true);
        ev.target.value = '';
        refreshPoolCount();
    });
    if (window.__TAURI__ && window.__TAURI__.core) {
        const yokai = document.getElementById('btn-yokai');
        yokai.hidden = false;
        yokai.addEventListener('click', loadYokaiPack);
    }
    document.getElementById('poolSearch').addEventListener('input', (ev) => filterPool(ev.target.value));

    // lâcher des images n'importe où sur la page : elles vont dans les non classés
    ['dragover', 'drop'].forEach((n) => window.addEventListener(n, (ev) => {
        if (ev.dataTransfer && toArray(ev.dataTransfer.types).includes('Files')) {
            ev.preventDefault();
        }
    }));

    new bootstrap.Modal(document.getElementById('addContentModal'));
    document.getElementById('addContentModalSaveBtn').addEventListener('click', saveModal);
    refreshPoolCount();
};
