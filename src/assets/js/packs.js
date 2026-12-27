// Packs d'images : téléchargés et décompressés par l'application (Rust), dans son dossier de données.
// La liste vient de packs.json, en ligne : un nouveau pack ne demande pas de nouvelle version de l'appli.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
let packs = [];
let packsLocal = Promise.resolve(); // liste lue sur le disque
let packsOnline = Promise.resolve(); // liste lue sur internet
let installing = Promise.resolve(); // un seul téléchargement à la fois
const packText = new Map(); // avancement affiché sur l'accueil, par pack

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

function packTile(p) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.pack = p.id;
    btn.disabled = packText.has(p.id);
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
    btn.addEventListener('click', () => newFromPack(p));
    li.appendChild(btn);
    return li;
}

function renderPacks() {
    const focused = document.activeElement && document.activeElement.dataset.pack;
    document.getElementById('packList').replaceChildren(...packs.map(packTile));
    if (focused) {
        const again = document.querySelector('#packList [data-pack="' + focused + '"]');
        again && again.focus({ preventScroll: true });
    }
    refreshPackUpdate();
}

function refreshPackUpdate() {
    const btn = document.getElementById('btn-packupdate');
    const p = current && current.source && current.source.type === 'pack' && packs.find((x) => x.id === current.source.id);
    btn.hidden = !(p && p.here && !packIsCurrent(p));
    if (!btn.hidden) {
        btn.textContent = 'Mettre à jour le pack (' + megabytes(p.size) + ')';
    }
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

// Accueil : une nouvelle tier list avec ce pack, téléchargé si besoin.
async function newFromPack(p) {
    if (packText.has(p.id)) {
        return;
    }
    const say = (text) => {
        packText.set(p.id, text);
        const info = document.querySelector('#packList [data-pack="' + p.id + '"] span');
        if (info) {
            info.textContent = text;
        }
    };
    const started = visit;
    homeStatus('');
    say('Préparation…');
    renderPacks();
    try {
        const { warning } = await installPack(p, say);
        packText.delete(p.id);
        const list = addList(p.name, { type: 'pack', id: p.id });
        if (visit === started) {
            openList(list);
            if (warning) {
                homeStatus(p.name + ' : la mise à jour a échoué, l\'ancien pack est utilisé. ' + warning, true);
            }
        } else if (!current) {
            renderHome();
        }
    } catch (e) {
        homeStatus(p.name + ' : ' + e, true);
    } finally {
        packText.delete(p.id);
        renderPacks();
    }
}

// Tier list ouverte : affiche les images de son pack. Rien n'est effacé : une place sans image reste en attente.
async function showPackImages(list, update) {
    const mine = visit;
    const here = () => mine === visit;
    const say = (text) => here() && setEmpty('Chargement du pack…', text);
    try {
        await packsLocal;
        let p = packs.find((x) => x.id === list.source.id);
        if (!p || !p.here) {
            await packsOnline;
            p = packs.find((x) => x.id === list.source.id);
        }
        if (!here()) {
            return;
        }
        if (!p) {
            throw 'pack introuvable, vérifie ta connexion puis rouvre la tier list';
        }
        // déjà sur le disque : on l'ouvre tel quel, la mise à jour a son bouton
        const want = p.here && !update ? { ...p, version: '', size: 0 } : p;
        const { names, warning } = want === p
            ? await installPack(p, update ? (text) => here() && editStatus(text) : say)
            : await tauriCore().invoke('pack_install', { id: p.id, version: '', size: 0 });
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
                done++;
                if (done % 25 === 0) {
                    say(done + ' / ' + names.length + ' images');
                }
            }
        };
        await Promise.all(Array.from({ length: 8 }, worker));
        if (!here()) {
            return;
        }
        loadFolder(files, false);
        editStatus(warning ? 'La mise à jour a échoué, l\'ancien pack est utilisé : ' + warning : '', !!warning);
    } catch (e) {
        if (here()) {
            setEmpty('Pack indisponible', 'Tes places sont gardées.');
            editStatus('Pack : ' + e, true);
        }
    } finally {
        if (here()) {
            refreshPackUpdate();
        }
    }
}
