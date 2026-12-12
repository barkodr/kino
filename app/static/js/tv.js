// TV only helpers: picture recycling, row arrows, dropdowns.
import { $, $$, LITE, TV, app, esc, reduceMotion } from "./util.js";
import { ic } from "./icons.js";
import { S, pl } from "./state.js";
import { sheet } from "./ui.js";


// ---------------------------------------------------------- picture recycling on tvs
// A fire tv keeps every picture it has shown decoded in memory, and a page with a few hundred posters runs it out
// of memory and the page crashes. Pictures more than about a screen away get swapped for an empty one and come
// back when you get close again, so only what's around the screen is ever held. Computers and phones skip this
export const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
let RECYCLE_T = null;

export function recycle() {
  if (!LITE && !S.RECYCLE_TIGHT) return;
  const vw = innerWidth * (S.RECYCLE_TIGHT ? 0.2 : 1), vh = innerHeight * (S.RECYCLE_TIGHT ? 0.2 : 1);
  for (const im of app.getElementsByTagName("img")) {
    const r = im.getBoundingClientRect();
    const far = r.bottom < -vh * 1.2 || r.top > vh * 2.2 || r.right < -vw * 0.8 || r.left > vw * 1.8;
    if (far && !im.dataset.parked && im.complete && im.getAttribute("src") && !im.getAttribute("src").startsWith("data:")) {
      im.dataset.parked = im.getAttribute("src");
      im.src = BLANK;
    } else if (!far && im.dataset.parked) {
      im.src = im.dataset.parked;
      delete im.dataset.parked;
    }
  }
}
export const recycleSoon = () => { clearTimeout(RECYCLE_T); RECYCLE_T = setTimeout(recycle, 250); };

// ---------------------------------------------------------- side scrolling rows
// A mouse without a trackpad cant scroll sideways, so rows get arrow buttons like netflix when you point at them.
// The mouse wheel also scrolls a row sideways while the pointer is over its arrows. Touch screens and tvs dont get them
const FINE = matchMedia("(hover: hover) and (pointer: fine)");
export function enhanceRows(root = app) {
  if (TV || !FINE.matches) return;
  $$(".row, .episodes", root).forEach((row) => {
    if (row.parentElement.classList.contains("row-wrap")) return;
    const wrap = document.createElement("div");
    wrap.className = "row-wrap";
    row.parentNode.insertBefore(wrap, row);
    wrap.appendChild(row);
    wrap.insertAdjacentHTML("beforeend", `<button class="row-arrow l" tabindex="-1" aria-label="Scroll left">${ic("chevronL")}</button><button class="row-arrow r" tabindex="-1" aria-label="Scroll right">${ic("chevronR")}</button>`);
    const [l, r] = $$(".row-arrow", wrap);
    const upd = () => {
      const max = row.scrollWidth - row.clientWidth - 4;
      l.classList.toggle("off", row.scrollLeft <= 4 || row.classList.contains("grid"));
      r.classList.toggle("off", row.scrollLeft >= max || row.classList.contains("grid"));
    };
    // Moves by whole tiles so nothing ends up cut in half at the edge
    const step = (dir) => {
      const tile = row.firstElementChild;
      const w = tile ? tile.getBoundingClientRect().width + parseFloat(getComputedStyle(row).columnGap || 18) : 300;
      const n = Math.max(1, Math.floor((row.clientWidth - 80) / w));
      row.scrollBy({ left: dir * n * w, behavior: reduceMotion() ? "auto" : "smooth" });
    };
    l.onclick = (e) => { e.preventDefault(); step(-1); };
    r.onclick = (e) => { e.preventDefault(); step(1); };
    [l, r].forEach((b) => b.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); row.scrollBy({ left: e.deltaY }); } }, { passive: false }));
    row.addEventListener("scroll", upd, { passive: true });
    wrap.addEventListener("mouseenter", upd);
    upd();
  });
}

// ---------------------------------------------------------- dropdowns on tvs
// The fire tv's own dropdown list is plain grey and sits wherever it wants, so on a tv each dropdown becomes a
// button that opens a Kino picker. The real select stays hidden underneath, so the page code works the same
export function tvSelects(root = app) {
  if (!TV) return;
  $$("select", root).forEach((sel) => {
    if (sel.dataset.tv) return;
    sel.dataset.tv = "1";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tv-select";
    btn.id = sel.id ? sel.id + "Btn" : "";
    const title = sel.getAttribute("aria-label") || (sel.closest("label") && $(".sr", sel.closest("label")) ? $(".sr", sel.closest("label")).textContent : "") || (sel.closest(".set-row") && $("b", sel.closest(".set-row")) ? $("b", sel.closest(".set-row")).textContent : "") || "Choose";
    const draw = () => { const o = sel.options[sel.selectedIndex]; btn.innerHTML = `<span>${esc(o ? o.text : "")}</span>${ic("chevron")}`; btn.setAttribute("aria-label", `${title}: ${o ? o.text : ""}`); };
    draw();
    sel.addEventListener("change", draw);
    sel.style.display = "none";
    sel.after(btn);
    btn.onclick = (e) => {
      e.preventDefault();
      const cur = sel.selectedIndex;
      const s = sheet(`<h2 class="pick-title">${esc(title)}</h2><div class="pick-list" role="listbox" aria-label="${esc(title)}">${[...sel.options].map((o, i) =>
        `<button class="pick-opt ${i === cur ? "on" : ""}" role="option" aria-selected="${i === cur}" data-i="${i}"><span class="pick-ck">${i === cur ? ic("check") : ""}</span><span>${esc(o.text)}</span></button>`).join("")}</div>`, { stack: !!btn.closest(".sheet-wrap") });
      s.el.classList.add("picker");
      $$(".pick-opt", s.el).forEach((b) => (b.onclick = () => {
        const i = Number(b.dataset.i);
        s.close();
        if (i !== cur) {
          sel.selectedIndex = i;
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        draw();
        btn.focus();
      }));
      // Starts on whatever is picked now, like apple tv
      setTimeout(() => { const on = $(".pick-opt.on", s.el) || $(".pick-opt", s.el); if (on) { on.focus({ preventScroll: true }); on.scrollIntoView({ block: "center" }); } }, 60);
    };
  });
}

export function start_tv() {
  if (LITE) {
    document.addEventListener("scroll", recycleSoon, { capture: true, passive: true });
    document.addEventListener("focusin", recycleSoon);
    setInterval(() => { if (document.hidden || !pl.el.hidden) return; recycle(); }, 4000);
  }

  if (TV) {
    // Parts of pages that load later (the admin bits of Settings, sheets) get there dropdowns swapped too
    let selT = null;
    new MutationObserver(() => { clearTimeout(selT); selT = setTimeout(() => tvSelects(document.body), 60); }).observe(document.body, { childList: true, subtree: true });
  }
}
