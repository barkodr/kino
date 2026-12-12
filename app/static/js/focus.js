// Remembering and putting back where the remote was.
import { $, $$, TV, app } from "./util.js";
import { S } from "./state.js";


// ---------------------------------------------------------- polling
// Finds the same control again after a redraw. It used to look for the first thing on the page with the same text,
// so with the same film in two rows a background refresh (admins get one every few seconds on Home) threw the
// remote over to the other row without scrolling to it. Now it only steps in when focus actualy got lost, and
// looks in the same row first
export function focusKey(el) {
  if (!el || el === document.body || !app.contains(el)) return null;
  const k = { el, tag: el.tagName, text: el.textContent.trim() };
  if (el.id) k.sel = `#${CSS.escape(el.id)}`;
  else {
    const d = Object.keys(el.dataset).find((x) => x !== "poster");
    if (d) k.sel = `[data-${d.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase())}="${CSS.escape(el.dataset[d])}"]`;
  }
  const sec = el.closest("section[aria-label]");
  if (sec) {
    k.sec = sec.getAttribute("aria-label");
    const same = $$(k.tag, sec);
    k.idx = same.indexOf(el);
  }
  if (el.dataset.tid) k.tid = el.dataset.tid;
  return k;
}
export function findFocus(k) {
  if (k.el.isConnected) return k.el;
  const scope = (k.sec && $$("section[aria-label]", app).find((x) => x.getAttribute("aria-label") === k.sec)) || app;
  let el = k.sel ? $(k.sel, scope) : null;
  if (!el && scope !== app && k.idx >= 0) { const c = $$(k.tag, scope)[k.idx]; if (c && c.textContent.trim() === k.text) el = c; }
  if (!el) el = $$(k.tag, scope).find((x) => x.textContent.trim() === k.text);
  // A card whose words changed (New Episodes moves on to the next episode once one is played): the same title, or on a TV the card in the same place
  if (!el && k.tid) el = $(`[data-tid="${CSS.escape(k.tid)}"]`, scope);
  if (!el && TV && scope !== app && k.idx >= 0) { const all = $$(k.tag, scope); el = all[Math.min(k.idx, all.length - 1)] || null; }
  return el || null;
}
export function refocus(k) {
  if (!k) return;
  const a = document.activeElement;
  // Still on something real (the same thing, or wherever the remote went while this was loading), leave it be
  if (a && a !== document.body && a.isConnected) return;
  if (k.el.isConnected) { k.el.focus({ preventScroll: true }); return; }
  const el = findFocus(k);
  if (!el) return;
  el.focus({ preventScroll: true });
  // A redrawn row starts scrolled back to the start, so the card gets brought back into view
  const row = el.closest(".row");
  if (row) { const er = el.getBoundingClientRect(), rr = row.getBoundingClientRect(); if (er.left < rr.left || er.right > rr.right) row.scrollLeft += er.left - rr.left - (rr.width - er.width) / 2; }
}

// ---------------------------------------------------------- android app and tv remotes
// The android app adds KinoAndroid to the user agent and gives the page a small bridge. On tvs (KinoTV) the
// remote's arrows move focus around the page like on apple tv, the browser itself cant do that

// The last thing that had focus in each row of pills, so coming back to the row lands on it instead of whichever pill is nearest sideways
export const LAST_IN = new WeakMap();
// The last card that had focus in each row of cards (row memory for Up and Down, see shelfTarget), and the last thing in the page that had it, so
// a remote press after the focus got lost (the player closed, a dialog went away) carries on from there instead of jumping to the top
const ROW_MEM = new WeakMap();

export const onScreen = (el) => { const b = el.getBoundingClientRect(); return b.width > 2 && b.height > 2 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth; };
// Which card Up or Down lands on in the next row of cards. The rule: the card whose middle is nearest to the middle of the card you are on
// (measured at the cards' resting size), out of the cards you can see in that row. Row memory: the card you last had in that row wins when
// it is in view and only a little further off (up to half its width), so Down and then Up comes back to the same card. A card scrolled out
// at the side, under the sidebar or without a size is never picked while one in view is there. Gives the cards best first
export function shelfTarget(pool, ax, sideRight) {
  const mid = (el) => { const b = el.getBoundingClientRect(); return b.left + b.width / 2; };
  const shown = pool.filter((el) => {
    const b = el.getBoundingClientRect(), row = el.closest(".row"), rb = row ? row.getBoundingClientRect() : { left: 0, right: innerWidth };
    const l = Math.max(rb.left, sideRight, 0), r = Math.min(rb.right, innerWidth);
    return b.width > 2 && b.height > 2 && Math.min(b.right, r) - Math.max(b.left, l) >= b.width * 0.6;
  });
  const list = (shown.length ? shown : pool).slice().sort((x, y) => Math.abs(mid(x) - ax) - Math.abs(mid(y) - ax));
  const row = list[0] && list[0].closest(".row"), mem = row && ROW_MEM.get(row);
  if (mem && mem !== list[0] && list.includes(mem) && Math.abs(mid(mem) - ax) <= Math.abs(mid(list[0]) - ax) + mem.getBoundingClientRect().width / 2) list.unshift(...list.splice(list.indexOf(mem), 1));
  return list.concat(pool.filter((x) => !list.includes(x)));
}
// Puts a row of cards fully in view after Up or Down: its title just inside the TV's safe area at the top (5% of the height, a TV may crop the
// edge), the cards and their names below it, the same place every time. One movement, worked out from where things are in the page, so a
// scroll still running from the last press doesn't throw it off. A row taller than the screen keeps the card itself in view instead.
// The glide is done here frame by frame toward a target worked out again every frame, so something that moves the row while it scrolls (a
// picture loading, a card shrinking back, a row getting more cards) can't stop it half way or need a second jump. The browser's own smooth
// scroll got cut short like that, then the row stayed cut off at the bottom of the screen. A check once it has stopped catches anything later
let REVEAL_N = 0;
export function revealShelf(el, smooth) {
  const where = () => {
    const sh = el.closest(".shelf"), h = sh && sh.querySelector("h2"), hb = h && h.getBoundingClientRect();
    const b = el.getBoundingClientRect(), safe = Math.round(innerHeight * 0.05), zoom = b.height * 0.06;  // room for the focused card's zoom
    const top = Math.min(hb && hb.height ? hb.top : b.top, b.top - zoom), bottom = b.bottom + zoom;
    let dy = top - safe;
    if (bottom - dy > innerHeight - safe) dy = bottom - (innerHeight - safe);
    return Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, Math.round(scrollY + dy)));
  };
  // Sideways the card goes fully into its row's window, straight away
  const row = el.closest(".row");
  if (row) {
    const rb = row.getBoundingClientRect(), b = el.getBoundingClientRect(), cs = getComputedStyle(row);
    const pl = parseFloat(cs.scrollPaddingLeft) || 0, pr = parseFloat(cs.scrollPaddingRight) || 0;
    if (b.left < rb.left + pl) row.scrollLeft -= rb.left + pl - b.left;
    else if (b.right > rb.right - pr) row.scrollLeft += b.right - (rb.right - pr);
  }
  const n = ++REVEAL_N, from = scrollY, t0 = performance.now(), ms = 260;
  const jump = (y) => window.scrollTo({ top: y, behavior: "instant" });
  const check = () => { if (n === REVEAL_N && document.activeElement === el) { const y = where(); if (Math.abs(y - scrollY) > 3) jump(y); } };
  if (!smooth) { jump(where()); setTimeout(check, 300); return; }
  const step = (now) => {
    if (n !== REVEAL_N) return;  // a newer press took over, it carries on from wherever this got to
    const p = Math.max(0, Math.min(1, (now - t0) / ms)), ease = 1 - Math.pow(1 - p, 3), to = where();
    jump(Math.round(from + (to - from) * ease));
    if (p < 1) requestAnimationFrame(step); else setTimeout(check, 500);
  };
  requestAnimationFrame(step);
}
// Every page entry gets stamped once it is drawn. Going back or forward lands on a stamped entry, a new link or address has none yet (popstate fires
// for those as well so it can't tell them apart). BACK_UNTIL is for the places that send the app back by hand

export const wasHere = () => { try { return !!(history.state && history.state.kino) || Date.now() < S.BACK_UNTIL; } catch (_) { return false; } };

export function start_focus() {
  document.addEventListener("focusin", (e) => {
    const t = e.target, g = t.closest && t.closest(".chips"); if (g) LAST_IN.set(g, t);
    const r = t.closest && t.closest(".row"); if (r) ROW_MEM.set(r, t);
    if (app.contains(t)) S.LAST_FOCUS = t;
  });
}
