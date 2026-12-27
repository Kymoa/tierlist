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
    if (restoring || !current) {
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
    current.rows = rows;
    const shown = document.querySelectorAll('img.tlm-img').length;
    if (shown > 0) {
        current.total = document.querySelectorAll('#pool img').length + placedKeys().length;
    }
    persistLists();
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
let removed = new Set(); // celles de la tier list ouverte

function saveRemoved() {
    if (current) {
        current.removed = [...removed];
        persistLists();
    }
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

// `erase` : les places des images absentes sont oubliées (dossier choisi). Sinon elles restent en attente (pack).
function loadFolder(fileList, erase) {
    restoring = true;
    const keysByRow = savedRows();
    // on repart d'une liste propre : les anciennes images sont libérées
    document.querySelectorAll('img.tlm-img').forEach((img) => URL.revokeObjectURL(img.src));
    document.getElementById('pool').innerHTML = '';
    document.querySelectorAll('#tableBody td.tlm-zone').forEach((z) => (z.innerHTML = ''));
    placeAdded(keysByRow, addFiles(fileList, document.getElementById('pool')), true);
    if (erase) { // l'utilisateur a été prévenu
        document.querySelectorAll('#tableBody tr').forEach((tr) => (tr.dataset.keys = '[]'));
    }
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

// Pose une question dans la page (<dialog> du navigateur : marche sans internet). Renvoie true si l'utilisateur accepte.
async function ask(title, text, yes) {
    const dialog = document.getElementById('askDialog');
    if (dialog.open) {
        return false;
    }
    document.getElementById('askTitle').textContent = title;
    document.getElementById('askText').textContent = text;
    document.getElementById('askYes').textContent = yes;
    dialog.returnValue = ''; // sinon Échap garderait la réponse précédente
    dialog.showModal();
    await new Promise((done) => dialog.addEventListener('close', done, { once: true }));
    return dialog.returnValue === 'continue';
}

function folderName(files) {
    const path = files.length ? files[0].webkitRelativePath || '' : '';
    return path.includes('/') ? path.slice(0, path.indexOf('/')) : '';
}

// Dossier choisi dans la tier list ouverte. On demande avant de perdre des images classées.
async function openFolder(files) {
    const list = current;
    const keys = new Set(files.filter(isImage).map((f) => f.webkitRelativePath || f.name));
    if (keys.size === 0) {
        editStatus('Ce dossier ne contient aucune image.', true);
        return;
    }
    const kept = keptBy(keys);
    const placed = placedKeys().filter((k) => !removed.has(k));
    const lost = placed.filter((k) => !kept(k)).length;
    const text = lost === placed.length
        ? 'Ouvrir ce dossier va effacer le classement en cours (' + placed.length + ' image(s) classée(s)). Pour le garder, crée une nouvelle tier list depuis l\'accueil.'
        : 'Ouvrir ce dossier va retirer du classement ' + lost + ' image(s) sur ' + placed.length + ' : elles n\'y sont pas.';
    if (lost > 0 && !(await ask('Effacer le classement ?', text, 'Continuer'))) {
        return;
    }
    if (current !== list) {
        return;
    }
    editStatus('');
    current.source = { type: 'folder', name: folderName(files) || 'images' };
    loadFolder(files, true);
    refreshSource();
    refreshPackButtons();
}

// Accueil : une nouvelle tier list avec les images d'un dossier.
function newFromFolder(files) {
    if (!files.some(isImage)) {
        homeStatus('Ce dossier ne contient aucune image.', true);
        return;
    }
    homeStatus('');
    const name = folderName(files) || 'images';
    openList(addList(name, { type: 'folder', name }));
    loadFolder(files, true);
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

    document.getElementById('btn-restore').addEventListener('click', () => {
        removed.clear();
        saveRemoved();
        if (current.source && current.source.type === 'pack') {
            showPackImages(current);
        } else {
            document.getElementById('restoreStatus').hidden = false;
        }
    });
    document.getElementById('activeTier').addEventListener('change', refreshActiveTier);
    document.getElementById('btn-addrow').addEventListener('click', () => {
        const row = addRow();
        refreshPoolCount();
        row.scrollIntoView({ block: 'nearest' });
    });

    attachDropZone(document.getElementById('pool'));

    document.getElementById('btn-export').addEventListener('click', export2image);
    document.getElementById('btn-reset').addEventListener('click', resetAll);
    const folderInput = document.getElementById('folderInput');
    let folderIsNew = false;
    const pickFolder = (isNew) => {
        folderIsNew = isNew;
        folderInput.click();
    };
    document.getElementById('btn-folder').addEventListener('click', () => pickFolder(false));
    document.getElementById('btn-newfolder').addEventListener('click', () => pickFolder(true));
    document.getElementById('btn-newempty').addEventListener('click', () => openList(addList('Ma tier list', null)));
    document.getElementById('btn-home').addEventListener('click', goHome);
    document.getElementById('btn-newpacks').addEventListener('click', newFromPacks);
    document.getElementById('btn-unpick').addEventListener('click', () => {
        picked.clear();
        renderPacks();
    });
    document.getElementById('btn-addpack').addEventListener('click', chooseAddPack);
    document.getElementById('btn-addpackclose').addEventListener('click', () => document.getElementById('addPackDialog').close());
    document.getElementById('btn-packupdate').addEventListener('click', (ev) => {
        ev.target.hidden = true;
        showPackImages(current, true);
    });
    const listName = document.getElementById('listName');
    listName.addEventListener('change', () => {
        current.name = listName.value.trim() || current.name;
        listName.value = current.name;
        persistLists();
    });
    listName.addEventListener('keydown', (ev) => ev.key === 'Enter' && listName.blur());
    document.getElementById('btn-files').addEventListener('click', () => document.getElementById('filesInput').click());
    folderInput.addEventListener('change', (ev) => {
        const files = toArray(ev.target.files); // copie : la liste est vidée à la ligne suivante
        ev.target.value = '';
        if (folderIsNew) {
            newFromFolder(files);
        } else if (current) {
            openFolder(files);
        }
    });
    document.getElementById('filesInput').addEventListener('change', (ev) => {
        const keysByRow = savedRows();
        placeAdded(keysByRow, addFiles(ev.target.files, document.getElementById('pool')), true);
        ev.target.value = '';
        refreshPoolCount();
    });
    document.getElementById('poolSearch').addEventListener('input', (ev) => filterPool(ev.target.value));

    // lâcher des images n'importe où sur la page : elles vont dans les non classés
    ['dragover', 'drop'].forEach((n) => window.addEventListener(n, (ev) => {
        if (ev.dataTransfer && toArray(ev.dataTransfer.types).includes('Files')) {
            ev.preventDefault();
        }
    }));

    readLists();
    renderHome();
    if (tauriCore()) {
        document.getElementById('packsSection').hidden = false;
        startPacks();
    }

    document.getElementById('addContentModalSaveBtn').addEventListener('click', saveModal);
    new bootstrap.Modal(document.getElementById('addContentModal')); // en dernier : échoue sans internet
};
