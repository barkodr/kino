// Home's own rows (Continue Watching, New Episodes) kept up to date in place.
import { $, $$, LW, TV, ago, app, clock, epLabel, esc, img, nice, reduceMotion } from "./util.js";
import { ic } from "./icons.js";
import { S, pl } from "./state.js";
import { sheet, toast } from "./ui.js";
import { api } from "./api.js";
import { revealShelf } from "./focus.js";
import { enhanceRows } from "./tv.js";
import { cardArt, extHref, tvCard, tvEp, wideTile } from "./tiles.js";
import { splashOff, splashUp } from "./player/loader.js";
import { playEpisode } from "./player/play2.js";
import { playFile } from "./player/play.js";


// ---------------------------------------------------------- Home's own rows, kept up to date in place
// New Episodes and Continue Watching change without anything being pressed: a new episode lands on the Storage Box (the library is scanned
// every few minutes), a show's episode list is asked again in the background and only then has its next episode. Home used to show those
// only after it was drawn again from scratch, and taking a card out did exactly that (the whole page, every row, the scroll and the remote's
// place). Now a card goes out on its own and these two rows are fetched again by themselves and changed card by card
export const HOME_CONT = new Map();  // what a Continue Watching card plays (data-cont -> the card's details)
const OWN_HTML = new WeakMap();  // card -> the markup it was made from, so an unchanged card is left alone
let HOME_T = null, HOME_AT = 0, HOME_TRIES = 0, REMOVING = 0;
export function ownNote(s) {
  if (s.style === "continue") s.items.forEach((t) => { if (!t.recent && (t.play || t.play_vid)) HOME_CONT.set(t.play_vid || t.play, t); });
  const sec = $(`section[data-own="${s.style}"]`, app);
  if (!sec) return;
  const by = new Map(s.items.map((t) => [ownKey(s, t), ownCard(s, t)]));
  $$("[data-k]", sec).forEach((el) => { if (by.has(el.dataset.k)) OWN_HTML.set(el, by.get(el.dataset.k)); });
}
const selfAnd = (root, sel) => (root.matches && root.matches(sel) ? [root] : []).concat($$(sel, root));
export function wireHomeCards(root) {
  // Taking something out of Continue Watching, it comes back if they start watching it again
  selfAnd(root, "[data-hide]").forEach((b) => b.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    cwRemove(b.closest("[data-k]") || b.closest(".tile"), b.dataset.hide);
  }));
  selfAnd(root, "[data-play]").forEach((a) => a.addEventListener("click", async (e) => {
    if (e.target.closest("[data-hide]")) return;
    e.preventDefault();
    if (a.dataset.play.startsWith("s")) return playFile(a.dataset.play, {});
    const tok = splashUp(null, "", "Getting the file ready", 2);
    const t = await api(`/api/title/${a.dataset.tid}`).catch((er) => { if (tok === S.PLAY_N) splashOff(); toast(er.message, 5000); return null; });
    if (!t || tok !== S.PLAY_N) return;
    const f = t.files.find((x) => x.id === a.dataset.play);
    playFile(a.dataset.play, { title: t, from: f && f.progress ? f.progress.pos : 0 });
  }));
  // A Continue Watching card plays its episode straight away (the one part way through, or the next one), the loading screen comes up at once.
  // It used to open the title page and Play there did it. Back from the player comes back here
  selfAnd(root, "[data-cont]").forEach((a) => a.addEventListener("click", (e) => {
    if (e.target.closest("[data-hide]")) return;
    const c = HOME_CONT.get(a.dataset.cont);
    if (!c) return;
    e.preventDefault();
    playCont(c);
  }));
}
// Where the remote (or the keyboard) goes when the card it is on goes away: the next card in the row, the one before it when it was the last,
// and when the row is empty the nearest card in the row below (or above)
function focusAfter(card) {
  const row = card.parentElement, sibs = $$(":scope > .tile, :scope > .fresh-card", row).filter((x) => x !== card && !x.classList.contains("tile-out"));
  const i = [...row.children].indexOf(card);
  const after = sibs.find((x) => [...row.children].indexOf(x) > i), before = sibs.reverse().find((x) => [...row.children].indexOf(x) < i);
  if (after || before) return after || before;
  const sec = row.closest("section"), mid = card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2;
  const near = (s) => {
    const cards = s ? $$(".row > .tile, .row > .fresh-card", s) : [];
    return cards.sort((x, y) => Math.abs(x.getBoundingClientRect().left + x.getBoundingClientRect().width / 2 - mid) - Math.abs(y.getBoundingClientRect().left + y.getBoundingClientRect().width / 2 - mid))[0];
  };
  for (let s = sec.nextElementSibling; s; s = s.nextElementSibling) { const c = near(s); if (c) return c; }
  for (let s = sec.previousElementSibling; s; s = s.previousElementSibling) { const c = near(s); if (c) return c; }
  return null;
}
// The other cards of a row slide over into the gap (FLIP: measured before and after, then eased from where they were)
function slideRow(row, change) {
  const kids = [...row.children], was = new Map(kids.map((k) => [k, k.getBoundingClientRect().left]));
  change();
  if (reduceMotion()) return;
  for (const k of row.children) {
    const w = was.get(k);
    if (w == null) continue;
    const dx = w - k.getBoundingClientRect().left;
    if (Math.abs(dx) < 1) continue;
    k.style.transition = "none"; k.style.translate = `${dx}px 0`;
    void k.offsetWidth;
    k.style.transition = "translate 0.24s cubic-bezier(.2,.8,.2,1)"; k.style.translate = "";
    setTimeout(() => { k.style.transition = ""; }, 300);
  }
}
// A whole row going away (its last card was taken out): it folds up instead of the rows below jumping
function foldSection(sec) {
  if (reduceMotion()) { sec.remove(); return; }
  sec.style.height = sec.offsetHeight + "px"; sec.style.overflow = "hidden";
  void sec.offsetHeight;
  sec.style.transition = "height 0.26s ease, margin 0.26s ease, opacity 0.2s"; sec.style.height = "0px"; sec.style.marginTop = "0px"; sec.style.opacity = "0";
  setTimeout(() => sec.remove(), 300);
}
// Takes one card out of Continue Watching in place: it fades out and the cards after it slide over, the remote moves to its neighbour, the
// rest of Home is not touched (no reload, no spinner, same scroll). Done straight away, it is put back with a message if the server says no
async function cwRemove(card, fid) {
  if (!card || !card.isConnected) return;
  const row = card.parentElement, sec = row.closest("section"), at = card.nextElementSibling;
  const had = card.contains(document.activeElement) || ((document.activeElement === document.body || !document.activeElement) && S.LAST_FOCUS === card);
  const to = had ? focusAfter(card) : null;
  const cont = card.dataset.cont, info = cont && HOME_CONT.get(cont);
  if (cont) HOME_CONT.delete(cont);
  REMOVING++;
  card.classList.add("tile-out");
  if (to) {
    to.focus({ preventScroll: true });
    if (TV && !row.contains(to)) revealShelf(to, true);
  }
  const out = new Promise((ok) => setTimeout(ok, reduceMotion() ? 0 : 180));
  let gone = false;
  out.then(() => {
    if (!card.classList.contains("tile-out")) return;  // put back already
    gone = true;
    slideRow(row, () => card.remove());
    if (!$(".tile, .fresh-card", row)) foldSection(sec);
  });
  try {
    await api("/api/continue/hide", { file_id: fid });
    toast("Removed from Continue Watching");
    homeSoon(1500);
  } catch (e) {
    // Back where it was, with the remote on it again if it had it
    await out;
    card.classList.remove("tile-out");
    if (gone) {
      if (!sec.isConnected) { sec.removeAttribute("style"); (app.querySelector("main.page") || app).insertBefore(sec, $(`section[data-own]`, app) && sec.dataset.own === "fresh" ? $(`section[data-own="continue"]`, app) : (app.querySelector("main.page") || app).firstElementChild); }
      slideRow(row, () => row.insertBefore(card, at && at.isConnected && at.parentElement === row ? at : null));
    }
    if (cont && info) HOME_CONT.set(cont, info);
    if (had) card.focus({ preventScroll: true });
    toast(e && e.message === "Unknown file" ? "That's already gone from Continue Watching" : "Couldn't remove it, try again", 4000);
  } finally {
    REMOVING--;
  }
}
// Fetches the two rows again a moment from now (only them, not Home)
function homeSoon(ms) { clearTimeout(HOME_T); HOME_T = setTimeout(homeMine, ms); }
const onHome = () => location.hash.split("?")[0] === "#/home" && !!$("section[data-own], main.under-hero", app);
async function homeMine() {
  const n = S.ROUTE_N;
  if (!onHome() || document.hidden || !pl.el.hidden) return;
  if (REMOVING) return homeSoon(1500);
  HOME_AT = Date.now();
  let r;
  try { r = await api("/api/home/mine"); } catch (_) { return; }
  if (n !== S.ROUTE_N || !onHome()) return;
  if (REMOVING) return homeSoon(1500);
  patchOwn(r.shelves || []);
  // A show's episode list is still being asked again: once more in a few seconds, a few times at most
  if (r.refreshing && HOME_TRIES++ < 4) homeSoon(4000);
}
// Every 5 minutes while Home is open and on screen, and when it comes back on screen after a while (the TV was on another app)
const HOME_EVERY = 5 * 60 * 1000;
export function homeWatch(n, refreshing) {
  HOME_AT = Date.now(); HOME_TRIES = 0;
  clearTimeout(HOME_T);
  if (refreshing) homeSoon(4000);
  const tick = () => {
    if (n !== S.ROUTE_N) return;
    if (Date.now() - HOME_AT >= HOME_EVERY - 1000) homeMine();
    setTimeout(tick, HOME_EVERY);
  };
  setTimeout(tick, HOME_EVERY);
}
// Brings one of the two rows up to date card by card. A card that didn't change stays the same element (its picture, its place, the remote on
// it), new ones go in where the server has them, gone ones go out. Nothing visible moves: the card the remote is on (or the row on screen)
// stays where it was on the screen, sideways and up and down
function patchOwn(shelves) {
  const main = app.querySelector("main.page");
  if (!main) return;
  const act = document.activeElement && document.activeElement !== document.body && app.contains(document.activeElement) ? document.activeElement : null;
  // What stays put on screen: the focused thing, or else the first row whose top is on screen
  const pin = act || $$("section", main).find((x) => x.getBoundingClientRect().bottom > 0) || null;
  const pinTop = pin ? pin.getBoundingClientRect().top : 0;
  const pinRow = act && act.closest(".row"), pinLeft = pinRow ? act.getBoundingClientRect().left : 0;
  for (const style of ["fresh", "continue"]) {
    const s = shelves.find((x) => x.style === style);
    let sec = $(`section[data-own="${style}"]`, main);
    if (!s || !s.items.length) {
      if (sec && !(act && sec.contains(act))) sec.remove();
      else if (sec) { const to = focusAfter(act.closest("[data-k]") || act); if (to) to.focus({ preventScroll: true }); sec.remove(); }
      continue;
    }
    if (!sec) {
      const tmp = document.createElement("div");
      tmp.innerHTML = style === "fresh" ? freshShelf(s) : `<section class="shelf" data-own="continue" aria-label="${esc(s.title)}"><h2 class="section-title">${esc(s.title)}${TV ? ` <span class="from">Hold OK to remove</span>` : ""}</h2>
          <div class="row wide${TV ? " tvc-row" : ""}">${s.items.map((t) => ownCard(s, t)).join("")}</div></section>`;
      sec = tmp.firstElementChild;
      // The server's order: New Episodes first, then Continue Watching, then everything else
      const before = style === "fresh" ? $('section[data-own="continue"]', main) || main.firstElementChild : ($('section[data-own="fresh"]', main) || {}).nextElementSibling || main.firstElementChild;
      main.insertBefore(sec, before || null);
      wireHomeCards(sec);
      enhanceRows(sec);
      if (style === "continue") ownNoteItems(s);
      ownNote(s);
      continue;
    }
    const row = $(".row", sec);
    const want = s.items.map((t) => [ownKey(s, t), ownCard(s, t)]);
    const keep = new Set(want.map((w) => w[0]));
    const old = new Map($$(":scope > [data-k]", row).map((el) => [el.dataset.k, el]));
    for (const [k, el] of old) {
      if (keep.has(k)) continue;
      if (act && el.contains(act)) { const to = focusAfter(el); if (to) to.focus({ preventScroll: true }); }
      el.remove();
    }
    let prev = null;
    for (const [k, html] of want) {
      let el = old.get(k);
      if (el && OWN_HTML.get(el) !== html) {
        const tmp = document.createElement("div"); tmp.innerHTML = html;
        const nu = tmp.firstElementChild, focused = el.contains(document.activeElement);
        el.replaceWith(nu); wireHomeCards(nu); el = nu;
        if (focused) nu.focus({ preventScroll: true });
      } else if (!el) {
        const tmp = document.createElement("div"); tmp.innerHTML = html;
        el = tmp.firstElementChild; wireHomeCards(el);
      }
      OWN_HTML.set(el, html);
      const there = prev ? prev.nextElementSibling : row.firstElementChild;
      if (there !== el) { const f = el.contains(document.activeElement) && document.activeElement; row.insertBefore(el, there); if (f && document.activeElement !== f) f.focus({ preventScroll: true }); }
      prev = el;
    }
    if (style === "continue") { for (const k of [...HOME_CONT.keys()]) HOME_CONT.delete(k); ownNoteItems(s); }
  }
  // Keeps the remote's card (or the row on screen) where it was
  if (pin && pin.isConnected) {
    const dy = pin.getBoundingClientRect().top - pinTop;
    if (Math.abs(dy) > 1) window.scrollBy({ top: dy, behavior: "instant" });
    if (pinRow && act.isConnected && pinRow.contains(act)) { const dx = act.getBoundingClientRect().left - pinLeft; if (Math.abs(dx) > 1) pinRow.scrollLeft += dx; }
  }
}
const ownNoteItems = (s) => s.items.forEach((t) => { if (!t.recent && (t.play || t.play_vid)) HOME_CONT.set(t.play_vid || t.play, t); });

async function playCont(c) {
  const art = { background: c.background, logo: c.logo }, name = c.name;
  if (c.play_vid) return playEpisode(c.play_vid, { season: c.season, episode: c.episode }, "series", { art, name });
  const tok = splashUp(art, name, "Getting the file ready", 2);
  if (String(c.play).startsWith("s")) return playFile(c.play, { from: c.play_from || 0, chain: true, art, name });
  const t = await api(`/api/title/${c.id}`).catch(() => null);
  if (tok !== S.PLAY_N) return;
  playFile(c.play, { title: t || undefined, from: c.play_from || 0, chain: true, art, name });
}

// New episodes for shows in My List, shown big at the top of Home so they're hard to miss
export function freshShelf(s) {
  // On a TV the same cards as Continue Watching, the show's name written on the card and "S2 E4 · Episode title" under it
  return `<section class="shelf fresh" data-own="fresh" aria-label="${esc(s.title)}"><h2 class="section-title">${esc(s.title)}</h2>
      <div class="row ${TV ? "wide fresh-row tvc-row" : "fresh-row"}">${s.items.map((t) => ownCard(s, t)).join("")}</div></section>`;
}
function freshCard(t) {
  if (TV) return tvCard(t, { cls: "fresh-card", fresh: true, play: t.file_id, pill: t.new_kind === "season" ? "New season" : `${t.new_count} New`,
    sub: [t.season != null || t.episode != null ? tvEp(t) : "", t.ep_name ? nice(t.ep_name) : ""].filter(Boolean).join(" · ") });
  return `<a class="fresh-card" href="#/title/${t.id}" data-play="${t.file_id}" data-tid="${t.id}">
        <div class="fresh-bg">${cardArt(t, { thumbFirst: true, w: 640 })}</div>
        <div class="fresh-body">
          <span class="fresh-pill">${t.new_kind === "season" ? `Season ${t.season} is out` : `${t.new_count} New Episode${t.new_count === 1 ? "" : "s"}`}</span>
          ${t.logo ? `<img class="fresh-logo" src="${img(t.logo, 1, LW())}" alt="${esc(t.name)}" data-fallback="text" data-cls="fresh-name">` : `<div class="fresh-name">${esc(t.name)}</div>`}
          <div class="fresh-ep">${esc(epLabel(t.season, t.episode))}${t.ep_name ? ` · ${esc(nice(t.ep_name))}` : ""}</div>
          <span class="btn primary small fresh-play">${ic("play")} Play</span>
        </div></a>`;
}
// A Continue Watching card: something part way through (with its bar and the way to take it out), or one played lately
function contCard(t) {
  if (t.recent) return wideTile(t, { href: t.stream ? extHref(t) : undefined, sub: [t.kind === "series" && t.season != null ? epLabel(t.season, t.episode) : "", ago(t.last)].filter(Boolean).join(" · "),
    tvc: [tvEp(t), ago(t.last)].filter(Boolean).join(" · ") });
  return wideTile(t, { progress: t.dur ? t.pos / t.dur : 0, hide: t.file_id, href: t.stream ? extHref(t) : undefined, cont: t.play_vid || t.play,
    sub: t.kind === "series" ? `${epLabel(t.season, t.episode)}${t.next_episode ? " · Next episode" : t.dur ? ` · ${clock(t.dur - t.pos)} left` : ""}` : `${clock(t.dur - t.pos)} left`,
    tvc: `${tvEp(t)}${t.kind === "series" && t.next_episode ? " · Next episode" : t.dur ? ` · ${clock(t.dur - t.pos)} left` : ""}` });
}
// The cards of the profile's own rows (New Episodes, Continue Watching) carry a key for the title, so the rows can be brought up to date in
// place (a card taken out, one added) without drawing Home again. The key is the first data attribute, focusKey finds the card again by it
const ownKey = (s, t) => s.style === "fresh" ? `f:${t.id}` : `c:${t.recent ? "r:" : ""}${t.id || t.imdb || t.ext || t.file_id}`;
export const ownCard = (s, t) => (s.style === "fresh" ? freshCard(t) : contCard(t)).replace(/^\s*<a /, `<a data-k="${esc(ownKey(s, t))}" `);

export function start_home_own_1() {

  // Taking something out of Continue Watching on a tv: hold OK on the card (or press the remotes menu button), like the
  // streaming apps do. A quick press still plays it
  if (TV) {
    let hold = null, sheetAt = 0, heldOpen = false;
    const cwSheet = (el) => {
      sheetAt = Date.now();
      // The key that opened this is still down and keeps pressing (it pressed Cancel, then Play on whatever got focus next), so until it is let go
      // no Enter or click does anything, a safety timer lets go for a remote that never sends the release
      heldOpen = true;
      setTimeout(() => (heldOpen = false), 6000);
      const sh = sheet(`<h2>${esc(el.dataset.cwname || "This")}</h2><p class="secondary">Remove it from Continue Watching? It comes back if you start watching it again.</p>
        <div class="actions end"><button class="btn secondary" id="cwNo">Cancel</button><button class="btn primary" id="cwYes">Remove</button></div>`);
      const no = $("#cwNo", sh.el); no.onclick = sh.close;
      setTimeout(() => no.focus(), 60);
      $("#cwYes", sh.el).onclick = async () => {
        sh.close();
        // Only this card goes, in place (cwRemove), Home is not drawn again
        cwRemove(el.closest("[data-k]") || el, el.dataset.cw);
      };
    };
    document.addEventListener("click", (e) => { if (heldOpen) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    document.addEventListener("keydown", (e) => {
      // The player is over the page: the focus can still be on the card that started it (the web player does not take it), and a Select there was taken as
      // "hold OK on the card", so it never reached the player (it did not pause) and the key coming up pressed the card again. Not while the player is up
      if (!pl.el.hidden) return;
      // The key you are still holding when the sheet opens keeps repeating, it must not press a button in it
      if (e.key === "Enter" && (heldOpen || (e.repeat && Date.now() - sheetAt < 900))) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      const el = !S.sheetClose && e.target.closest && e.target.closest("[data-cw]");
      if (!el) return;
      if (e.key === "ContextMenu") { e.preventDefault(); return cwSheet(el); }
      if (e.key !== "Enter") return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat || hold) return;
      hold = { el, fired: false, t: setTimeout(() => { hold.fired = true; cwSheet(el); }, 550) };
    }, true);
    document.addEventListener("keyup", (e) => {
      if (!pl.el.hidden) { if (hold) { clearTimeout(hold.t); hold = null; } return; }
      if (e.key === "Enter" && heldOpen) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (hold) { clearTimeout(hold.t); hold = null; }
        setTimeout(() => (heldOpen = false), 150);
        return;
      }
      if (e.key !== "Enter" || !hold) return;
      const h = hold; hold = null; clearTimeout(h.t);
      if (!h.fired && document.contains(h.el)) h.el.click();
    }, true);
  }
}


export function start_home_own_2() {
  document.addEventListener("visibilitychange", () => { if (!document.hidden && onHome() && Date.now() - HOME_AT > 60000) homeSoon(300); });
}
