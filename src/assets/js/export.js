// Export PNG dessiné directement sur un canvas (pas de dépendance, rapide même avec des centaines d'images).
function export2image() {
    const CELL = 120;
    const LABEL = 150;
    const COLS = 8;
    const rows = toArray(document.querySelectorAll('#tableBody tr'));
    const bg = '#1a1a1a';

    const layout = rows.map((tr) => {
        const th = tr.children[0];
        return {
            name: th.innerText,
            color: window.getComputedStyle(th).backgroundColor,
            imgs: toArray(tr.children[1].querySelectorAll('img')),
        };
    });
    const heights = layout.map((r) => Math.max(1, Math.ceil(r.imgs.length / COLS)) * CELL + 8);
    const canvas = document.createElement('canvas');
    canvas.width = LABEL + COLS * CELL + 8;
    canvas.height = heights.reduce((a, b) => a + b, 0) || 10;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    let y = 0;
    layout.forEach((r, i) => {
        const h = heights[i];
        ctx.fillStyle = r.color;
        ctx.fillRect(0, y, LABEL, h);
        const m = r.color.match(/\d+/g) || [128, 128, 128];
        const lum = 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2];
        ctx.fillStyle = lum > 140 ? '#222222' : '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let size = 44;
        ctx.font = `700 ${size}px "Segoe UI", Arial, sans-serif`;
        while (ctx.measureText(r.name).width > LABEL - 16 && size > 12) {
            size -= 2;
            ctx.font = `700 ${size}px "Segoe UI", Arial, sans-serif`;
        }
        ctx.fillText(r.name, LABEL / 2, y + h / 2);

        r.imgs.forEach((img, k) => {
            const x = LABEL + 4 + (k % COLS) * CELL + 3;
            const yy = y + 4 + Math.floor(k / COLS) * CELL + 3;
            const side = CELL - 6;
            const stretch = img.classList.contains('tlm-stretch');
            const iw = img.naturalWidth || side;
            const ih = img.naturalHeight || side;
            if (stretch) {
                ctx.drawImage(img, x, yy, side, side);
            } else {
                // image entière, centrée dans la case (comme à l'écran)
                const k2 = Math.min(side / iw, side / ih);
                const dw = iw * k2;
                const dh = ih * k2;
                ctx.fillStyle = '#444';
                ctx.fillRect(x, yy, side, side);
                ctx.drawImage(img, x + (side - dw) / 2, yy + (side - dh) / 2, dw, dh);
            }
        });
        ctx.fillStyle = bg;
        ctx.fillRect(0, y + h - 4, canvas.width, 4);
        y += h;
    });

    canvas.toBlob(async (blob) => {
        // Dans l'appli Tauri : « Enregistrer sous » natif (le téléchargement du navigateur n'y est pas fiable).
        if (window.__TAURI__ && window.__TAURI__.core) {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            try {
                const path = await window.__TAURI__.core.invoke('save_png', bytes);
                if (path) {
                    alert('Image enregistrée :\n' + path);
                }
            } catch (e) {
                alert("Échec de l'enregistrement : " + e);
            }
            return;
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'tierlist.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
}
