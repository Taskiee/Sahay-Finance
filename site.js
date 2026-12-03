// Sahay Finance website: mobile menu and a signed-in shortcut. No tracking, no third-party code.
(() => {
  const header = document.querySelector(".site-header");
  const toggle = document.querySelector(".menu-toggle");
  if (header && toggle) {
    toggle.addEventListener("click", () => {
      const open = header.classList.toggle("menu-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && header.classList.contains("menu-open")) {
        header.classList.remove("menu-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
  }
  // Someone already signed in on this browser goes straight to their businesses.
  try {
    const signedIn = Object.keys(localStorage).some(key => /^sb-.+-auth-token$/.test(key));
    if (signedIn) document.querySelectorAll("[data-signin]").forEach(link => {
      link.textContent = "Open Sahay";
      link.setAttribute("href", "signin.html#choose");
    });
  } catch { /* storage unavailable: keep the default links */ }
})();
