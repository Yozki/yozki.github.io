/* Loaded in the head, before anything is drawn, so the page never flashes in the wrong colors. */
globalThis.beelTheme ??= (() => {
  const system = matchMedia("(prefers-color-scheme: dark)");
  const key = "beel.look";
  let chosen = null;
  try { chosen = localStorage.getItem(key); } catch { /* Private windows can refuse. */ }

  const isDark = () => (chosen ? chosen === "dark" : system.matches);
  const show = () => {
    document.documentElement.dataset.theme = isDark() ? "dark" : "light";
  };
  /** Only a choice that differs from the computer's own setting is kept. Otherwise the page follows the computer. */
  const toggle = () => {
    const next = isDark() ? "light" : "dark";
    chosen = next === (system.matches ? "dark" : "light") ? null : next;
    try { if (chosen) localStorage.setItem(key, chosen); else localStorage.removeItem(key); } catch { /* It lasts until the page closes. */ }
    show();
  };
  system.addEventListener("change", show);
  show();
  return { isDark, toggle, onSystemChange: (listener) => system.addEventListener("change", listener) };
})();
