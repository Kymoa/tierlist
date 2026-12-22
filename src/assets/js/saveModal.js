function saveModal() {
    const modal = bootstrap.Modal.getInstance(document.getElementById('addContentModal'));
    const data = modal.data;
    let tier_row = document.getElementById(data.tier);

    const stretch = document.getElementById('flexSwitchCheckDefault').checked;
    const color = document.getElementById('colorInput').value;
    const files = toArray(document.getElementById('formFile').files).filter(isImage).sort(byName);

    tier_row.firstChild.style.backgroundColor = color;
    applyInk(tier_row.firstChild);

    const keysByRow = savedRows();
    const added = [];
    files.forEach(image => {
        loadImageAndAddToDOM(image, stretch, (el) => {
            tier_row.children[1].appendChild(el);
            added.push(el);
        });
    });
    placeAdded(keysByRow, added, false);

    modal.hide();

    document.getElementById('formFile').value = null;
    refreshPoolCount();
    saveState();
}
