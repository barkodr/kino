// TV remote navigation, back, media keys.
import { $, $$, TV, app, reduceMotion } from "./util.js";
import { S, pl } from "./state.js";
import { closeSheet } from "./ui.js";
import { HV, closeTile } from "./trailers.js";
import { hideMenus, pos, wakeUi } from "./player/core.js";
import { LAST_IN, onScreen, revealShelf, shelfTarget } from "./focus.js";
import { closeEmbed, switchLive } from "./live_player.js";
import { closePlayer, seekTo } from "./player/session.js";
import { toggle } from "./player/controls.js";
import { closePop } from "./live.js";

function nav(e) {
  const dirs = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  const d = dirs[e.key];
  if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
  // Kino Wrapped moves the remote itself (wrapped.js): up reaches the close and sound buttons, down goes on to the next slide. This used to move the
  // focus by position and scroll the slides under it, so those buttons could not be reached
  if (document.querySelector(".kw")) return;
  let cur = document.activeElement;
  // Moving the text cursor, until it reaches the end of the text (right) or the start (left): then the remote moves on to the buttons next to the box
  if (cur && cur.matches("input[type=search], input[type=text], input:not([type])") && d[0] && cur.value) {
    const at = cur.selectionStart, to = cur.selectionEnd;
    if (at == null || (d[0] > 0 ? to < cur.value.length : at > 0)) return;
  }
  if (cur && cur.id === "scrub" && d[0]) return;   // the timeline seeks with left and right
  const playerOpen = !pl.el.hidden;
  // Watching live tv with the buttons hidden: left and right change channel (the focus sits on a hidden button so the
  // remote used to move that instead and the screen just looked wierd), up and down only bring the buttons back
  if (playerOpen && d[0] && pl.info && pl.info.live && pl.el.classList.contains("idle") && !$(".player .menu:not([hidden])")) { e.preventDefault(); e.stopImmediatePropagation(); switchLive(d[0]); return; }
  if (playerOpen && (!cur || !pl.el.contains(cur) || cur === pl.v) && d[0]) return;  // left and right seek
  // Holding a button on a slow tv sends keys faster than it can work out where focus goes, so the extra ones are dropped
  // A held button is not always flagged as a repeat: lots of remotes (infrared, bluetooth) send it as a stream of separate presses. So the same
  // direction again within a third of a second counts as held, whatever the flag says
  const now = performance.now();
  const held = e.repeat || (e.key === S.NAV_KEY && now - S.NAV_T < 350);
  S.NAV_KEY = e.key;
  if (held) {
    // A held key that queued up behind slow work (the keys are old by the time they get here) is dropped, or the selection kept running on after
    // the button was let go, and they are never closer than 80 ms
    if (now - e.timeStamp > 150 || now - S.NAV_T < 80) { e.preventDefault(); return; }
  }
  S.NAV_T = now;
  S.NAV_HELD = held;
  // An open dropdown keeps the remote inside it until it's closed, otherwise down could land on the page behind it
  const openMenu = cur && cur.closest && cur.closest(".menu:not([hidden])");
  const scope = S.sheetClose ? $$(".sheet-wrap").pop() : S.EMB ? S.EMB.el : S.TRAILER_VIEW ? S.TRAILER_VIEW.el : openMenu || (playerOpen ? pl.el : document);
  if (playerOpen) wakeUi();
  const items = $$('a[href], button, input, select, summary, [tabindex]:not([tabindex="-1"])', scope).filter((el) => {
    // Things inside a closed section can't take focus, only the section's own toggle can
    if (el.closest("details:not([open])") && el.tagName !== "SUMMARY") return false;
    // The little See All links in row headers get skipped, rows end with a card that does the same and is easy to land on
    if (el.disabled || el.closest("[hidden]") || el.closest('[aria-hidden="true"]') || el.closest(".hero-dots") || el.closest(".section-title")) return false;
    const r = el.getBoundingClientRect();
    // Asking the style of every item was slow on tvs, visibility hidden only comes from the fading hero slides (skipped
    // above) and the live tv timeline, and display none already has no size
    return r.width > 2 && r.height > 2 && !el.closest(".player.live .tl-row");
  });
  if (!items.length) return;
  e.preventDefault();
  // Focus got lost (back from the player, a dialog closed) while the card you were on is still on screen: the press moves on from that card.
  // It used to go to the hero's Play button at the top, so Down from New Episodes took two presses and left the row below cut off
  if ((!cur || cur === document.body || !cur.isConnected) && scope === document && !playerOpen && S.LAST_FOCUS && S.LAST_FOCUS.isConnected && items.includes(S.LAST_FOCUS) && onScreen(S.LAST_FOCUS)) cur = S.LAST_FOCUS;
  if (!cur || cur === document.body || !scope.contains(cur)) {
    const first = (playerOpen && $("#pPlay")) || $("[data-heroplay], .hero-slide.on .btn.primary, #pdPlay, #playMain", scope) || items.find((el) => !el.closest("#chrome")) || items[0];
    first.focus({ preventScroll: false });
    return;
  }
  // A favourite's star and dots sit on top of its picture so sideways keeps going tile to tile. Down from the tile steps
  // onto them (left and right swap between the two), up steps back to the tile, and down from them carries on below
  const fc = !openMenu && cur.closest && cur.closest(".fav-cell");
  if (fc) {
    const btns = $$(".fav-btn", fc), at = btns.indexOf(cur);
    // The star and dots are drawn on the top of the picture, so up from the card steps onto them and down from them is back on
    // the card. Down from the card leaves the row and up from the buttons does too, same as any other card
    if (at < 0 && cur.classList.contains("fav-tile") && d[1] < 0 && btns.length) return void btns[0].focus();
    if (at >= 0 && d[1] > 0) return void $(".fav-tile", fc).focus();
    if (at >= 0 && d[0]) {
      // Left and right swap between the star and the dots, past the end it carries on to the same button on the next card
      // so you stay on the buttons level, and at the very end of the row it stays put
      const to = at + d[0];
      if (to >= 0 && to < btns.length) return void btns[to].focus();
      const cells = $$(".fav-cell", fc.parentNode), nc = cells[cells.indexOf(fc) + d[0]];
      if (nc) { const nb = $$(".fav-btn", nc); (nb[d[0] > 0 ? 0 : nb.length - 1] || $(".fav-tile", nc)).focus(); }
      return;
    }
  }
  // Up and down from anywhere on a favourite measure from the whole card and never land on the favourites row its self,
  // the star sits on top of the picture so its own tile (and the tiles next to it) were counted as "below" the star,
  // thats why down from the star hit the tile and then down again jumped back up to the star
  // A card that has grown to play its trailer shrinks back first, so Up and Down measure from the card where it really sits (the grown card's
  // middle was further right, and Down landed on the second card of the next row)
  // The shrink is instant (no transition), or the card would still be measured wide half way through it
  if (d[1] && HV.tile && HV.tile === cur && cur.classList.contains("tile-open")) {
    const moving = cur.parentElement ? [...cur.parentElement.children, ...$$(".art", cur)] : [cur];
    moving.forEach((k) => (k.style.transition = "none"));
    closeTile();
    // Its held height goes now too (closeTile lets go of it a moment later, and the row below jumped then: by 84px on a 1080p screen)
    const art = $(".art", cur);
    cur.style.height = "";
    if (art) art.style.height = art.style.aspectRatio = "";
    void cur.offsetWidth;
    requestAnimationFrame(() => moving.forEach((k) => (k.style.transition = "")));
  }
  const a = (fc || cur).getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  // The sidebar is its own column: up and down stay inside it, and things tucked behind it aren't targets
  const side = $("#side"), inSide = !!(side && side.contains(cur));
  const sideRight = side && !playerOpen && !S.sheetClose ? side.getBoundingClientRect().right : -1;
  // Right at the end of a row stays put instead of jumping up into whatever row is above
  const curRow = d[0] > 0 && cur.closest && cur.closest(".row, .episodes, .chips, .toolbar");
  // Two steps like a tv's own focus engine: first the nearest line of things in that direction, then on that line the
  // one closest to where you are. Measured edge to edge, so a tall card further away never beats a button right next to you
  // Sideways along a row of cards only ever lands on another card, the little buttons under episodes (mark as
  // watched) used to catch the remote at the end of a season so it looked like the selection got lost
  const scrollRow = d[0] < 0 && cur.closest && cur.closest(".row, .episodes, .chips");
  const tileRow = d[0] && cur.classList && cur.classList.contains("tile") && cur.closest(".row, .episodes");
  const rowTiles = tileRow ? items.filter((el) => el !== cur && el.classList.contains("tile") && tileRow.contains(el) && (el.getBoundingClientRect().left - a.left) * d[0] > 0) : [];
  const cands = [];
  for (const el of items) {
    if (el === cur) continue;
    if (fc && d[1] && el.closest(".fav-cell")) continue;
    if (!fc && el.classList.contains("fav-btn")) continue;
    if (fc && d[1] > 0 && el.classList.contains("ch-opt")) continue;  // land on the channel itself, not its little menu button
    if (curRow && !curRow.contains(el)) continue;
    if (rowTiles.length && !rowTiles.includes(el)) continue;
    if (tileRow && d[0] > 0 && !el.classList.contains("tile")) continue;
    const elSide = !!(side && side.contains(el));
    if (d[1] && elSide !== inSide) continue;
    // Right stays out of the sidebar's own items, but works inside its profile menu (the Appearance buttons)
    if (d[0] > 0 && inSide && elSide && !openMenu) continue;
    const b = el.getBoundingClientRect();
    // Things tucked behind the sidebar aren't targets, except the cards of the row you are in that have been scrolled out to the left (they are
    // there, just off screen, and Left has to be able to bring them back)
    if (!elSide && scope === document && b.left + b.width / 2 < sideRight && !(scrollRow && scrollRow.contains(el))) continue;
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    if (d[0] ? (bx - ax) * d[0] <= 4 : (by - ay) * d[1] <= 4) continue;
    // How far away the next line is, and how far along it
    const gap = d[1] > 0 ? b.top - a.bottom : d[1] < 0 ? a.top - b.bottom : d[0] > 0 ? b.left - a.right : a.left - b.right;
    const overlap = d[1] ? Math.min(a.right, b.right) - Math.max(a.left, b.left) : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    const along = d[1] ? Math.abs(bx - ax) : Math.abs(by - ay);
    cands.push({ el, gap: Math.max(-8, gap), overlap, along });
  }
  // Ranked best first, if the first one won't take focus the next one gets it, so the remote never gets stuck
  let ranked = [];
  if (cands.length) {
    if (d[1]) {
      const near = Math.min(...cands.map((c) => c.gap));
      const line = cands.filter((c) => c.gap <= near + 24);
      line.sort((x, y) => (y.overlap > 0) - (x.overlap > 0) || x.along - y.along);
      const rest = cands.filter((c) => !line.includes(c)).sort((x, y) => x.gap - y.gap || x.along - y.along);
      ranked = line.concat(rest).map((c) => c.el);
    } else {
      // Sideways prefers things on the same row, then the closest
      cands.sort((x, y) => (y.overlap > 0) - (x.overlap > 0) || (x.gap + x.along * 2) - (y.gap + y.along * 2));
      // Left along a row of pills (or cards) stays in that row till theres nothing left of you in it. The sidebar items are wider than the
      // rail looks (there labels hide past its edge), so once the row had scrolled a pill under them the sidebar measured closer and
      // won, thats why Left jumped out to the menu half way back along the genres
      const mine = scrollRow ? cands.filter((c) => c.overlap > 0 && scrollRow.contains(c.el)) : [];
      ranked = (mine.length ? mine.concat(cands.filter((c) => !mine.includes(c))) : cands).map((c) => c.el);
    }
  }
  // Rows of cards (Home, search, a title's episodes) go by the order of the rows instead of measuring, the tv's zoom
  // made the measuring land on the wrong row now and then. It lands on the card in the next row nearest to you
  const rowOf = (el) => el.closest && el.closest(".shelf, .hist");
  const curShelf = d[1] && !inSide && scope === document && rowOf(cur);
  if (curShelf) {
    const shelves = $$(".shelf, .hist", app).filter((sh) => sh.getBoundingClientRect().height > 2 && $$("a[href], button", sh).some((x) => items.includes(x)));
    const i = shelves.indexOf(curShelf), nextShelf = shelves[i + d[1]];
    if (nextShelf) {
      const opts = items.filter((x) => nextShelf.contains(x));
      // History rows go play button to play button
      const same = cur.dataset && cur.dataset.hplay ? opts.filter((x) => x.dataset.hplay) : cur.dataset && cur.dataset.hdel ? opts.filter((x) => x.dataset.hdel) : opts.filter((x) => x.classList.contains("tile") || x.classList.contains("fresh-card"));
      const pool = shelfTarget(same.length ? same : opts, ax, sideRight);
      if (pool.length) ranked = pool.concat(ranked.filter((x) => !pool.includes(x)));
    }
  }
  // Up or down into a row of pills goes back to the pill that was last on, not the one nearest across
  if (d[1] && ranked.length) {
    const g = ranked[0].closest && ranked[0].closest(".chips"), mem = g && LAST_IN.get(g);
    if (g && mem && !g.contains(cur) && mem.isConnected && items.includes(mem)) ranked.unshift(mem);
  }
  let best = null;
  for (const el of ranked) { el.focus({ preventScroll: true }); if (document.activeElement === el) { best = el; break; } }
  // Going into the sidebar lands on the page you're on, not whichever item happened to be level with you
  if (best && d[0] < 0 && !inSide && side && side.contains(best)) {
    const here = $(".side-item[aria-current='page']", side);
    if (here && here.getBoundingClientRect().height > 2) { best = here; here.focus({ preventScroll: true }); }
  }
  if (best) {
    // Anything in the big picture at the top of a page scrolls the page right back up, so the logo and art stay in
    // view instead of the button being put in the middle of the screen
    const top = !playerOpen && !S.sheetClose && best.closest(".detail-hero, .hero");
    if (top && d[1]) window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
    // Up and down into a row of cards puts the whole row in view, its title included, at the same place every time
    else if (d[1] && scope === document && !playerOpen && best.closest(".shelf") && best.closest(".row")) revealShelf(best, !(reduceMotion() || S.NAV_HELD));
    // Sideways moves jump (a smooth scroll per press piled up while a button was held and kept going after it was let go), up and down glide
    else best.scrollIntoView({ block: d[1] ? "center" : "nearest", inline: "nearest", behavior: reduceMotion() || d[0] || S.NAV_HELD ? "auto" : "smooth" });
  }
}

export function start_remote() {
  if (TV) {
    document.body.classList.add("tv");
    // Focus scrolling keeps the selected thing 27px in from the top and bottom, a tv may crop the very edge of the picture
    document.documentElement.style.scrollPaddingBlock = "27px";
    document.addEventListener("keydown", nav, true);
  }
  // Back on a remote or phone closes whatever is on top first, the app goes back a page when this says no
  window.kinoBack = () => {
    if (closeEmbed()) return true;
    if (closePop()) return true;
    // An open dropdown on the page (the ... on a title) closes first and the remote goes back to its button
    const dd = $$(".menu.drop:not([hidden])", app)[0];
    if (dd) {
      dd.hidden = true;
      const wrap = dd.closest(".menu-wrap"), btn = wrap && $("button", wrap);
      const hero = dd.closest(".detail-hero"); if (hero) hero.classList.remove("menu-open");
      if (btn) { btn.setAttribute("aria-expanded", "false"); btn.focus(); }
      return true;
    }
    const menu = $$(".player .menu").find((m) => !m.hidden);
    if (menu) { hideMenus(); return true; }
    if (S.sheetClose) { closeSheet(); return true; }
    if (!$("#pStill").hidden) { $("#stillYes").click(); return true; }
    if (!pl.el.hidden) { closePlayer(); return true; }
    const am = $("#avatarMenu");
    if (am && !am.hidden) { am.hidden = true; $("#side").classList.remove("pinned"); $("#avatarBtn").focus(); return true; }
    const page = (location.hash || "#/home").split("?")[0].split("/")[1] || "home";
    if (page === "title" || page === "discover" || page === "person") {
      let from = null;
      try { from = sessionStorage.getItem("kino-from"); } catch (_) {}
      const fresh = S.RELOADED || history.length <= 1;
      S.RELOADED = false;
      if (fresh) { S.BACK_UNTIL = Date.now() + 1500; location.hash = from && from !== location.hash.split("?")[0] ? from : "#/home"; }
      else history.back();
      return true;
    }
    if (page !== "home" && page !== "profiles") { location.hash = "#/home"; return true; }
    if (TV && document.activeElement && !document.activeElement.closest("#chrome") && $("#side")) {
      // On a tv, back on Home jumps to the sidebar like apple tv, and from there it leaves
      const cur = $(".side-item[aria-current='page']") || $(".side-item");
      if (cur) { cur.focus(); return true; }
    }
    return false;
  };
  window.kinoMedia = (cmd) => {
    if (pl.el.hidden) {
      const f = document.activeElement && document.activeElement.form;
      if (cmd === "playpause" && f) f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event("submit", { cancelable: true }));
      return;
    }
    wakeUi();
    if (cmd === "playpause") toggle();
    else if (cmd === "play") pl.v.play().catch(() => {});
    else if (cmd === "pause") { pl.hold = true; pl.v.pause(); }
    else if (cmd === "forward") pl.info && pl.info.live ? switchLive(1) : seekTo(pos() + 10);
    else if (cmd === "back") pl.info && pl.info.live ? switchLive(-1) : seekTo(pos() - 10);
    else if (cmd === "stop") closePlayer();
  };
}
