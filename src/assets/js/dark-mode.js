// Thème clair par défaut (comme TierMaker) ; le bouton bascule vers le thème sombre.
function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    const dark = document.body.classList.contains('dark-mode');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    updateDarkModeButton(dark);
}

function updateDarkModeButton(dark) {
    const button = document.getElementById('darkModeToggle');
    button.innerHTML = dark ? '<i class="fas fa-sun"></i> Thème clair' : '<i class="fas fa-moon"></i> Thème sombre';
}

function initDarkMode() {
    const dark = localStorage.getItem('theme') === 'dark';
    document.body.classList.toggle('dark-mode', dark);
    updateDarkModeButton(dark);
}

document.addEventListener('DOMContentLoaded', () => {
    initDarkMode();
    document.getElementById('darkModeToggle').addEventListener('click', toggleDarkMode);
});
