// Posters, wide tiles, TV cards, the My List button.
import { $, LITE, PW, TV, WW, esc, hue, img } from "./util.js";
import { ic } from "./icons.js";
import { toast } from "./ui.js";
import { api } from "./api.js";
import { trailerAttrs } from "./trailers.js";


// My List button, the same on library and addon title pages
export const listBtn = (on) => `<button class="round-btn ${on ? "on" : ""}" id="listBtn" aria-pressed="${!!on}" aria-label="${on ? "Remove from My List" : "Add to My List"}" title="${on ? "In My List" : "Add to My List"}">${ic(on ? "check" : "plus")}</button>`;
export function wireListBtn(body, key) {
  const b = $("#listBtn");
  if (!b) return;
  b.onclick = async () => {
    const on = b.getAttribute("aria-pressed") === "true";
    try {
      if (on) await api("/api/mylist?key=" + encodeURIComponent(key), undefined, "DELETE");
      else await api("/api/mylist", body);
    } catch (e) { toast(e.message, 5000); return; }
    b.outerHTML = listBtn(!on);
    wireListBtn(body, key);
    toast(on ? "Removed from My List" : "Added to My List");
  };
}

// Season dropdown. Every season reads the same way, "Season 2 · 10 episodes", wherever its episodes come from (the server's season_info).
// A season with nothing out yet says when it comes out, or "coming soon"
export const seasonName = (s) => (s ? `Season ${s}` : "Extras");
const seasonText = (r) => `${seasonName(r.season)} · ${r.episodes ? `${r.episodes} episode${r.episodes === 1 ? "" : "s"}`
  : r.date ? `coming ${new Date(r.date + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : "coming soon"}`;
export function seasonPick(info, cur) {
  return `<label class="season-pick"><span class="sr">Season</span><select class="plain" id="seasonPick">${info.map((r) =>
    `<option value="${r.season}" ${r.season === cur ? "selected" : ""}>${esc(seasonText(r))}</option>`).join("")}</select></label>`;
}

// ---------------------------------------------------------- tiles
// Remembers the name on each addon tile, so the title page can tell if an addon gave the wrong id for it
export const EXT_NAME = new Map();
export const extHref = (t) => { EXT_NAME.set(t.ext, t.name); return `#/discover/${t.ext.split("/").map(encodeURIComponent).join("/")}`; };
export function posterTile(t) {
  const art = t.poster
    ? `<img loading="lazy" decoding="async" src="${img(t.poster, 0, PW())}" alt="${esc(t.name)}" data-fallback="ph">`
    : `<div class="ph" style="--h:${hue(t.name)}">${esc(t.name)}</div>`;
  const sub0 = t.family ? t.family : t.external ? t.releaseInfo || (t.kind === "video" ? "Video" : t.kind === "series" ? "TV Show" : "Movie")
    : t.kind === "series" ? (TV ? `${t.count} ep${t.count === 1 ? "" : "s"}` : `${t.count} episode${t.count === 1 ? "" : "s"}`) : t.releaseInfo || "";
  const rate = !t.family && Number(t.rating) > 0 ? `★ ${Number(t.rating).toFixed(1)}` : "";  // the IMDb score next to the year
  const sub = [sub0, rate].filter(Boolean).join(" · ");
  const mark = (t.watched ? `<span class="tile-check" title="Watched">${ic("check")}</span>` : "") + (t.family ? `<span class="tile-love ${t.loved ? "loved" : ""}" title="${esc(t.family)}">${ic(t.loved ? "love" : "up")}</span>` : "");
  const href = t.external ? extHref(t) : `#/title/${t.id}`;
  return `<a class="tile poster ${t.external ? "ext" : ""} ${t.watched ? "is-watched" : ""}" href="${href}" ${trailerAttrs(t)} ${t.external && t.poster ? `data-poster="${esc(t.poster)}"` : ""}><div class="art">${art}${mark}</div><div class="cap">${esc(t.name)}</div><div class="sub">${esc(sub)}</div></a>`;
}
// ---- The wide picture of a card, never an empty box or a broken picture: a tile in the title's colour (with the name when asked) sits under
// the picture, the picture tries each address in turn (the server's `banners`, best first: background, an addon's banner, the episode
// still, metahub's other size), and when none loads the poster is shown blurred on that tile. A slow picture shows the tile until it comes
const artPics = (t, thumbFirst) => {
  const l = [], add = (u) => { if (u && typeof u === "string" && !l.includes(u)) l.push(u); };
  if (thumbFirst) add(t.thumbnail);
  if (Array.isArray(t.banners) && t.banners.length) t.banners.forEach(add); else add(t.background);
  return l;
};
export function cardArt(t, o = {}) {
  const pics = artPics(t, o.thumbFirst), name = o.name || "";
  const blur = t.poster ? img(t.poster, 0, 342) : "";
  // With no wide picture at all the poster goes on the tile at once, otherwise only once every picture has failed (a blurred layer under
  // every card costs a weak TV)
  const under = `<div class="ph ph-art" style="--h:${hue(name || t.name || "")}" ${blur ? `data-poster="${esc(blur)}"` : ""}>${blur && !pics.length ? `<i class="ph-blur" style="background-image:url(&quot;${esc(blur)}&quot;)"></i>` : ""}${name ? `<span>${esc(name)}</span>` : ""}</div>`;
  if (!pics.length) return under;
  const w = o.w || WW(), alts = pics.slice(1).map((u) => img(u, 0, w)).join("|");
  return under + `<img class="art-img" ${o.lazy === false ? "" : 'loading="lazy"'} decoding="async" src="${img(pics[0], 0, w)}" ${alts ? `data-alts="${esc(alts)}"` : ""} alt="" data-fallback="hide">`;
}
function artFallback(box) {
  const ph = box && box.querySelector(".ph-art[data-poster]");
  if (!ph || ph.querySelector(".ph-blur")) return;
  const i = document.createElement("i");
  i.className = "ph-blur"; i.style.backgroundImage = `url("${ph.dataset.poster}")`;
  ph.prepend(i);
}
export function wideTile(t, opts = {}) {
  // Continue Watching on a TV: the name is written on the card itself (tvCard), not under it
  if (TV && opts.tvc != null) return tvCard(t, { ...opts, sub: opts.tvc });
  const bg = cardArt(t, { name: t.name });
  const logo = t.logo && t.background && opts.progress == null ? `<img class="logo-over" loading="lazy" decoding="async" src="${img(t.logo, 1, LITE ? 240 : 480)}" alt="" data-fallback="hide">` : "";
  const bar = opts.progress != null && opts.progress > 0 ? `<div class="bar"><i style="width:${Math.min(100, opts.progress * 100)}%"></i></div>` : "";
  const href = opts.href || (t.external ? extHref(t) : `#/title/${t.id}`);
  const x = opts.hide && !TV ? `<button class="tile-x" data-hide="${esc(opts.hide)}" aria-label="Remove ${esc(t.name)} from Continue Watching" title="Remove from Continue Watching">${ic("close")}</button>` : "";
  return `<a class="tile landscape" href="${href}" ${trailerAttrs(t)} ${TV && opts.hide ? `data-cw="${esc(opts.hide)}" data-cwname="${esc(t.name)}"` : ""} ${opts.play ? `data-play="${esc(opts.play)}" data-tid="${esc(t.id)}"` : ""} ${opts.cont ? `data-cont="${esc(opts.cont)}"` : ""}><div class="art">${bg}${logo}${bar}${opts.play ? `<span class="tile-play">${ic("play")}</span>` : ""}${x}</div>
      <div class="cap">${esc(t.name)}</div><div class="sub">${esc(opts.sub || [t.genres?.slice(0, 2).join(", ") || t.releaseInfo || "", Number(t.rating) > 0 ? `★ ${Number(t.rating).toFixed(1)}` : ""].filter(Boolean).join(" · "))}</div></a>`;
}
// ---- TV cards for New Episodes and Continue Watching: one size (the wide card of the other rows), a wide picture with a dark shade at the
// bottom and the name written over it, then "S2 E4" (or Movie) and a short note. Always there and readable, focused or not, whatever the
// picture is (real banners mostly have no title in them, and a logo picture can fail to load or be dark on dark)
// The name a card shows is never empty: the title's name, or one made from a file name, or Untitled. An id (tt123:2:4) is not a name
const idLike = (s) => /^(tt\d+|[a-z]+:\d+)(:\d+)*$/i.test(s) || /^s[0-9a-f]{15}$/.test(s);
const fileTitle = (f) => String(f || "").replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[._]+/g, " ")
  .replace(/\s*[[(]?\b(S\d{1,2}\s?E\d{1,3}|\d{3,4}p|(19|20)\d{2})\b.*$/i, "").replace(/\s+/g, " ").trim();
function cardName(t) {
  for (const v of [t.title, t.name]) { const s = typeof v === "string" ? v.trim() : ""; if (s && !idLike(s)) return s; }
  for (const v of [t.file_name, t.filename, t.file]) { const s = typeof v === "string" ? fileTitle(v) : ""; if (s && !idLike(s)) return s; }
  return "Untitled";
}
export const tvEp = (t) => (t.season != null && t.episode != null ? `S${t.season} E${t.episode}` : t.episode != null ? `E${t.episode}` : t.kind === "series" ? "TV Show" : "Movie");
// No card trailer on these: a wide card has no room to grow on a TV, and the growing card is what threw Down off before
export function tvCard(t, o = {}) {
  const name = cardName(t), sub = o.sub || "";
  // A coloured tile sits under the picture, so a missing or broken one still leaves a card (the name is written on it anyway), see cardArt
  const art = cardArt({ ...t, name }, { thumbFirst: true });
  const bar = o.progress != null && o.progress > 0 ? `<div class="bar"><i style="width:${Math.min(100, o.progress * 100)}%"></i></div>` : "";
  const href = o.href || (t.external ? extHref(t) : `#/title/${t.id}`);
  const label = [name, o.pill, sub].filter(Boolean).join(", ");
  return `<a class="tile landscape tvc ${o.cls || ""}" href="${href}" aria-label="${esc(label)}" ${o.hide ? `data-cw="${esc(o.hide)}" data-cwname="${esc(name)}"` : ""} ${o.play ? `data-play="${esc(o.play)}" data-tid="${esc(t.id)}"` : ""} ${o.cont ? `data-cont="${esc(o.cont)}"` : ""}><div class="art">${art}${o.pill ? `<span class="fresh-pill">${esc(o.pill)}</span>` : ""}${bar}
      <div class="tvc-cap" aria-hidden="true"><div class="${o.fresh ? "fresh-name" : "cap"} tvc-name">${esc(name)}</div>${sub ? `<div class="tvc-sub">${esc(sub)}</div>` : ""}</div></div></a>`;
}
export const metaLine = (t) => [t.kind === "video" ? "" : t.kind === "series" ? "TV Show" : "Movie", t.releaseInfo, t.genres?.slice(0, 2).join(", "), t.runtime, t.rating ? `IMDb ${t.rating}` : ""].filter(Boolean);

export function start_tiles() {

  // Broken poster or logo images get swapped for a fallback, done here cause the csp blocks inline onerror
  document.addEventListener("error", (e) => {
    const el = e.target;
    if (el.tagName !== "IMG") return;
    // A card's next picture (cardArt): each one is tried once, in order. Nothing is remembered, the next visit starts with the best one again
    if (el.dataset.alts) { const l = el.dataset.alts.split("|"); el.src = l.shift(); if (l.length) el.dataset.alts = l.join("|"); else delete el.dataset.alts; return; }
    if (el.dataset.alt && !el.dataset.altTried) { el.dataset.altTried = "1"; el.src = img(el.dataset.alt); return; }
    if (el.classList.contains("art-img")) artFallback(el.closest(".art, .fresh-bg, .hero-bg"));
    if (el.dataset.fallback === "text") {
      const s = document.createElement("h1");
      s.className = el.dataset.cls || "hero-name";
      s.textContent = el.alt;
      el.replaceWith(s);
    } else if (el.dataset.fallback === "hide") el.remove();
    else if (el.dataset.fallback === "initials") {
      // A channel logo that wouldn't load: the first letters of the name instead
      const b = document.createElement("b");
      b.className = "ch-ph"; b.textContent = el.dataset.ini || "";
      el.replaceWith(b);
    }
    else if (el.dataset.fallback === "ph") {
      const d = document.createElement("div");
      d.className = "ph"; d.style.setProperty("--h", hue(el.alt)); d.textContent = el.alt;
      el.replaceWith(d);
    }
  }, true);
}
