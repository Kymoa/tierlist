// Base : SuperFola/TierListMaker (MIT). Images chargées par URL d'objet (légères, même pour 1000 images).
function stringToHash(string) {
    let hash = 0;

    if (string.length === 0) {
        return hash;
    }

    for (let i = 0; i < string.length; i++) {
        const char = string.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }

    return hash;
}

// Texte sombre sur fond clair, blanc sur fond foncé.
function applyInk(th) {
    const m = window.getComputedStyle(th).backgroundColor.match(/\d+/g) || [128, 128, 128];
    const lum = 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2];
    th.style.color = lum > 140 ? '#1b1400' : '#ffffff';
}

function toArray(array_like) {
    return Array.prototype.slice.call(array_like);
}

function isImage(file) {
    return /^image\//.test(file.type) || /\.(png|jpe?g|jfif|webp|gif|bmp)$/i.test(file.name);
}

// Tri naturel : Image_2 avant Image_10, sans tenir compte des majuscules.
function byName(a, b) {
    return (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true, sensitivity: 'base' });
}

function loadImageAndAddToDOM(file, stretch, cb) {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(file);
    img.dataset.key = file.webkitRelativePath || file.name;
    img.alt = file.name.replace(/\.[^.]+$/, '');
    img.title = img.alt;
    img.loading = 'lazy';
    img.classList.add('tlm-img');
    if (stretch) {
        img.classList.add('tlm-stretch');
    }
    img.setAttribute('id', 'img' + stringToHash(`${file.name}|${file.size}|${file.lastModified}|${Math.random()}`));
    img.setAttribute('draggable', 'true');

    // double-clic : une image non classée va dans la ligne choisie (« Double-clic »), une image déjà classée retourne dans les non classées
    img.addEventListener('dblclick', (ev) => {
        const pool = document.getElementById('pool');
        if (!pool) {
            return;
        }
        if (pool.contains(ev.target)) {
            const select = document.getElementById('activeTier');
            const row = select && document.getElementById(select.value);
            if (row) {
                row.children[1].appendChild(ev.target);
            }
        } else {
            pool.appendChild(ev.target);
        }
        refreshPoolCount();
    });
    // Maj + clic : l'image est retirée pour de bon (mémorisée : elle ne revient pas quand on rouvre le dossier ; le fichier sur le disque n'est jamais touché)
    img.addEventListener('click', (ev) => {
        if (!ev.shiftKey) {
            return;
        }
        ev.preventDefault();
        URL.revokeObjectURL(img.src);
        removeKey(img.dataset.key);
        img.remove();
        refreshPoolCount();
    });
    img.addEventListener('dragstart', (ev) => {
        ev.dataTransfer.setData('text/plain', ev.target.id);
        ev.dataTransfer.effectAllowed = 'move';
        setTimeout(() => ev.target.classList.add('tlm-dragging'), 0);
    });
    img.addEventListener('dragend', (ev) => {
        ev.target.classList.remove('tlm-dragging');
        document.querySelectorAll('.drop-hot').forEach((z) => z.classList.remove('drop-hot'));
    });

    cb(img);
}

function preventDefault(ev) {
    ev.preventDefault();
    ev.stopPropagation();
}
