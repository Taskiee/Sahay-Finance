// Phone menu for the app shell. On narrow screens the left menu collapses behind a Menu button
// (styled in theme.css); on wider screens the button is hidden and nothing changes.
(() => {
  const aside = document.querySelector(".app > aside");
  const nav = document.getElementById("navigation");
  if (!aside || !nav) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nav-toggle";
  button.setAttribute("aria-controls", "navigation");
  button.setAttribute("aria-expanded", "false");
  button.innerHTML = '<span aria-hidden="true"></span>Menu';
  aside.insertBefore(button, nav);
  const setOpen = open => {
    aside.classList.toggle("nav-open", open);
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => setOpen(!aside.classList.contains("nav-open")));
  // Choosing a page closes the menu; group headings (details) only expand.
  window.addEventListener("hashchange", () => setOpen(false));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && aside.classList.contains("nav-open")) { setOpen(false); button.focus(); }
  });
})();
