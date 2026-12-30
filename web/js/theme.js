// Vor dem ersten Zeichnen, damit nichts aufblitzt. Voreinstellung ist dunkel.
try { document.documentElement.dataset.theme = localStorage.getItem('tvm-theme') === 'hell' ? 'light' : 'dark'; } catch { document.documentElement.dataset.theme = 'dark'; }
