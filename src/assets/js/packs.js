// Packs d'images : téléchargés et décompressés par l'application (Rust), dans son dossier de données.
// La liste vient de packs.json, en ligne : un nouveau pack ne demande pas de nouvelle version de l'appli.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
let packs = [];
let packsLocal = Promise.resolve(); // liste lue sur le disque
let packsOnline = Promise.resolve(); // liste lue sur internet
let installing = Promise.resolve(); // un seul téléchargement à la fois
const packText = new Map(); // avancement affiché sur l'accueil, par pack
const picked = new Set(); // packs cochés sur l'accueil

// Packs d'une tier list, dans l'ordre d'ajout (0.3.0 : un seul, dans `id`).
function packIds(list) {
    const source = list && list.source;
    return source && source.type === 'pack' ? source.ids || [source.id] : [];
}

function tauriCore() {
    return window.__TAURI__ && window.__TAURI__.core;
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
    const here = new Map(packs.filter((p) => p.here).map((p) => [p.id, p.here]));
    res.installed.forEach((p) => here.set(p.id, p));
    const all = online.map((p) => ({ id: p.id, name: String(p.name || p.id), images: Number(p.images) || 0, size: Number(p.size) || 0, version: String(p.version || ''), here: here.get(p.id) }));
    const known = new Set(all.map((p) => p.id));
    here.forEach((p, id) => known.has(id) || all.push({ id, name: id === 'yokai' ? 'Yo-kai' : id, images: p.count, size: 0, version: '', here: p }));
    return all;
}

// Même règle que up_to_date (main.rs).
function packIsCurrent(p) {
    return !p.version || p.here.version === p.version || (!p.here.version && p.size > 0 && p.here.old_size === p.size);
}

function homeStatus(text, isError) {
    const p = document.getElementById('homeStatus');
    p.hidden = !text;
    p.textContent = text || '';
    p.classList.toggle('pack-error', !!isError);
}

function editStatus(text, isError) {
    const p = document.getElementById('packStatus');
    p.hidden = !text;
    p.textContent = text || '';
    p.classList.toggle('pack-error', !!isError);
}

// `isPicked` : vrai ou faux pour une case à cocher, absent pour un simple bouton.
function packTile(p, onClick, isPicked) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.pack = p.id;
    btn.disabled = packText.has(p.id);
    if (isPicked !== undefined) {
        btn.setAttribute('aria-pressed', isPicked);
    }
    const name = document.createElement('strong');
    name.textContent = p.name;
    const info = document.createElement('span');
    const count = p.images + (p.images > 1 ? ' images' : ' image');
    if (packText.has(p.id)) {
        info.textContent = packText.get(p.id);
    } else if (!p.here) {
        info.textContent = count + ' · ' + megabytes(p.size) + ' à télécharger';
    } else {
        info.textContent = packIsCurrent(p) ? count : count + ' · mise à jour de ' + megabytes(p.size);
    }
    btn.append(name, info);
    btn.addEventListener('click', () => onClick(p));
    li.appendChild(btn);
    return li;
}

function togglePick(p) {
    if (!picked.delete(p.id)) {
        picked.add(p.id);
    }
    renderPacks();
}

function renderPacks() {
    const focused = document.activeElement && document.activeElement.dataset.pack;
    document.getElementById('packList').replaceChildren(...packs.map((p) => packTile(p, togglePick, picked.has(p.id))));
    if (focused) {
        const again = document.querySelector('#packList [data-pack="' + focused + '"]');
        again && again.focus({ preventScroll: true });
    }
    const chosen = packs.filter((p) => picked.has(p.id));
    document.getElementById('pickBar').hidden = chosen.length === 0;
    const images = chosen.reduce((n, p) => n + p.images, 0);
    const size = chosen.filter((p) => !p.here || !packIsCurrent(p)).reduce((n, p) => n + p.size, 0);
    document.getElementById('pickText').textContent = chosen.length + (chosen.length > 1 ? ' packs' : ' pack') + ' · ' + images + (images > 1 ? ' images' : ' image') + (size ? ' · ' + megabytes(size) + ' à télécharger' : '');
    refreshPackButtons();
}

// Boutons de la tier list ouverte : mettre à jour ses packs, en ajouter un.
function refreshPackButtons() {
    const ids = packIds(current);
    const old = packs.filter((p) => ids.includes(p.id) && p.here && !packIsCurrent(p));
    const update = document.getElementById('btn-packupdate');
    update.hidden = old.length === 0;
    update.textContent = (old.length > 1 ? 'Mettre à jour les packs (' : 'Mettre à jour le pack (') + megabytes(old.reduce((n, p) => n + p.size, 0)) + ')';
    const folder = !!current && !!current.source && current.source.type === 'folder';
    document.getElementById('btn-addpack').hidden = !current || folder || packs.every((p) => ids.includes(p.id));
}

function startPacks() {
    const read = async (online) => {
        const res = await tauriCore().invoke('packs_list', { online });
        packs = mergePacks(res);
        renderPacks();
        return res.online;
    };
    packsLocal = read(false).catch((e) => homeStatus('Packs : ' + e, true));
    packsOnline = packsLocal.then(() => read(true)).then((ok) => {
        if (!ok) {
            homeStatus(packs.length ? 'Pas de connexion : les packs déjà téléchargés marchent quand même.' : 'Packs introuvables : vérifie ta connexion, puis relance l\'appli.', !packs.length);
        }
    }, (e) => homeStatus('Packs : ' + e, true));
}

// Met le pack sur le disque s'il manque ou s'il a changé. Renvoie { names, warning }.
function installPack(p, say) {
    const job = installing.then(async () => {
        const unlisten = await window.__TAURI__.event.listen('pack-progress', (ev) => ev.payload.id === p.id && say(ev.payload.text));
        try {
            const res = await tauriCore().invoke('pack_install', { id: p.id, version: p.version, size: p.size });
            const now = packs.find((x) => x.id === p.id) || p;
            if (!res.warning) {
                now.here = { id: p.id, count: res.names.length, version: p.version || (p.here ? p.here.version : ''), old_size: p.size };
            }
            return res;
        } finally {
            unlisten();
        }
    });
    installing = job.catch(() => {});
    return job;
}

function namePacks(chosen) {
    const names = chosen.map((p) => p.name);
    return names.length < 4 ? names.join(' + ') : names.slice(0, 2).join(' + ') + ' et ' + (names.length - 2) + ' autres';
}

// Accueil : une seule tier list avec tous les packs cochés, téléchargés si besoin.
async function newFromPacks() {
    const chosen = packs.filter((p) => picked.has(p.id));
    if (chosen.length === 0) {
        return;
    }
    const started = visit;
    const say = (p, text) => {
        packText.set(p.id, text);
        const info = document.querySelector('#packList [data-pack="' + p.id + '"] span');
        if (info) {
            info.textContent = text;
        }
    };
    homeStatus('');
    picked.clear();
    chosen.forEach((p) => packText.set(p.id, 'En attente…'));
    renderPacks();
    const warnings = [];
    let doing;
    try {
        for (doing of chosen) {
            const p = doing;
            say(p, 'Préparation…');
            const { warning } = await installPack(p, (text) => say(p, text));
            say(p, 'Prêt');
            if (warning) {
                warnings.push(p.name + ' : la mise à jour a échoué, l\'ancien pack est utilisé. ' + warning);
            }
        }
        chosen.forEach((p) => packText.delete(p.id));
        const list = addList(namePacks(chosen), { type: 'pack', ids: chosen.map((p) => p.id) });
        homeStatus(warnings.join(' '), true);
        if (visit === started) {
            openList(list);
        } else if (!current) {
            renderHome();
        }
    } catch (e) {
        homeStatus(doing.name + ' : ' + e, true);
        chosen.forEach((p) => picked.add(p.id)); // rien à recocher pour réessayer
    } finally {
        chosen.forEach((p) => packText.delete(p.id));
        renderPacks();
    }
}

// Tier list ouverte : choisir un pack à ajouter.
function chooseAddPack() {
    const ids = packIds(current);
    document.getElementById('addPackList').replaceChildren(...packs.filter((p) => !ids.includes(p.id)).map((p) => packTile(p, addPack)));
    document.getElementById('addPackDialog').showModal();
}

async function addPack(p) {
    document.getElementById('addPackDialog').close();
    const list = current;
    const mine = visit;
    const here = () => mine === visit;
    try {
        await installPack(p, (text) => here() && editStatus(p.name + ' : ' + text));
    } catch (e) {
        if (here()) {
            editStatus(p.name + ' : ' + e, true);
        }
        return;
    }
    if (!lists.includes(list) || packIds(list).includes(p.id) || (list.source && list.source.type === 'folder')) {
        return;
    }
    list.source = { type: 'pack', ids: [...packIds(list), p.id] };
    persistLists();
    if (here()) {
        refreshSource();
        refreshPackButtons();
        showPackImages(list);
    }
}

// Empreinte du contenu : reconnaît la même image sous deux noms.
async function fingerprint(file) {
    const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function readPack(p, names, here, say) {
    const files = new Array(names.length);
    let done = 0;
    let next = 0;
    const worker = async () => {
        while (next < names.length && here()) {
            const i = next++;
            const name = names[i];
            const bytes = await tauriCore().invoke('pack_read', { id: p.id, name });
            const file = new File([bytes], name, { type: MIME[name.split('.').pop().toLowerCase()] || '' });
            Object.defineProperty(file, 'webkitRelativePath', { value: p.id + '/' + name });
            files[i] = file;
            if (++done % 25 === 0) {
                say(p.name + ' : ' + done + ' / ' + names.length + ' images');
            }
        }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    return files;
}

// Tier list ouverte : affiche les images de ses packs. Rien n'est effacé : une place sans image reste en attente.
// Un pack indisponible n'empêche pas les autres de s'afficher.
async function showPackImages(list, update) {
    const mine = visit;
    const here = () => mine === visit;
    const say = (text) => {
        if (!here()) {
            return;
        }
        if (document.querySelector('img.tlm-img')) {
            editStatus(text);
        } else {
            setEmpty('Chargement…', text);
        }
    };
    const errors = [];
    const all = [];
    const seen = new Set(); // la même image dans deux packs (Yo-kai et ses boss) n'est montrée qu'une fois
    const find = (id) => packs.find((x) => x.id === id);
    await packsLocal;
    if (packIds(list).some((id) => !find(id) || !find(id).here)) {
        await packsOnline;
    }
    for (const id of packIds(list)) {
        const p = find(id);
        try {
            if (!here()) {
                return;
            }
            if (!p) {
                throw 'pack introuvable, vérifie ta connexion puis rouvre la tier list';
            }
            // déjà sur le disque : on l'ouvre tel quel, la mise à jour a son bouton
            const install = !p.here || (update && !packIsCurrent(p));
            const { names, warning } = install
                ? await installPack(p, (text) => say(p.name + ' : ' + text))
                : await tauriCore().invoke('pack_install', { id, version: '', size: 0 });
            if (warning) {
                errors.push(p.name + ' : la mise à jour a échoué, l\'ancien pack est utilisé. ' + warning);
            }
            const files = (await readPack(p, names, here, say)).filter(Boolean);
            const prints = packIds(list).length > 1 ? await Promise.all(files.map(fingerprint)) : [];
            all.push(...files.filter((file, i) => !seen.has(prints[i])));
            prints.forEach((print) => seen.add(print));
        } catch (e) {
            errors.push((p ? p.name : id) + ' : ' + e);
        }
    }
    if (!here()) {
        return;
    }
    if (update) {
        loadFolder(all, false); // les images changées remplacent les anciennes
    } else {
        const keysByRow = savedRows();
        placeAdded(keysByRow, addFiles(all, document.getElementById('pool')), true);
        refreshPoolCount();
    }
    filterPool(document.getElementById('poolSearch').value);
    if (all.length === 0) {
        setEmpty('Pack indisponible', 'Tes places sont gardées.');
    }
    editStatus(errors.join(' '), errors.length > 0);
    refreshPackButtons();
}
