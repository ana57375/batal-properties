// Applies the saved light/dark theme before the first paint (avoids a white flash).
(function () {
  try {
    var t = localStorage.getItem('bp-theme') || 'system';
    var dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  } catch (_) { // storage unavailable
  }
}());
