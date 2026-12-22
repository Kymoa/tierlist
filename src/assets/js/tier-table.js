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

function createIconElement(glyph, title) {
    const element = document.createElement('span');
    element.classList.add('icon');
    element.title = title || '';
    element.textContent = glyph;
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
    saveState();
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
    saveState();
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

function deleteRow(row_id) {
    const row = document.getElementById(row_id);
    if (!row || document.querySelectorAll('#tableBody tr').length <= 1) {
        return;
    }
    const imgs = toArray(row.querySelectorAll('img'));
    const label = row.children[0].innerText.trim() || 'cette ligne';
    // les images enregistrées mais pas encore affichées comptent aussi : la ligne garde leur place
    const total = rowKeys(row).length;
    const hidden = total - imgs.length;
    let message = 'Supprimer la ligne « ' + label + ' » ?';
    if (imgs.length > 0) {
        message += ' Ses ' + imgs.length + ' image(s) retournent dans les non classés.';
    }
    if (hidden > 0) {
        message += ' ' + hidden + ' image(s) classée(s) pas encore affichée(s) perdront leur place.';
    }
    if (total > 0 && !confirm(message)) {
        return;
    }
    const pool = document.getElementById('pool');
    imgs.forEach((img) => pool.appendChild(img));
    row.remove();
    refreshPoolCount();
}

function createSettingsTd(row_id, table_id) {
    const add = createIconElement('+', 'Ajouter des images / changer la couleur');
    add.addEventListener('click', () => addElementInRow(row_id, table_id));
    const go_up = createIconElement('↑', 'Monter la ligne');
    go_up.addEventListener('click', () => moveRowUp(row_id, table_id));
    const go_down = createIconElement('↓', 'Descendre la ligne');
    go_down.addEventListener('click', () => moveRowDown(row_id, table_id));
    const del = createIconElement('✕', 'Supprimer la ligne');
    del.classList.add('icon-del');
    del.addEventListener('click', () => deleteRow(row_id));

    const container = document.createElement('td');
    [add, go_up, go_down, del].forEach((el) => {
        el.classList.add('tlm-pointer');
        container.appendChild(el);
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

        // Une image déjà dans la page : on la déplace. (Dans la vraie fenêtre, glisser une image
        // fournit aussi un « fichier » : le tester d'abord, sinon l'image serait copiée au lieu d'être déplacée.)
        const el = document.getElementById(ev.dataTransfer.getData('text'));
        const files = el && el.classList.contains('tlm-img') ? [] : toArray(ev.dataTransfer.files).filter(isImage).sort(byName);
        if (files.length !== 0) {
            const keysByRow = savedRows();
            const added = [];
            files.forEach((img) => {
                loadImageAndAddToDOM(img, false, (node) => {
                    zone.appendChild(node);
                    added.push(node);
                });
            });
            // lâché dans les non classés : l'image reprend sa ligne ; sur une ligne : elle y reste
            placeAdded(keysByRow, added, zone.id === 'pool');
            refreshPoolCount();
            return;
        }
        if (!el) {
            return;
        }
        el.classList.remove('tlm-dragging');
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

let rowSeq = 0;

// Ajoute une ligne à la fin. Le nom se modifie en cliquant dessus.
function addRow(name, color) {
    const table_body = document.getElementById('tableBody');
    const n = table_body.children.length;
    const row_identifier = 'tier-' + (++rowSeq);

    const tier_th = document.createElement('th');
    tier_th.setAttribute('scope', 'row');
    tier_th.classList.add('text-center', 'align-middle', 'tlm-label');
    tier_th.contentEditable = 'plaintext-only';
    tier_th.spellcheck = false;
    tier_th.title = 'Clique pour renommer la ligne';
    tier_th.innerText = name || (n < tiers.length ? tiers[n] : 'Ligne ' + (n + 1));
    tier_th.addEventListener('input', () => saveState());
    tier_th.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            tier_th.blur();
        }
    });
    tier_th.addEventListener('blur', () => {
        if (tier_th.innerText.trim() === '') {
            tier_th.innerText = 'Ligne';
        }
        saveState();
    });

    const content = document.createElement('td');
    content.classList.add('tlm-zone');
    attachDropZone(content);

    const row = document.createElement('tr');
    row.setAttribute('id', row_identifier);
    row.appendChild(tier_th);
    row.appendChild(content);
    row.appendChild(createSettingsTd(row_identifier, 'tableBody'));
    table_body.appendChild(row);

    tier_th.style.backgroundColor = color || ROW_COLORS[n % ROW_COLORS.length];
    applyInk(tier_th);
    return row;
}

const ROW_COLORS = ['#ff7f7f', '#ffbf7f', '#ffdf7f', '#ffff7f', '#bfff7f', '#7fff7f', '#7fffff', '#7fbfff'];

// Les huit lignes S à G de départ.
function generateTable() {
    tiers.forEach(() => addRow());
    refreshPoolCount();
}
