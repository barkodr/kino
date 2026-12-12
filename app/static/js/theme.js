// Light and dark appearance.
import { $$ } from "./util.js";
import { ic } from "./icons.js";
import { ME } from "./state.js";


// ---------------------------------------------------------- shell
// ---------------------------------------------------------- appearance, follows the device unless the person picks one
const THEME_KEY = "kino-theme";
const getTheme = () => { try { return localStorage.getItem(THEME_KEY) || "dark"; } catch (_) { return "dark"; } };
function applyTheme(t = getTheme()) {
  if (t === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#000000" : "#ffffff";
}
function setTheme(t) { try { localStorage.setItem(THEME_KEY, t); } catch (_) {} applyTheme(t); }
export const themePicker = (id) => `<div class="theme-pick" role="radiogroup" aria-label="Appearance" id="${id}">${[["auto", "Automatic", "auto"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]]
  .map(([v, l, i]) => `<button role="radio" aria-checked="${getTheme() === v}" data-theme-set="${v}" title="${l}">${ic(i)}<span>${l}</span></button>`).join("")}</div>`;
export function wireThemePicker(root) {
  $$("[data-theme-set]", root).forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    setTheme(b.dataset.themeSet);
    $$("[data-theme-set]").forEach((x) => x.setAttribute("aria-checked", x.dataset.themeSet === b.dataset.themeSet));
  }));
}

// ---------------------------------------------------------- router
export const applyPrefs = () => document.body.classList.toggle("blur-watched", !!(ME.profile && ME.profile.prefs && ME.profile.prefs.blur_watched));

export function start_theme() {
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme());
}
