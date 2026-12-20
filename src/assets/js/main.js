const STORE_KEY = 'tiermaker-state-v1';
let restoring = false;
let pending = null; // sauvegarde lue au démarrage, appliquée quand un dossier est chargé

function generateTierNameInputs(count) {
    const tierNamesContainer = document.getElementById('tierNames');
    tierNamesContainer.innerHTML = '';

    for (let i = 0; i < count; i++) {
        const inputGroup = document.createElement('div');
        inputGroup.classList.add('input-group', 'mb-2');

        const input = document.createElement('input');
        input.type = 'text';
        input.classList.add('form-control');
        input.id = `tierName${i}`;
        input.placeholder = `Nom de la ligne ${i + 1}`;

        input.addEventListener('input', () => {
            updateTierName(i, input.value);
            saveState();
        });

        inputGroup.appendChild(input);
        tierNamesContainer.appendChild(inputGroup);
    }
    updateTierNames();
}

function updateTierName(index, newName) {
    const rows = document.querySelectorAll('#tableBody tr');
    if (rows[index]) {
        const tierHeader = rows[index].querySelector('th');
        if (tierHeader) {
            tierHeader.innerText = newName;
        }
    }
}

// ---------------------------------------------------------------- sauvegarde
function keyOf(img) {
    return img.dataset.key;
}

function saveState() {
    if (restoring) {
        return;
    }
    // tant qu'aucun dossier n'est chargé, on garde les placements de la dernière session
    const keep = pending && !document.querySelector('img.tlm-img');
    const rows = toArray(document.querySelectorAll('#tableBody tr')).map((tr, i) => ({
        name: tr.children[0].innerText,
        color: tr.children[0].style.backgroundColor || '',
        keys: keep ? ((pending.rows[i] && pending.rows[i].keys) || []) : toArray(tr.children[1].querySelectorAll('img')).map(keyOf),
    }));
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
        return;
    }
    const count = Math.min(state.rows.length, tiers.length);
    const select = document.getElementById('selectRowCount');
    select.selectedIndex = count - 1;
    generateTierNameInputs(count);
    state.rows.slice(0, count).forEach((r, i) => {
        const input = document.getElementById(`tierName${i}`);
        if (input) {
            input.value = r.name;
        }
    });
    generateTable('tableBody', count);
    document.querySelectorAll('#tableBody tr').forEach((tr, i) => {
        const r = state.rows[i];
        if (r && r.color) {
            tr.children[0].style.backgroundColor = r.color;
            applyInk(tr.children[0]);
        }
    });
}

// Place les images connues dans les lignes d'après la sauvegarde.
function applyPlacements(state) {
    if (!state) {
        return;
    }
    const byKey = new Map();
    document.querySelectorAll('#pool img').forEach((img) => byKey.set(keyOf(img), img));
    const trs = document.querySelectorAll('#tableBody tr');
    state.rows.slice(0, trs.length).forEach((r, i) => {
        r.keys.forEach((k) => {
            const img = byKey.get(k);
            if (img) {
                trs[i].children[1].appendChild(img);
                byKey.delete(k);
            }
        });
    });
}

// ----------------------------------------------------------- chargement
function addFiles(fileList, zone) {
    const files = toArray(fileList).filter(isImage).sort(byName);
    const known = new Set(toArray(document.querySelectorAll('img.tlm-img')).map(keyOf));
    let added = 0;
    const frag = document.createDocumentFragment();
    files.forEach((f) => {
        if (known.has(f.webkitRelativePath || f.name)) {
            return;
        }
        loadImageAndAddToDOM(f, false, (el) => frag.appendChild(el));
        added++;
    });
    zone.appendChild(frag);
    return added;
}

function loadFolder(fileList) {
    restoring = true;
    // on repart d'une liste propre : les anciennes images sont libérées
    document.querySelectorAll('img.tlm-img').forEach((img) => URL.revokeObjectURL(img.src));
    document.getElementById('pool').innerHTML = '';
    document.querySelectorAll('#tableBody td.tlm-zone').forEach((z) => (z.innerHTML = ''));
    const n = addFiles(fileList, document.getElementById('pool'));
    applyPlacements(pending || readState());
    pending = null;
    restoring = false;
    refreshPoolCount();
    return n;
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
        loadFolder(files);
        packStatus(names.length + ' images du pack Yo-kai chargées.');
    } catch (e) {
        packStatus('Pack Yo-kai : ' + e, true);
    } finally {
        unlisten();
        btn.disabled = false;
    }
}

function resetAll() {
    if (!confirm('Remettre toutes les images dans les non classés ?')) {
        return;
    }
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

    const selectRowCount = document.getElementById('selectRowCount');

    selectRowCount.addEventListener('change', (evt) => {
        const selected = parseInt(evt.target.value);
        generateTierNameInputs(selected);
        generateTable('tableBody', selected);
        saveState();
    });

    tiers.forEach((name, idx) => {
        const position = idx + 1;

        let option = document.createElement('option');
        option.setAttribute('value', position.toString());
        option.innerText = `${position}`;
        selectRowCount.appendChild(option);
    });
    selectRowCount.selectedIndex = tiers.length - 1;

    pending = readState();
    restoring = true;
    generateTierNameInputs(tiers.length);
    generateTable('tableBody');
    applyRowSettings(pending);
    restoring = false;

    attachDropZone(document.getElementById('pool'));

    document.getElementById('btn-export').addEventListener('click', export2image);
    document.getElementById('btn-reset').addEventListener('click', resetAll);
    document.getElementById('btn-folder').addEventListener('click', () => document.getElementById('folderInput').click());
    document.getElementById('btn-files').addEventListener('click', () => document.getElementById('filesInput').click());
    document.getElementById('folderInput').addEventListener('change', (ev) => {
        loadFolder(ev.target.files);
        ev.target.value = '';
    });
    document.getElementById('filesInput').addEventListener('change', (ev) => {
        addFiles(ev.target.files, document.getElementById('pool'));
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
