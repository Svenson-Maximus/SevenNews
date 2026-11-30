(() => {
  const key = "sevennews-theme";
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let choice;
  try {
    choice = localStorage.getItem(key);
  } catch {
    choice = null;
  }

  function apply() {
    const dark = choice === "dark" || (choice !== "light" && systemTheme.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#151b18" : "#f8f7f3";
    document.querySelector("#theme-toggle")?.setAttribute("aria-pressed", String(dark));
  }

  apply();
  systemTheme.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", () => {
    const toggle = document.querySelector("#theme-toggle");
    toggle.hidden = false;
    apply();
    toggle.addEventListener("click", () => {
      choice = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(key, choice);
      } catch {
        // Keep the choice for this page when the browser blocks storage.
      }
      apply();
    });
  });
})();
