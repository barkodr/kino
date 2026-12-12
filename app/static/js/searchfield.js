// The search field and keyboard handling used by Search and filter boxes.
import { $, $$, TV, esc } from "./util.js";
import { ic } from "./icons.js";

// A TV opens its on-screen keyboard the moment a text box gets the selection, and on a page whose first stop is a search box that put the keyboard over
// the screen as soon as the page opened (and every time the remote passed over the box). The box is read only until OK is pressed on it (a read only box
// gets no keyboard), then it is made editable and selected again, which opens the keyboard. OK on an empty box opens it again after Back, the keyboard's
// own search key searches, and the box goes back to read only when it lets go
export function keyboardOnDemand(input) {
  if (!TV || !input) return;
  let opening = false;
  input.readOnly = true;
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || (!input.readOnly && input.value)) return;
    e.preventDefault(); e.stopPropagation();
    opening = true; input.readOnly = false; input.blur(); input.focus(); opening = false;
  }, true);
  input.addEventListener("blur", () => { if (!opening) input.readOnly = true; });
}

// The one search field used everywhere (Search, Movies and TV Shows, Live TV, Fix Match, Downloaded Media, the icon chooser).
// A real form with a search input and a Search button with the magnifier inside it on the right. Enter and the button both submit.
// On a TV the field and the button are two stops for the remote (OK on the field opens the keyboard, see keyboardOnDemand), and there is
// no clear button (the TV keyboard deletes). Elsewhere a clear button shows left of Search once there is text.
// o: { form, input, label, placeholder, value, big, cls, go (id of the Search button), mic, hidden }
export function searchField(o) {
  return `<form class="sf${o.big ? " big" : ""}${o.cls ? " " + o.cls : ""}"${o.form ? ` id="${o.form}"` : ""} role="search" action="#"${o.hidden ? " hidden" : ""}>
      <label class="sr" for="${o.input}">${esc(o.label || "Search")}</label>
      <input class="sf-in" id="${o.input}" type="search" name="q" enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        placeholder="${esc(o.placeholder || "Search")}" value="${esc(o.value || "")}">
      <span class="sf-btns">${TV ? "" : `<button class="sf-btn sf-x" type="button" aria-label="Clear" title="Clear"${o.value ? "" : " hidden"}>${ic("close")}</button>`}${o.mic ? `<button class="sf-btn mic-btn" id="micBtn" type="button" aria-label="Search by Voice" title="Search by Voice" hidden>${ic("mic")}</button>` : ""}<button class="sf-btn sf-go"${o.go ? ` id="${o.go}"` : ""} type="submit" aria-label="Search" title="Search">${ic("search")}</button></span></form>`;
}
// Shows the clear button when there is text and makes room for however many buttons show. onSubmit, if given, is what Enter and the
// button do (the page's own submit listener does the rest). Call again after showing or hiding a button (the mic)
export function wireSearch(form, onSubmit) {
  if (!form) return;
  const input = $(".sf-in", form), x = $(".sf-x", form);
  const sync = () => {
    if (x) x.hidden = !input.value;
    form.style.setProperty("--sf-n", $$(".sf-btn", form).filter((b) => !b.hidden).length);
  };
  if (!form.dataset.wired) {
    form.dataset.wired = "1";
    input.addEventListener("input", sync);
    if (x) x.addEventListener("click", () => { input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); });
    if (onSubmit) form.addEventListener("submit", (e) => { e.preventDefault(); onSubmit(e); });
  }
  sync();
}