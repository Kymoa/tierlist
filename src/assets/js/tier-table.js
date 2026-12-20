// Base : SuperFola/TierListMaker (MIT). Ajouts : zone « non classés », dépôt avec position,
// conservation des images quand on change le nombre de lignes.
const tiers = [
    'S',
    'A',
    'B',
    'C',
    'D',
    'E',
    'F',
    'G',
];

const spacing = () => {
    let span = document.createElement('span');
    span.innerHTML = '&nbsp';
    return span;
};

function createFAElement(kind, name, title) {
    let icon = document.createElement('i');
    icon.classList.add(kind, name);

    let element = document.createElement('span');
    element.classList.add('icon');
    element.title = title || '';
    element.appendChild(icon);

    return element;
}

function moveRowUp(row_id, table_id) {
    const table = document.getElementById(table_id);
    const row = document.getElementById(row_id);
    const previous = row.previousSibling;

    if (previous === null) {
        return;
    }

    row.parentElement.removeChild(row);
    table.insertBefore(row, previous);
    updateTierNames();
}

function moveRowDown(row_id, table_id) {
    const table = document.getElementById(table_id);
    const row = document.getElementById(row_id);
    const next = row.nextSibling?.nextSibling;
    if (next !== null && next !== undefined) {
        row.parentElement.removeChild(row);
        table.insertBefore(row, next);
    } else if (row.nextSibling !== null) {
        row.parentElement.removeChild(row);
        table.appendChild(row);
    }
    updateTierNames();
}

function updateTierNames() {
    const rows = document.querySelectorAll('#tableBody tr');
    rows.forEach((row, index) => {
        const tierHeader = row.querySelector('th');
        const tierNameInput = document.getElementById(`tierName${index}`);
        if (tierHeader && tierNameInput) {
            tierNameInput.value = tierHeader.innerText;
        }
    });
}

function rgbToHex(rgb) {
    const m = rgb.match(/\d+/g);
    if (!m) {
        return '#563d7c';
    }
    return '#' + m.slice(0, 3).map((v) => parseInt(v).toString(16).padStart(2, '0')).join('');
}

function addElementInRow(row_id, table_id) {
    const tier = document.getElementById(row_id).firstChild.innerText;
    document.getElementById('addContentModalTitle').innerText = `Ajouter des images à la ligne ${tier}`;

    const tier_color = rgbToHex(window.getComputedStyle(document.getElementById(row_id).firstChild).getPropertyValue('background-color'));
    document.getElementById('colorInput').value = tier_color;

    const el = document.getElementById('addContentModal');
    const modal = bootstrap.Modal.getInstance(el);

    modal.data = {
        color: tier_color,
        tier: row_id,
    };

    modal.toggle();
}

function createSettingsTd(row_id, table_id) {
    let add = createFAElement('fas', 'fa-plus', 'Ajouter des images / changer la couleur');
    add.addEventListener('click', () => addElementInRow(row_id, table_id));
    let go_up = createFAElement('fas', 'fa-level-up-alt', 'Monter la ligne');
    go_up.addEventListener('click', () => moveRowUp(row_id, table_id));
    let go_down = createFAElement('fas', 'fa-level-down-alt', 'Descendre la ligne');
    go_down.addEventListener('click', () => moveRowDown(row_id, table_id));

    let container = document.createElement('td');
    [add, go_up, go_down].forEach((el, idx, max) => {
        el.classList.add('tlm-pointer');
        container.appendChild(el);
        if (idx !== max.length - 1) {
            container.appendChild(spacing());
        }
    });
    container.classList.add('text-center');

    return container;
}

// Une zone (ligne ou non classés) accepte des images de l'ordinateur et des images déjà présentes.
function attachDropZone(zone) {
    ['enter', 'over'].forEach((name) => {
        zone.addEventListener(`drag${name}`, (ev) => {
            preventDefault(ev);
            zone.classList.add('drop-hot');
        }, false);
    });
    zone.addEventListener('dragleave', (ev) => {
        preventDefault(ev);
        zone.classList.remove('drop-hot');
    }, false);
    zone.addEventListener('drop', (ev) => {
        preventDefault(ev);
        zone.classList.remove('drop-hot');

        const files = toArray(ev.dataTransfer.files).filter(isImage).sort(byName);
        if (files.length !== 0) {
            files.forEach((img) => {
                loadImageAndAddToDOM(img, false, (el) => {
                    zone.appendChild(el);
                    refreshPoolCount();
                });
            });
            return;
        }
        const el = document.getElementById(ev.dataTransfer.getData('text'));
        if (!el) {
            return;
        }
        const over = ev.target.closest && ev.target.closest('img');
        if (over && over !== el && zone.contains(over)) {
            // devant l'image visée si on lâche sur sa moitié gauche, derrière sinon
            const r = over.getBoundingClientRect();
            zone.insertBefore(el, ev.clientX < r.left + r.width / 2 ? over : over.nextSibling);
        } else {
            zone.appendChild(el);
        }
        refreshPoolCount();
    }, false);
}

function refreshPoolCount() {
    const pool = document.getElementById('pool');
    const badge = document.getElementById('poolCount');
    if (pool && badge) {
        badge.innerText = pool.querySelectorAll('img').length;
    }
    const placed = document.querySelectorAll('#tableBody img').length;
    const total = placed + (pool ? pool.querySelectorAll('img').length : 0);
    const counter = document.getElementById('placedCount');
    if (counter) {
        counter.innerText = `/ ${total} classées`;
    }
    const num = document.getElementById('placedNum');
    if (num) {
        num.innerText = placed;
    }
    const fill = document.getElementById('progressFill');
    if (fill) {
        fill.style.width = (total ? (placed / total) * 100 : 0) + '%';
    }
    const empty = document.getElementById('poolEmpty');
    if (empty) {
        empty.style.display = total === 0 ? '' : 'none';
    }
    if (typeof saveState === 'function') {
        saveState();
    }
}

function generateTable(identifier, count = -1) {
    if (count === -1) {
        count = tiers.length;
    }

    const table_body = document.getElementById(identifier);
    // on garde les images : celles des lignes supprimées retournent dans les non classés
    const old = toArray(table_body.querySelectorAll('tr')).map((tr) => toArray(tr.children[1].querySelectorAll('img')));
    table_body.innerHTML = '';

    for (let i = 0; i < count; i++) {
        const tierNameInput = document.getElementById(`tierName${i}`);
        const value = tierNameInput && tierNameInput.value !== '' ? tierNameInput.value : tiers[i];
        const row_name = tiers[i].toLowerCase();
        const row_identifier = `tier-${row_name}`;

        const tier_th = document.createElement('th');
        tier_th.setAttribute('scope', 'row');
        tier_th.classList.add(`tlm-bgcolor-${row_name}`, 'text-center', 'align-middle', 'tlm-label');
        tier_th.innerText = value;

        const content = document.createElement('td');
        content.classList.add('tlm-zone');
        attachDropZone(content);

        const settings = createSettingsTd(row_identifier, identifier);

        const row = document.createElement('tr');
        row.setAttribute('id', row_identifier);
        row.appendChild(tier_th);
        row.appendChild(content);
        row.appendChild(settings);

        table_body.appendChild(row);
        applyInk(tier_th);
    }
    const pool = document.getElementById('pool');
    old.forEach((imgs, i) => {
        const zone = table_body.children[i] ? table_body.children[i].children[1] : pool;
        imgs.forEach((img) => zone && zone.appendChild(img));
    });
    updateTierNames();
    refreshPoolCount();
}
