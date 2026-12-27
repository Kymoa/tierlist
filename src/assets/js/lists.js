// Les tier lists : une page d'accueil, autant de classements que voulu, chacun avec ses lignes et ses images retirées.
// Une tier list : { id, name, source: { type: 'pack', ids } | { type: 'folder', name } | null, rows, removed, total, at }
const LISTS_KEY = 'tiermaker-lists-v1';
// Avant la 0.3.0 : un seul classement. Ces deux clés sont lues une fois, jamais effacées.
const OLD_STATE_KEY = 'tiermaker-state-v1';
const OLD_REMOVED_KEY = 'tiermaker-removed-v1';
let lists = [];
let current = null; // la tier list ouverte, null sur l'accueil
let visit = 0; // change à chaque ouverture ou fermeture : un chargement en cours sait qu'il ne sert plus
let saveFailed = false;

function readJson(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch (e) {
        return null;
    }
}

function persistLists() {
    try {
        localStorage.setItem(LISTS_KEY, JSON.stringify({ lists }));
        saveFailed = false;
    } catch (e) {
        if (!saveFailed) {
            saveFailed = true;
            alert('Le classement n\'a pas pu être enregistré : le stockage est plein. Supprime une ancienne tier list.');
        }
    }
}

function makeList(name, source) {
    const used = new Set(lists.map((l) => l.name));
    let unique = name;
    for (let n = 2; used.has(unique); n++) {
        unique = name + ' ' + n;
    }
    return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: unique, source, rows: [], removed: [], total: 0, at: Date.now() };
}

function addList(name, source) {
    const list = makeList(name, source);
    lists.push(list);
    persistLists();
    return list;
}

function readLists() {
    const saved = readJson(LISTS_KEY);
    if (saved && Array.isArray(saved.lists)) {
        lists = saved.lists;
        return;
    }
    const old = readJson(OLD_STATE_KEY);
    const rows = old && Array.isArray(old.rows) ? old.rows : [];
    const gone = readJson(OLD_REMOVED_KEY);
    const goneKeys = Array.isArray(gone) ? gone : [];
    const keys = rows.flatMap((r) => r.keys || []);
    if (keys.length + goneKeys.length === 0 && rows.map((r) => r.name).join('') === tiers.join('')) {
        return; // rien de personnel à reprendre
    }
    if (rows.length === 0 && goneKeys.length === 0) {
        return;
    }
    // le dossier (ou le pack) le plus présent donne son nom à la tier list
    const count = new Map();
    keys.concat(goneKeys).filter((k) => k.includes('/')).forEach((k) => {
        const dir = k.slice(0, k.indexOf('/'));
        count.set(dir, (count.get(dir) || 0) + 1);
    });
    const main = [...count].sort((a, b) => b[1] - a[1]).map((x) => x[0])[0];
    let source = null;
    if (main) {
        source = main === 'yokai' ? { type: 'pack', ids: [main] } : { type: 'folder', name: main };
    }
    const list = makeList(main === 'yokai' ? 'Yo-kai' : main || 'Ma tier list', source);
    lists = [Object.assign(list, { rows, removed: goneKeys, total: keys.length })];
    persistLists();
}

// ------------------------------------------------------------ ouvrir, fermer
function clearEditor() {
    document.querySelectorAll('img.tlm-img').forEach((img) => URL.revokeObjectURL(img.src));
    document.getElementById('pool').replaceChildren();
    document.getElementById('tableBody').replaceChildren();
    document.getElementById('poolSearch').value = '';
    document.getElementById('restoreStatus').hidden = true;
    editStatus('');
}

function openList(list) {
    visit++;
    current = null;
    clearEditor();
    removed = new Set(list.removed || []);
    restoring = true;
    applyRowSettings(list);
    restoring = false;
    current = list;
    list.at = Date.now();
    document.getElementById('listName').value = list.name;
    document.body.dataset.view = 'edit';
    window.scrollTo(0, 0);
    saveRemoved();
    refreshSource();
    refreshPackButtons();
    refreshPoolCount();
    if (list.source && list.source.type === 'pack') {
        showPackImages(list);
    }
}

function goHome() {
    visit++;
    current = null;
    clearEditor();
    document.body.dataset.view = 'home';
    window.scrollTo(0, 0);
    renderHome();
}

// Ce que montre la page quand aucune image n'est affichée, et le bouton de dossier.
function refreshSource() {
    const source = current && current.source;
    const pack = !!source && source.type === 'pack';
    const folder = document.getElementById('btn-folder');
    folder.hidden = pack;
    folder.lastChild.textContent = source ? ' Rouvrir le dossier' : ' Choisir un dossier';
    const waiting = current ? placedKeys().length : 0;
    let title = 'Aucune image';
    let text = 'Choisis un dossier, ajoute un pack, ou glisse des images ici.';
    if (pack) {
        title = 'Chargement…';
        text = '';
    } else if (source) {
        title = 'Rouvre le dossier « ' + source.name + ' »';
        text = waiting ? 'Tes ' + waiting + ' images classées reprendront leur place.' : 'Ses images reviendront ici.';
    }
    setEmpty(title, text);
}

function setEmpty(title, text) {
    document.getElementById('emptyTitle').textContent = title;
    document.getElementById('emptyText').textContent = text;
}

// ------------------------------------------------------------ accueil
function placedCount(list) {
    return (list.rows || []).reduce((n, r) => n + (r.keys || []).length, 0);
}

// Petite tier list dessinée avec les vraies lignes : couleur, nom, un carré par image classée.
function miniature(list) {
    const box = document.createElement('span');
    box.className = 'mini';
    box.setAttribute('aria-hidden', 'true');
    const rows = list.rows && list.rows.length ? list.rows : tiers.map((name, i) => ({ name, color: ROW_COLORS[i], keys: [] }));
    rows.slice(0, 6).forEach((r) => {
        const line = document.createElement('span');
        const label = document.createElement('b');
        label.textContent = r.name;
        label.style.backgroundColor = r.color;
        line.appendChild(label);
        (r.keys || []).slice(0, 14).forEach(() => line.appendChild(document.createElement('i')));
        box.appendChild(line);
    });
    return box;
}

function listCard(list) {
    const li = document.createElement('li');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'card-open';
    const name = document.createElement('strong');
    name.textContent = list.name;
    const info = document.createElement('span');
    info.className = 'card-info';
    const placed = placedCount(list);
    info.textContent = list.total > placed ? placed + ' / ' + list.total + ' classées' : placed + (placed > 1 ? ' classées' : ' classée');
    open.append(miniature(list), name, info);
    open.addEventListener('click', () => openList(list));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'card-del';
    del.textContent = '✕';
    del.title = 'Supprimer';
    del.setAttribute('aria-label', 'Supprimer la tier list ' + list.name);
    del.addEventListener('click', () => deleteList(list));
    li.append(open, del);
    return li;
}

async function deleteList(list) {
    const placed = placedCount(list);
    const text = '« ' + list.name + ' »' + (placed ? ' et son classement (' + placed + (placed > 1 ? ' images' : ' image') + ') disparaîtront' : ' disparaîtra') + '. Les fichiers des images restent sur ton ordinateur.';
    if (await ask('Supprimer cette tier list ?', text, 'Supprimer')) {
        lists = lists.filter((l) => l !== list);
        persistLists();
        renderHome();
    }
}

function renderHome() {
    const sorted = [...lists].sort((a, b) => b.at - a.at);
    document.getElementById('listCards').replaceChildren(...sorted.map(listCard));
    document.getElementById('noList').hidden = lists.length > 0;
    renderPacks();
}
