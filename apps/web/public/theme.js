// Runs before the first paint so a dark window never flashes white. See stores/ui-store.ts.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('obscura:theme');
  } catch (e) {
    // Storage is switched off: follow the computer's setting.
  }
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
