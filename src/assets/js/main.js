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

// ------------------------------------------------------------ packs d'images
// Les packs sont téléchargés et décompressés par l'application (Rust), dans son dossier de données.
// La liste vient de packs.json, en ligne : un nouveau pack ne demande pas de nouvelle version de l'appli.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
let packBusy = false;
let packs = [];

function packStatus(text, isError) {
    const p = document.getElementById('packStatus');
    p.hidden = !text;
    p.textContent = text || '';
    p.classList.toggle('pack-error', !!isError);
}

function megabytes(n) {
    return (n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: n < 1e7 ? 1 : 0 }) + ' Mo';
}

// Packs en ligne, puis ceux qui ne sont que sur le disque.
function mergePacks(res) {
    let online = [];
    try {
        online = JSON.parse(res.index).packs.filter((p) => /^[a-z0-9-]{1,40}$/.test(p.id));
    } catch (e) { /* pas encore de liste : seulement les packs déjà là */ }
    const here = new Map(res.installed.map((p) => [p.id, p]));
    const all = online.map((p) => ({ id: p.id, name: String(p.name || p.id), images: Number(p.images) || 0, size: Number(p.size) || 0, version: String(p.version || ''), here: here.get(p.id) }));
    const known = new Set(all.map((p) => p.id));
    res.installed.filter((p) => !known.has(p.id)).forEach((p) => all.push({ id: p.id, name: p.id === 'yokai' ? 'Yo-kai' : p.id, images: p.count, size: 0, version: '', here: p }));
    return all;
}

// Même règle que up_to_date (main.rs).
function packIsCurrent(p) {
    return !p.version || p.here.version === p.version || (!p.here.version && p.size > 0 && p.here.old_size === p.size);
}

function packRow(p) {
    const li = document.createElement('li');
    const text = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = p.name;
    const info = document.createElement('span');
    const count = p.images + (p.images > 1 ? ' images' : ' image');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.disabled = packBusy;
    if (!p.here) {
        btn.textContent = 'Télécharger';
        info.textContent = count + ' · ' + megabytes(p.size);
    } else if (packIsCurrent(p)) {
        btn.textContent = 'Ouvrir';
        info.textContent = count;
    } else {
        btn.textContent = 'Mettre à jour';
        info.textContent = p.here.count + ' → ' + count;
    }
    btn.className = 'btn btn-quiet';
    btn.setAttribute('aria-label', btn.textContent + ' le pack ' + p.name);
    btn.addEventListener('click', () => loadPack(p));
    text.append(name, info);
    li.append(text, btn);
    return li;
}

function renderPacks() {
    document.getElementById('packList').replaceChildren(...packs.map(packRow));
}

async function showPacks() {
    try {
        const res = await window.__TAURI__.core.invoke('packs_list');
        packs = mergePacks(res);
        renderPacks();
        if (res.online) {
            packStatus('');
        } else {
            packStatus(packs.length ? 'Liste en ligne injoignable : les packs déjà téléchargés marchent quand même.' : 'Packs introuvables : vérifie ta connexion, puis relance l\'appli.', !packs.length);
        }
    } catch (e) {
        packStatus('Packs : ' + e, true);
    }
}

async function loadPack(p) {
    if (packBusy) {
        return;
    }
    const tauri = window.__TAURI__;
    const what = 'Ouvrir le pack « ' + p.name + ' »';
    const prefix = p.id + '/';
    packBusy = true;
    renderPacks();
    let unlisten = () => {};
    let message = '';
    let failed = false;
    try {
        // on demande avant le téléchargement pour les images d'un autre dossier (pour un nom seul, il faut la liste du pack)
        const agreed = new Set();
        if (!(await confirmLoss((k) => k.startsWith(prefix) || !k.includes('/'), what, agreed))) {
            return;
        }
        unlisten = await tauri.event.listen('pack-progress', (ev) => ev.payload.id === p.id && packStatus(p.name + ' : ' + ev.payload.text));
        packStatus(p.name + ' : ouverture…');
        const { names, warning } = await tauri.core.invoke('pack_install', { id: p.id, version: p.version, size: p.size });
        if (!warning) {
            p.here = { id: p.id, count: names.length, version: p.version || (p.here ? p.here.version : ''), old_size: p.size };
        }
        const files = new Array(names.length);
        let done = 0;
        let next = 0;
        const worker = async () => {
            while (next < names.length) {
                const i = next++;
                const name = names[i];
                const bytes = await tauri.core.invoke('pack_read', { id: p.id, name });
                const ext = name.split('.').pop().toLowerCase();
                const file = new File([bytes], name, { type: MIME[ext] || '' });
                Object.defineProperty(file, 'webkitRelativePath', { value: prefix + name });
                files[i] = file;
                done++;
                if (done % 25 === 0 || done === names.length) {
                    packStatus(p.name + ' : chargement des images… ' + done + ' / ' + names.length);
                }
            }
        };
        await Promise.all(Array.from({ length: 8 }, worker));
        // nouvelle question seulement s'il reste une perte pas encore acceptée (image absente du pack, ou classée pendant le chargement)
        const keys = new Set(files.map((f) => f.webkitRelativePath));
        if (await confirmLoss(keptBy(keys), what, agreed)) {
            loadFolder(files);
            message = p.name + ' : ' + names.length + ' images chargées.';
        } else {
            message = 'Ouverture annulée : le classement est gardé.';
        }
        if (warning) {
            message += ' La mise à jour du pack a échoué, l\'ancien est utilisé : ' + warning;
            failed = true;
        }
    } catch (e) {
        message = p.name + ' : ' + e;
        failed = true;
    } finally {
        unlisten();
        packBusy = false;
        renderPacks();
        packStatus(message, failed);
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
        document.getElementById('restoreStatus').hidden = false;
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
        document.getElementById('packsPanel').hidden = false;
        showPacks();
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
