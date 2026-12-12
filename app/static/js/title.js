// The title page and Discover.
import { $, $$, LW, TV, WW, app, bytes, clock, epLabel, esc, hue, img, nice } from "./util.js";
import { ic } from "./icons.js";
import { S, hooks, isAdmin, kidsMode } from "./state.js";
import { confirmSheet, toast } from "./ui.js";
import { api } from "./api.js";
import { heroTrailer } from "./trailers.js";
import { offlineAvail, offlineSheet } from "./offline.js";
import { wasHere } from "./focus.js";
import { EXT_NAME, listBtn, metaLine, seasonName, seasonPick, wireListBtn } from "./tiles.js";
import { topbar, wireTopbar } from "./sidebar.js";
import { playEpisode } from "./player/play2.js";
import { castEnsure, castStart, copyVlcLink } from "./player/cast.js";
import { playFile } from "./player/play.js";
import { backBtn, heroArt, nextUp } from "./home.js";
import { drawStreams, fixMatch, openSources, saveEpisode } from "./title_sources.js";


// ---------------------------------------------------------- title detail
export async function pageTitle(id) {
  const n = S.ROUTE_N;
  const t = await api(`/api/title/${id}`);
  if (n !== S.ROUTE_N) return;
  const up = nextUp(t);
  const allBadges = [...new Set(t.files.flatMap((f) => f.badges))];
  const resume = up && up.progress && up.progress.dur && up.progress.pos > 30;
  const playLabel = resume ? `Resume${t.kind === "series" ? " " + epLabel(up.season, up.episode) : ""}` : t.kind === "series" && up ? `Play ${epLabel(up.season, up.episode)}` : "Play";
  // One list of seasons with how many episodes each has, the Library's and the ones Play finds a source for alike (season_info from the server)
  const info = t.season_info || [...new Set(t.files.map((f) => f.season ?? 0))].sort((a, b) => a - b).map((s) => ({ season: s, episodes: t.files.filter((f) => (f.season ?? 0) === s).length, date: null }));
  const seasons = info.map((r) => r.season);
  // Play points at a season that isnt in the list (an older answer without season_info): the page shows the last season before it
  let curSeason = up ? up.season ?? 0 : seasons[0];
  if (!seasons.includes(curSeason)) curSeason = seasons.filter((x) => x <= curSeason).pop() ?? seasons[seasons.length - 1];
  // A season you picked by hand stays when the page redraws (closing the player, marking an episode) or you come back to it with Back, as long
  // as Play still points at the same episode. Opening the show fresh starts on the season your up to like before
  const upKey = up ? `${up.id || up.addon}` : "";
  const again = S.LAST_PAGE === location.hash.split("?")[0] || wasHere();
  if (again && S.SEASON_PICK && S.SEASON_PICK.tid === t.id && S.SEASON_PICK.up === upKey && seasons.includes(S.SEASON_PICK.season)) curSeason = S.SEASON_PICK.season;
  // Shows up in Continue Watching when something is half watched, or a show is part way through
  const inCont = !!up && (t.files.some((f) => f.progress) || (t.kind === "series" && t.files.some((f) => f.watched) && !t.watched));
  const rateBtn = (v, icon, label) => `<button class="round-btn ${t.my_rating === v ? "on" : ""}" data-rate="${v}" aria-pressed="${t.my_rating === v}" aria-label="${label}" title="${label}">${ic(icon)}</button>`;

  app.innerHTML = topbar(t.kind === "series" ? "shows" : "movies") + backBtn() + `
      <section class="detail-hero">
        <div class="hero-bg ${t.poster ? "has-tall" : ""}">${heroArt(t)}</div>
        <div class="hero-trailer" id="heroTrailer" aria-hidden="true"></div>
        <button type="button" class="round-btn hero-mute" id="heroMute" aria-label="Sound on" title="Sound on" hidden>${ic("mute")}</button>
        <div class="hero-content" style="z-index:2">
          ${t.logo ? `<img class="hero-logo" src="${img(t.logo, 1, LW())}" alt="${esc(t.name)}" data-fallback="text">` : `<h1 class="hero-name">${esc(t.name)}</h1>`}
          <div class="hero-meta">${metaLine(t).map((m, i) => `<span class="${i ? "dot-sep" : ""}">${esc(m)}</span>`).join("")}</div>
          ${allBadges.length ? `<div class="badges" style="margin-bottom:16px">${allBadges.map((b) => `<span class="badge">${esc(b)}</span>`).join("")}</div>` : ""}
          ${t.description ? `<p class="hero-desc" style="-webkit-line-clamp:4">${esc(t.description)}</p>` : ""}
          <div class="actions">
            ${up ? `<button class="btn primary" id="playMain">${ic("play")} ${esc(playLabel)}</button>` : ""}
            ${resume ? `<button class="btn secondary" id="playStart">Start Over</button>` : ""}
            ${up && !up.addon && t.imdb ? `<button class="btn secondary" id="srcMain">${ic("link")} Sources</button>` : ""}
            ${t.imdb ? `<button class="btn secondary" id="trailerBtn" type="button" hidden>${ic("trailer")} Trailer</button>` : ""}
            ${up && !up.addon ? `<button class="btn secondary" id="castBtn" type="button" hidden>${ic("cast")} Cast</button>` : ""}
            ${listBtn(t.in_list)}
            <button class="round-btn ${t.watched ? "on" : ""}" id="watchedBtn" aria-pressed="${t.watched}" aria-label="${t.watched ? "Mark as unwatched" : "Mark as watched"}" title="${t.watched ? "Watched" : "Mark as Watched"}">${ic(t.watched ? "check" : "eye")}</button>
            <span class="rate-group" role="group" aria-label="Rate this">${rateBtn(-1, "down", "Not for me")}${rateBtn(1, "up", "I like this")}${rateBtn(2, "love", "Love this")}</span>
            ${inCont && !up.addon ? `<button class="round-btn" id="contHide" aria-label="Remove from Continue Watching" title="Remove from Continue Watching">${ic("close")}</button>` : ""}
            ${t.kind === "movie" && up && !TV && !kidsMode() ? `<button class="round-btn" id="dlMain" aria-label="Download" title="Download">${ic("download")}</button>` : ""}
            ${up && !up.addon && !TV && !kidsMode() ? `<button class="round-btn" id="vlcMain" aria-label="Copy link for VLC" title="Copy link for VLC">${ic("link")}</button>` : ""}
            ${t.is_admin ? `<div class="menu-wrap"><button class="round-btn" id="adminMore" aria-haspopup="true" aria-label="Admin options" title="Admin options">${ic("more")}</button>
              <div class="menu drop up-left" id="adminMenu" hidden>
                <button class="mi" id="fixMatch">${ic("wand")} Fix Match</button>
                <button class="mi" id="rescanT">${ic("refresh")} Rescan Library</button>
                <button class="mi" id="kidsT">${ic("kids")} ${t.kids_allowed ? "Hide from Kids" : "Allow for Kids"}</button>
                <button class="mi danger" id="delTitle">${ic("trash")} Delete from Library</button>
              </div></div>` : ""}
          </div>
          ${resume ? `<div class="progress thin" style="max-width:280px;margin-top:16px"><i style="width:${(up.progress.pos / up.progress.dur) * 100}%"></i></div>
            <div class="note">${clock(up.progress.dur - up.progress.pos)} left</div>` : ""}
        </div>
      </section>
      <main class="page under-hero" style="padding-top:12px">
        ${t.kind === "series" ? `<section class="section" style="margin-top:0">
          <div class="seasons">${seasonPick(info, curSeason)}${offlineAvail() ? `<button class="btn secondary small" id="dlSeason" type="button" aria-describedby="dlWhy">${ic("download")} Download season</button><span class="dl-why" id="dlWhy" hidden></span>` : ""}</div>
          <div class="episodes" id="eps"></div>
          ${t.pd_streams ? `<a class="btn secondary small pd-more" href="#/discover/series/${encodeURIComponent(t.imdb)}?all=1">${ic("globe")} More Episodes</a>` : ""}</section>` : ""}
        ${t.kind === "movie" && t.files.length > 1 ? `<section class="section"><h2 class="section-title">Versions</h2><div class="versions">${t.files.map((f) => `
          <div class="v"><div class="grow"><div class="badges">${f.badges.map((b) => `<span class="badge">${esc(b)}</span>`).join("")}</div><div class="nm">${esc(f.name)}</div></div>
          <span class="secondary" style="font-size:14px">${bytes(f.size)}</span><button class="btn secondary small" data-playfile="${f.id}">${ic("play")} Play</button>
          ${t.is_admin ? `<button class="round-btn sm" data-delfile="${f.id}" aria-label="Delete this version" title="Delete this version">${ic("trash")}</button>` : ""}</div>`).join("")}</div></section>` : ""}
        ${t.cast?.length ? `<section class="section"><h2 class="section-title">Cast</h2><div class="cast">${t.cast.map((c) => `<a href="#/person/${encodeURIComponent(c)}">${esc(c)}</a>`).join("")}</div></section>` : ""}
        <section class="section"><div class="facts">
          ${t.director ? `<div><h3>Director</h3><p>${[].concat(t.director).map((d) => `<a class="plain-link" href="#/person/${encodeURIComponent(d)}">${esc(d)}</a>`).join(", ")}</p></div>` : ""}
          <div><h3>In Your Library</h3><p>${t.files.length} file${t.files.length === 1 ? "" : "s"}, ${bytes(t.size)}</p></div>
          ${t.genres?.length ? `<div><h3>Genres</h3><p>${esc(t.genres.join(", "))}</p></div>` : ""}
          ${!t.matched ? `<div><h3>Info</h3><p>Couldn't find this title on Cinemeta, so it's shown with the file name.${t.is_admin ? " Use Fix match to pick the right one." : ""}</p></div>` : ""}
        </div></section>
      </main>`;
  wireTopbar();
  if (!S.SOFT) window.scrollTo(0, 0);

  const drawEps = (season) => {
    const eps = t.files.filter((f) => (f.season ?? 0) === season);
    // Episodes that aren't in the Library sit in their place, Play finds a source for them. The list doesn't say where each one comes from
    const gone = (t.missing || []).filter((m) => m.season === season).map((m) => ({ n: m.episode, html: `<div class="ep"><button class="tile landscape" data-playaddon="${esc(m.video_id)}" aria-label="Play ${esc(epLabel(m.season, m.episode))} ${esc(m.ep_name || "")}"><div class="art">${m.thumbnail ? `<img loading="lazy" decoding="async" src="${img(m.thumbnail, 0, WW())}" alt="" data-fallback="ph">` : `<div class="ph" style="--h:${hue(t.name)}">${esc(epLabel(m.season, m.episode))}</div>`}<span class="tile-play">${ic("play")}</span></div></button>
          <div class="ep-row"><div class="num">${esc(epLabel(m.season, m.episode))}</div></div>
          <div class="cap">${esc(nice(m.ep_name) || epLabel(m.season, m.episode))}</div>${m.ep_overview ? `<div class="ov">${esc(m.ep_overview)}</div>` : ""}</div>` }));
    $("#eps").innerHTML = [...eps.map((f) => ({ n: f.episode ?? 0, html: (() => {
      const p = f.progress && f.progress.dur ? f.progress.pos / f.progress.dur : null;
      const art = f.thumbnail ? `<img loading="lazy" decoding="async" src="${img(f.thumbnail, 0, WW())}" alt="${esc(f.ep_name || f.name)}" data-fallback="ph">` : `<div class="ph" style="--h:${hue(t.name)}">${esc(epLabel(f.season, f.episode))}</div>`;
      return `<div class="ep"><button class="tile landscape ${f.watched ? "is-watched" : ""}" data-playfile="${f.id}" aria-label="Play ${esc(epLabel(f.season, f.episode))} ${esc(f.ep_name || "")}"><div class="art">${art}${p != null ? `<div class="bar"><i style="width:${Math.min(100, p * 100)}%"></i></div>` : ""}${f.watched ? `<span class="tile-check">${ic("check")}</span>` : ""}<span class="tile-play">${ic("play")}</span></div></button>
          <div class="ep-row"><div class="num">${esc(epLabel(f.season, f.episode) || "Extra")}${f.duration ? ` · ${Math.max(1, Math.round(f.duration / 60))} min` : ""}</div>
            ${offlineAvail() ? `<button class="ep-mark" data-epdl="${f.id}" aria-label="Download ${esc(epLabel(f.season, f.episode))} for offline" title="Download for offline">${ic("download")}</button>` : ""}
            ${t.imdb ? `<button class="ep-mark" data-epsrc="${f.id}" aria-label="Other sources for ${esc(epLabel(f.season, f.episode))}" title="Sources">${ic("link")}</button>` : ""}
            <button class="ep-mark" data-epwatch="${f.id}" data-state="${f.watched ? 1 : 0}" aria-label="${f.watched ? "Mark as unwatched" : "Mark as watched"}" title="${f.watched ? "Watched, click to unmark" : "Mark as watched"}">${ic(f.watched ? "check" : "plus")}</button>
            ${t.is_admin ? `<button class="ep-mark" data-delfile="${f.id}" aria-label="Delete this episode" title="Delete this episode">${ic("trash")}</button>` : ""}</div>
          <div class="cap">${esc(nice(f.ep_name) || f.name)}</div>${f.ep_overview ? `<div class="ov">${esc(f.ep_overview)}</div>` : ""}</div>`;
    })() })), ...gone].sort((x, y) => x.n - y.n).map((x) => x.html).join("") || (() => {
      // A season with nothing out yet
      const r = info.find((x) => x.season === season) || {};
      const day = r.date ? new Date(r.date + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : "";
      return `<p class="secondary ep-none">${esc(seasonName(season))} isn't out yet.${day ? ` The first episode comes out ${esc(day)}.` : ""}</p>`;
    })();
    wireFileButtons();
  };
  const wireFileButtons = () => {
    $$("[data-epdl]").forEach((b) => (b.onclick = () => offlineSheet(b.dataset.epdl, t)));
    $$("[data-playaddon]").forEach((b) => (b.onclick = () => playEpisode(b.dataset.playaddon, null, "series", { art: t && { background: t.background, logo: t.logo }, name: t && t.name })));
    $$("[data-playfile]").forEach((b) => (b.onclick = () => {
      const f = t.files.find((x) => x.id === b.dataset.playfile);
      playFile(f.id, { title: t, from: f.progress ? f.progress.pos : 0 });
    }));
    $$("[data-epsrc]").forEach((b) => (b.onclick = () => openSources(t, t.files.find((x) => x.id === b.dataset.epsrc))));
    $$("[data-epwatch]").forEach((b) => (b.onclick = async () => {
      await api("/api/watched", { file_id: b.dataset.epwatch, watched: b.dataset.state !== "1" });
      hooks.softRoute();
    }));
    $$("[data-delfile]").forEach((b) => (b.onclick = async () => {
      const f = t.files.find((x) => x.id === b.dataset.delfile);
      if (!(await confirmSheet("Delete this file?", `${f.name} (${bytes(f.size)}) is removed from the Storage Box for everyone. The sync won't download it again.`, "Delete"))) return;
      try { await api(`/api/admin/file/${f.id}`, undefined, "DELETE"); toast("Deleted"); t.files.length > 1 ? hooks.route() : (location.hash = "#/home"); }
      catch (e) { toast(e.message, 5000); }
    }));
  };
  if (t.kind === "series") {
    // Download season stays next to the dropdown for every season and always downloads the one picked. Before, a season with no file in
    // the Library sent you to another page that had no button, so it looked like it vanished. Now it is greyed out with a short reason
    const dls = $("#dlSeason");
    const syncDl = (season) => {
      if (!dls) return;
      const has = t.files.some((f) => (f.season ?? 0) === season);
      const r = info.find((x) => x.season === season);
      const why = has ? "" : r && !r.episodes ? "Nothing to download yet" : "Can't download this season yet";
      dls.disabled = !has;
      dls.dataset.season = String(season);
      dls.setAttribute("aria-label", `Download ${seasonName(season)}`);
      const w = $("#dlWhy");
      w.textContent = why;
      w.hidden = !why;
    };
    if (dls) dls.onclick = () => {
      const s = Number(dls.dataset.season);
      const f = t.files.find((x) => (x.season ?? 0) === s);
      if (f) offlineSheet(f.id, t, "season");
    };
    $("#seasonPick").onchange = (e) => {
      const s = Number(e.target.value);
      S.SEASON_PICK = { tid: t.id, up: upKey, season: s };
      drawEps(s);
      syncDl(s);
    };
    drawEps(curSeason);
    syncDl(curSeason);
  } else wireFileButtons();

  const pm = $("#playMain");
  if (pm) pm.onclick = () => (up.addon ? playEpisode(up.addon, null, "series", { art: t && { background: t.background, logo: t.logo }, name: t && t.name }) : playFile(up.id, { title: t, from: resume ? up.progress.pos : 0 }));
  const ps = $("#playStart");
  if (ps) ps.onclick = () => playFile(up.id, { title: t, from: 0 });
  const sm = $("#srcMain");
  if (sm) sm.onclick = () => openSources(t, up);
  heroTrailer(t.kind, t.imdb);
  const castB = $("#castBtn");
  if (castB && up) castEnsure(() => {
    castB.hidden = false;
    castB.onclick = () => castStart(up.id, resume ? up.progress.pos : 0, { title: t.name, sub: up.season != null && up.episode != null ? `Season ${up.season}, episode ${up.episode}` : "", poster: t.poster });
  });
  wireListBtn({ title_id: t.id }, t.list_key);
  const kt = $("#kidsT");
  if (kt) kt.onclick = async () => {
    await api("/api/admin/kids", { key: t.kids_key, allow: !t.kids_allowed });
    toast(t.kids_allowed ? "Hidden from kids profiles" : "Allowed on kids profiles"); hooks.route();
  };
  $("#watchedBtn").onclick = async () => { await api("/api/watched", { title_id: t.id, watched: !t.watched }); toast(t.watched ? "Marked as unwatched" : "Marked as watched"); hooks.route(); };
  $$("[data-rate]").forEach((b) => (b.onclick = async () => {
    const v = Number(b.dataset.rate);
    const nv = t.my_rating === v ? 0 : v;
    await api("/api/rate", { title_id: t.id, value: nv });
    t.my_rating = nv;
    $$("[data-rate]").forEach((x) => { const on = Number(x.dataset.rate) === nv; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
    toast(nv === 2 ? "Glad you love it, more like this coming up" : nv === 1 ? "Thanks, we'll show more like this" : nv === -1 ? "Got it, we'll show less like this" : "Rating removed");
  }));
  const dl = $("#dlMain");
  if (dl) dl.onclick = async () => {
    if (offlineAvail()) return offlineSheet(up.id, t);
    const info = await api(`/api/file/${up.id}`);
    const a = document.createElement("a");
    a.href = info.download + "&save=1";
    a.click();
    toast("Download started");
  };
  const vm = $("#vlcMain");
  if (vm) vm.onclick = () => copyVlcLink(up.id);
  const ch = $("#contHide");
  if (ch) ch.onclick = async () => {
    await api("/api/continue/hide", { file_id: up.id }).catch(() => {});
    ch.remove();
    toast("Removed from Continue Watching");
  };
  const am = $("#adminMore");
  if (am) {
    // The hero gets lifted above the episodes while the menu is open, otherwise the season row paints over it
    const menu = $("#adminMenu"), hero = $(".detail-hero");
    const setM = (on) => {
      menu.hidden = !on; hero.classList.toggle("menu-open", on); am.setAttribute("aria-expanded", on);
      // With the big banner the button sits near the bottom of a tv screen, so the menu opens upwards when theres no room under it
      menu.classList.remove("flip", "to-left");
      // Opens to the right of the button, on narrow screens that runs off the edge so it opens leftwards instead
      if (on && menu.getBoundingClientRect().right > innerWidth - 8) menu.classList.add("to-left");
      if (on && menu.getBoundingClientRect().bottom > innerHeight - 8) {
        // Flipping up only helps if theres room above, on a short landscape phone there isnt so it stays below and the page scrolls
        const r = menu.getBoundingClientRect();
        if (am.getBoundingClientRect().top - r.height > 8) menu.classList.add("flip");
        else menu.scrollIntoView({ block: "nearest" });
      }
      // On a tv the remote goes straight into the menu, wherever it opened
      if (on && TV) setTimeout(() => { const f = $(".mi", menu); if (f) f.focus({ preventScroll: true }); }, 30);
    };
    am.onclick = (e) => { e.stopPropagation(); setM(menu.hidden); };
    const off = (e) => {
      if (!document.body.contains(menu)) { document.removeEventListener("click", off); document.removeEventListener("keydown", esc2); return; }
      if (!menu.hidden && !e.target.closest("#adminMenu")) setM(false);
    };
    const esc2 = (e) => { if (e.key === "Escape" && !menu.hidden) { setM(false); am.focus(); } };
    document.addEventListener("click", off);
    document.addEventListener("keydown", esc2);
    $("#fixMatch").onclick = () => fixMatch(t);
    if (S.OPEN_FIX === t.id) { S.OPEN_FIX = null; fixMatch(t); }  // Fix Match pressed on the Library Health page
    $("#rescanT").onclick = async () => { await api("/api/admin/rescan", {}); toast("Rescanning the library"); };
    $("#delTitle").onclick = async () => {
      if (!(await confirmSheet(`Delete ${t.name}?`, `All ${t.files.length} file${t.files.length === 1 ? "" : "s"} (${bytes(t.size)}) are removed from the Storage Box for everyone. The sync won't download them again.`, "Delete"))) return;
      try { const r = await api(`/api/admin/title/${t.id}`, undefined, "DELETE"); toast(`Deleted, ${bytes(r.freed)} freed`); location.hash = "#/home"; }
      catch (e) { toast(e.message, 5000); }
    };
  }
}

// A title from an addon catalog, Kino can show what it is but only plays whats in the library
export async function pageDiscover(kind, id) {
  const n = S.ROUTE_N;
  const nm = EXT_NAME.get(`${kind}/${id}`) || "";
  const q = [location.hash.includes("?all=1") ? "stay=1" : "", nm ? "name=" + encodeURIComponent(nm) : ""].filter(Boolean).join("&");
  const t = await api(`/api/external/${encodeURIComponent(kind)}/${encodeURIComponent(id)}${q ? "?" + q : ""}`);
  if (n !== S.ROUTE_N) return;
  if (t.library_id) { location.replace(`#/title/${t.library_id}`); return; }
  if (kind !== "movie" && kind !== "series") return pageVideo(kind, id, t);
  const facts = metaLine({ ...t, kind });
  app.innerHTML = topbar(kind === "series" ? "shows" : "movies") + backBtn() + `
      <section class="detail-hero">
        <div class="hero-bg ${t.poster ? "has-tall" : ""}">${heroArt(t)}</div>
        <div class="hero-trailer" id="heroTrailer" aria-hidden="true"></div>
        <button type="button" class="round-btn hero-mute" id="heroMute" aria-label="Sound on" title="Sound on" hidden>${ic("mute")}</button>
        <div class="hero-content" style="z-index:2">
          ${t.logo ? `<img class="hero-logo" src="${img(t.logo, 1, LW())}" alt="${esc(t.name)}" data-fallback="text">` : `<h1 class="hero-name">${esc(t.name)}</h1>`}
          <div class="hero-meta">${facts.map((m, i) => `<span class="${i ? "dot-sep" : ""}">${esc(m)}</span>`).join("")}</div>
          ${t.description ? `<p class="hero-desc" style="-webkit-line-clamp:4">${esc(t.description)}</p>` : ""}
          <div id="pdBox" aria-busy="true"><span class="sr">Looking for a copy to play</span><div class="actions pd-skel" aria-hidden="true"><span class="sk sk-btn"></span><span class="sk sk-btn short"></span><span class="sk sk-round"></span><span class="sk sk-round"></span></div><div class="sk sk-line pd-skel-line" aria-hidden="true"></div></div>
        </div>
      </section>
      <main class="page under-hero" style="padding-top:12px">
        ${t.videos?.length ? `<section class="section" style="margin-top:0">
          <div class="seasons" id="extSeasons"></div>
          <div class="episodes" id="eps"></div></section>` : ""}
        ${t.cast?.length ? `<section class="section"><h2 class="section-title">Cast</h2><div class="cast">${t.cast.map((c) => `<a href="#/person/${encodeURIComponent(c)}">${esc(c)}</a>`).join("")}</div></section>` : ""}
        <section class="section"><div class="facts">
          ${t.director ? `<div><h3>Director</h3><p>${[].concat(t.director).map((d) => `<a class="plain-link" href="#/person/${encodeURIComponent(d)}">${esc(d)}</a>`).join(", ")}</p></div>` : ""}
          ${t.genres?.length ? `<div><h3>Genres</h3><p>${esc(t.genres.join(", "))}</p></div>` : ""}
          ${kind === "series" && t.seasons ? `<div><h3>Seasons</h3><p>${t.seasons} season${t.seasons === 1 ? "" : "s"}, ${t.episodes} episodes</p></div>` : ""}
        </div></section>
      </main>`;
  wireTopbar();
  heroTrailer(kind, String(id).split(":")[0]);
  if (!t.videos?.length) return drawStreams(kind, id, t);
  // Carries on where the profile left off, otherwise the first episode
  const started = t.videos.filter((v) => v.progress).sort((a, b) => b.progress.updated - a.progress.updated)[0];
  let target = t.videos[0];
  const wantSeason = Number(new URLSearchParams(location.hash.split("?")[1] || "").get("season"));
  const wanted = wantSeason ? t.videos.find((v) => v.season === wantSeason) : null;
  if (wanted) target = wanted;
  else if (started) {
    const i = t.videos.indexOf(started);
    target = started.progress.watched || (started.progress.dur && started.progress.pos / started.progress.dur > 0.93) ? t.videos[i + 1] || started : started;
  }
  const drawEps = (season) => {
    $("#eps").innerHTML = t.videos.filter((v) => v.season === season).map((v) => {
      const pr = v.progress && v.progress.dur ? v.progress.pos / v.progress.dur : null;
      const art = v.thumbnail ? `<img loading="lazy" decoding="async" src="${img(v.thumbnail, 0, WW())}" alt="${esc(v.name || "")}" data-fallback="ph">` : `<div class="ph" style="--h:${hue(t.name)}">${esc(epLabel(v.season, v.episode))}</div>`;
      return `<div class="ep"><button class="tile landscape ${v.progress && v.progress.watched ? "is-watched" : ""}" data-playep="${esc(v.id)}" aria-label="Play ${esc(epLabel(v.season, v.episode))} ${esc(v.name || "")}"><div class="art">${art}${pr != null ? `<div class="bar"><i style="width:${Math.min(100, pr * 100)}%"></i></div>` : ""}${v.progress && v.progress.watched ? `<span class="tile-check">${ic("check")}</span>` : ""}<span class="tile-play">${ic("play")}</span></div></button>
          <div class="ep-row"><div class="num">${esc(epLabel(v.season, v.episode))}</div>
            ${isAdmin() ? `<button class="ep-mark" data-saveep="${esc(v.id)}" aria-label="Save to Library" title="Save to Library">${ic("download")}</button>` : ""}</div>
          <div class="cap">${esc(nice(v.name) || epLabel(v.season, v.episode))}</div>${v.upcoming ? `<div class="ov">${v.released ? `Comes out ${esc(new Date(v.released).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }))}` : "Not out yet"}</div>` : v.overview ? `<div class="ov">${esc(v.overview)}</div>` : ""}</div>`;
    }).join("");
    $$("[data-playep]").forEach((b) => (b.onclick = () => playEpisode(b.dataset.playep, t.videos.find((v) => v.id === b.dataset.playep), "series", { art: t && { background: t.background, logo: t.logo }, name: t && t.name })));
    $$("[data-saveep]").forEach((b) => (b.onclick = () => saveEpisode(b.dataset.saveep, t)));
  };
  // The seasons and episodes wait for the Play button and the sources, so the page doesn't fill in the bottom while the top is still
  // loading. They show as placeholders until then (and by 10 seconds at the latest, when a slow addon is still being asked)
  $("#extSeasons").innerHTML = `<span class="sk sk-btn short" aria-hidden="true"></span>`;
  $("#eps").setAttribute("aria-busy", "true");
  $("#eps").innerHTML = Array.from({ length: 4 }, () => `<div class="ep" aria-hidden="true"><div class="sk" style="aspect-ratio:16/9;border-radius:14px"></div><div class="sk sk-line" style="width:60%;margin-top:10px"></div></div>`).join("");
  let shown = false;
  const reveal = () => {
    if (shown || n !== S.ROUTE_N || !$("#eps")) return;
    shown = true;
    $("#eps").removeAttribute("aria-busy");
    $("#extSeasons").innerHTML = seasonPick(t.season_info || t.season_list.map((s) => ({ season: s, episodes: t.videos.filter((v) => v.season === s && !v.upcoming).length, date: null })), target.season);
    $("#seasonPick").onchange = (e) => drawEps(Number(e.target.value));
    drawEps(target.season);
  };
  const wait = setTimeout(reveal, 10000);
  drawStreams(kind, target.id, t, target).catch(() => {}).finally(() => { clearTimeout(wait); reveal(); });
}

// A video from youtubio or another addon with its own kind of stuff. One video goes straight to its sources like a
// film, a channel or playlist lists its videos underneath
function pageVideo(kind, id, t) {
  const facts = [t.channel, t.releaseInfo, t.runtime].filter(Boolean);
  const list = t.videos || [];
  app.innerHTML = topbar("home") + backBtn() + `
      <section class="detail-hero vid-hero">
        <div class="hero-bg">${heroArt({ ...t, poster: null })}</div>
        <div class="hero-content" style="z-index:2">
          <h1 class="hero-name">${esc(t.name)}</h1>
          ${facts.length ? `<div class="hero-meta">${facts.map((m, i) => `<span class="${i ? "dot-sep" : ""}">${esc(m)}</span>`).join("")}</div>` : ""}
          ${t.description ? `<p class="hero-desc" style="-webkit-line-clamp:3">${esc(t.description)}</p>` : ""}
          <div id="pdBox" aria-busy="true"><span class="sr">Looking for a copy to play</span><div class="actions pd-skel" aria-hidden="true"><span class="sk sk-btn"></span><span class="sk sk-btn short"></span><span class="sk sk-round"></span></div></div>
        </div>
      </section>
      <main class="page under-hero" style="padding-top:12px">
        ${list.length ? `<section class="section" style="margin-top:0"><h2 class="section-title">Videos <span class="from">${list.length}</span></h2><div class="episodes vid-list" id="eps"></div></section>` : ""}
        ${t.genres?.length ? `<section class="section"><div class="facts"><div><h3>Tags</h3><p>${esc(t.genres.join(", "))}</p></div></div></section>` : ""}
      </main>`;
  wireTopbar();
  if (t.single) return drawStreams(kind, t.single, t);
  const lb = listBtn(t.in_list);
  const started = list.filter((v) => v.progress && !v.progress.watched).sort((a, b) => b.progress.updated - a.progress.updated)[0];
  const first = started || list[0];
  $("#pdBox").removeAttribute("aria-busy");
  $("#pdBox").innerHTML = `<div class="actions">${first ? `<button class="btn primary" id="vPlay">${ic("play")} ${started ? "Resume" : "Play Latest"}</button>` : ""}${lb}</div>`;
  wireListBtn({ kind, id: t.list_key }, t.list_key);
  if (first) $("#vPlay").onclick = () => playEpisode(first.id, first, kind, { art: t && { background: t.background, logo: t.logo }, name: t && t.name });
  if (TV && (document.activeElement === document.body || document.activeElement === S.AUTO_FOCUS)) { const f = $("#vPlay") || $("#listBtn"); if (f) f.focus({ preventScroll: true }); }
  if (!list.length) return;
  $("#eps").innerHTML = list.map((v) => {
    const pr = v.progress && v.progress.dur ? v.progress.pos / v.progress.dur : null;
    const art = v.thumbnail ? `<img loading="lazy" decoding="async" src="${img(v.thumbnail, 0, WW())}" alt="${esc(v.name || "")}" data-fallback="ph">` : `<div class="ph" style="--h:${hue(v.name || t.name)}">${esc(v.name || "")}</div>`;
    const day = v.released ? new Date(v.released) : null;
    return `<div class="ep"><button class="tile landscape ${v.progress && v.progress.watched ? "is-watched" : ""}" data-playv="${esc(v.id)}" aria-label="Play ${esc(v.name || "")}"><div class="art">${art}${pr != null ? `<div class="bar"><i style="width:${Math.min(100, pr * 100)}%"></i></div>` : ""}${v.progress && v.progress.watched ? `<span class="tile-check">${ic("check")}</span>` : ""}<span class="tile-play">${ic("play")}</span></div></button>
        <div class="cap">${esc(nice(v.name) || "Video")}</div>${day && !isNaN(day) && day.getFullYear() > 1971 ? `<div class="ov">${esc(day.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }))}</div>` : ""}</div>`;
  }).join("");
  $$("[data-playv]").forEach((b) => (b.onclick = () => playEpisode(b.dataset.playv, list.find((v) => v.id === b.dataset.playv), kind, { art: t && { background: t.background, logo: t.logo }, name: t && t.name })));
}