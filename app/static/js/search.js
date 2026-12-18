// Search, the search field and voice search.
import { $, $$, ANDROID, PW, TV, WW, app, epLabel, esc, hue, img, nice, safeDecode } from "./util.js";
import { ic } from "./icons.js";
import { S } from "./state.js";
import { toast } from "./ui.js";
import { api } from "./api.js";
import { keyboardOnDemand, searchField, wireSearch } from "./searchfield.js";
import { focusKey, refocus, wasHere } from "./focus.js";
import { enhanceRows } from "./tv.js";
import { posterTile, wideTile } from "./tiles.js";
import { topbar, wireTopbar } from "./sidebar.js";
import { playFile } from "./player/play.js";
import { backBtn } from "./home.js";
import { flag, liveTile } from "./live.js";


// ---------------------------------------------------------- search
// Results come in rows like apple tv: Movies, TV Shows, People and Episodes. Library and addon results are mixed
// into the same rows and sorted by how well they match plus how popular they are, the best row goes first
// Rows only draw the first few results and add more as you scroll or move along them, so a search with lots of
// results is quick to show and light on a tv
const SROWS = {};
let SEARCH_LAST = null;  // the last search's results, so going back to it draws the same rows straight away
let HAS_VIDEO_ADDON = true;  // goes false once the server says no addon searches videos
const SROW_STEP = 14;
// Channels and live events in search, they play straight away

const liveSearchTile = (x) => x.player ? `<a class="tile landscape" href="#/live" data-embs="${S.SEARCH_EMBEDS.indexOf(x)}"><div class="art">${x.image ? `<img loading="lazy" decoding="async" src="${img(x.image, 0, WW())}" alt="" data-fallback="ph">` : `<div class="ph" style="--h:${hue(x.title)}">${esc(x.title)}</div>`}${x.live ? `<span class="tile-live">Live</span>` : ""}</div>
      <div class="cap">${esc(x.title)}</div><div class="sub">${esc([x.source, x.category].filter(Boolean).join(" · "))}</div></a>`
  : x.live_id ? liveTile(x) : `<a class="tile landscape ch-tile" href="#/live" data-live="${esc(x.id)}" data-name="${esc(x.name)}"><div class="art">${x.logo ? `<img loading="lazy" decoding="async" src="${img(x.logo, 1, 240)}" alt="" data-fallback="ph">` : `<div class="ph" style="--h:${hue(x.name)}">${esc(x.name)}</div>`}<span class="tile-live">Live</span></div>
      <div class="cap">${esc(x.name)}</div><div class="sub">${esc(x.now ? x.now.title : [x.group, flag(x.country)].filter(Boolean).join(" · "))}</div></a>`;
const tileFor = (tile) => (tile === "wide" ? epTile : tile === "person" ? personTile : tile === "video" ? wideTile : tile === "live" ? liveSearchTile : posterTile);
// sig says what is in the row, so a redraw can leave a row alone when nothing in it changed (see reconcileSearch)
const rowSig = (items) => { let h = 5381; const t = items.map((x) => x.id || x.ext || x.imdb || x.file_id || x.name || x.cid).join("|"); for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return `${items.length}:${h}`; };
const searchRow = (id, title, items, tile) => {
  if (!items.length) return "";
  const sig = rowSig(items), prev = SROWS[id];
  SROWS[id] = prev && prev.sig === sig ? prev : { items, tile, shown: Math.min(items.length, SROW_STEP), sig };
  return `<section class="shelf srow" data-srow="${id}" data-sig="${sig}" aria-label="${esc(title)}">
      <h2 class="section-title">${esc(title)} <span class="from">${items.length}</span></h2>
      <div class="row ${tile === "wide" || tile === "video" || tile === "live" ? "wide" : "posters"}">${items.slice(0, SROWS[id].shown).map(tileFor(tile)).join("")}</div></section>`;
};
// Results come in a few at a time (names, ideas, addons, videos), and the page used to throw every row away and draw them all again each time,
// which cut off a swipe in progress, lost how far a row was scrolled and made the page jump. Now only a row whose contents changed is replaced
// (keeping how far it was scrolled), the rest are left exactly as they are, and what goes below them is one small block that is redrawn
function reconcileSearch(box, htmls, tailHtml) {
  const keyOf = (h) => (h.match(/data-srow="([^"]+)"/) || [])[1], sigOf = (h) => (h.match(/data-sig="([^"]*)"/) || [])[1];
  const old = new Map($$(".srow", box).map((el) => [el.dataset.srow, el]));
  const fresh = [], seen = new Set();
  let prev = null;
  htmls.forEach((h) => {
    const key = keyOf(h);
    let el = old.get(key);
    if (!el || el.dataset.sig !== sigOf(h)) {
      const sl = el ? $(".row", el).scrollLeft : 0;
      const tpl = document.createElement("template");
      tpl.innerHTML = h.trim();
      const nel = tpl.content.firstElementChild;
      if (el) el.replaceWith(nel); else box.appendChild(nel);
      el = nel;
      fresh.push([el, sl]);
    }
    seen.add(el);
    const want = prev ? prev.nextElementSibling : box.firstElementChild;
    if (el !== want) box.insertBefore(el, want);
    prev = el;
  });
  $$(".srow", box).forEach((el) => { if (!seen.has(el)) el.remove(); });
  let tail = $(".s-tail", box);
  if (!tail) { tail = document.createElement("div"); tail.className = "s-tail"; }
  tail.innerHTML = tailHtml;
  box.appendChild(tail);
  fresh.forEach(([el, sl]) => { growRows(el); enhanceRows(el); if (sl) $(".row", el).scrollLeft = sl; });
}
function growRows(box) {
  (box.classList && box.classList.contains("srow") ? [box] : $$(".srow", box)).forEach((sec) => {
    const row = $(".row", sec), st = SROWS[sec.dataset.srow];
    if (!row || !st) return;
    const more = () => {
      if (st.shown >= st.items.length || row.scrollWidth - row.scrollLeft - row.clientWidth > row.clientWidth * 1.2) return;
      row.insertAdjacentHTML("beforeend", st.items.slice(st.shown, st.shown + SROW_STEP).map(tileFor(st.tile)).join(""));
      st.shown = Math.min(st.items.length, st.shown + SROW_STEP);
    };
    row.addEventListener("scroll", more, { passive: true });
    row.addEventListener("focusin", more);
    more();
  });
}
const epTile = (e) => `<a class="tile landscape" href="#/title/${e.title_id}" data-play="${e.file_id}" data-tid="${e.title_id}"><div class="art">${e.thumbnail ? `<img loading="lazy" decoding="async" src="${img(e.thumbnail, 0, WW())}" alt="${esc(e.name)}" data-fallback="ph">` : `<div class="ph" style="--h:${hue(e.show)}">${esc(e.name)}</div>`}<span class="tile-play">${ic("play")}</span></div>
      <div class="cap">${esc(nice(e.name))}</div><div class="sub">${esc(e.show)} · ${esc(epLabel(e.season, e.episode))}</div></a>`;
const personTile = (p) => `<a class="tile person" href="#/person/${encodeURIComponent(p.name)}"><div class="art">${p.poster ? `<img loading="lazy" decoding="async" src="${img(p.poster, 0, PW())}" alt="" data-fallback="hide">` : ""}<span class="person-ic">${ic("person")}</span></div>
      <div class="cap">${esc(p.name)}</div><div class="sub">${esc(p.role)} · ${p.count} title${p.count === 1 ? "" : "s"}</div></a>`;

// What is typed is the start of the title (not just words somewhere in it), so "bat", "the dark kni" and "friends" are title searches, but
// "something funny" is not one just because a film is called Say Something Funny. A leading The, A or An in the title can be left out
function nameHit(q, name) {
  const art = ["the", "a", "an"], qw = norm(q).split(" ").filter(Boolean);
  let nw = norm(name).split(" ").filter(Boolean);
  if (nw.length > 1 && art.includes(nw[0]) && !art.includes(qw[0])) nw = nw.slice(1);
  return qw.length > 0 && qw.length <= nw.length && qw.every((w, i) => (i === qw.length - 1 ? nw[i].startsWith(w) : nw[i] === w));
}
export async function pageSearch() {
  const n = S.ROUTE_N;
  const start = safeDecode(location.hash.split("?q=")[1] || "");
  app.innerHTML = topbar("search") + `<main class="page">
      ${searchField({ form: "sForm", input: "sq", big: true, placeholder: "Films, shows, actors, directors and more", value: start, go: "sGo", mic: true })}
      <div id="sres"></div></main>`;
  wireTopbar();
  const input = $("#sq");
  keyboardOnDemand(input);
  // Coming back to a search (Back from a title) puts the results, the scroll and the card you were on back, so the box doesnt grab the focus then
  const back = wasHere();
  if (!TV && !back) input.focus();
  setupMic(input, () => run());
  wireSearch($("#sForm"));
  let t, seq = 0, ctl = null;
  const run = async () => {
    const q = input.value.trim();
    // Keeps the history stamp on this entry (replaceState with null wiped it, so Back to a search never counted as coming back)
    try { history.replaceState(history.state, "", "#/search" + (q ? "?q=" + encodeURIComponent(q) : "")); } catch (_) {}
    const box = $("#sres");
    if (!q) { ++seq; if (ctl) ctl.abort(); SEARCH_LAST = null; return drawStart(box); }
    const my = ++seq;
    if (ctl) ctl.abort();
    const sc = ctl = new AbortController();
    // Back to the same search draws what was there straight away instead of asking every addon again, so the rows are in the same order
    // and the scroll and focus can go back to where they were
    const kept = back && my === 1 && SEARCH_LAST && SEARCH_LAST.q === q && Date.now() - SEARCH_LAST.at < 30 * 60000 ? SEARCH_LAST : null;
    let r;
    if (kept) r = kept.r;
    else {
      box.innerHTML = `<p class="secondary s-more s-wait" role="status"><span class="spin small"></span>Searching</p><div class="sk sk-line" style="width:200px;margin-top:12px"></div><div class="row posters">${Array.from({ length: 8 }, () => '<div class="sk sk-poster"></div>').join("")}</div>`;
      try { r = await api("/api/search?q=" + encodeURIComponent(q), undefined, undefined, sc.signal); }
      catch (e) {
        if (sc.signal.aborted || my !== seq || n !== S.ROUTE_N || !$("#sres") || e.message === "pick profile") return;
        box.innerHTML = `<div class="empty"><h2>Search failed</h2><p>${esc(e.message)}. Check your connection and try again.</p></div>`;
        return;
      }
    }
    if (my !== seq || n !== S.ROUTE_N || !$("#sres")) return;
    let ext = [], extDone = true, vids = [], vidsDone = true, ideas = [], ideaNote = "", personFound = false;
    if (kept) ({ ext, extDone, vids, vidsDone, ideas, ideaNote, personFound } = kept);
    const draw = () => {
      SEARCH_LAST = { q, r, ext, extDone, vids, vidsDone, ideas, ideaNote, personFound, at: Date.now() };
      const all = r.titles.concat(ext).sort((a, b) => (b.score || 0) - (a.score || 0));
      const movies = all.filter((x) => x.kind === "movie"), shows = all.filter((x) => x.kind === "series");
      // Movies always first, then TV Shows, like the sidebar
      const rows = [searchRow("movies", "Movies", movies), searchRow("shows", "TV Shows", shows)];
      // Titles that fit what was described (not named), not repeating the ones the name search already has
      // What the name search already has (an addon title has no id, so it is told apart by its link or name, not by id)
      const keyOf = (x) => x.id || x.ext || x.imdb || x.name;
      const have = new Set(all.map(keyOf));
      // Typing a title, or the start of one (movie or show, in the library or from an addon), or a person is a name search: just those, no ideas
      const named = personFound || all.some((x) => nameHit(q, x.name)) || (r.people || []).length > 0;
      const idea = named ? "" : searchRow("ideas", "Matches Your Idea", ideas.filter((x) => !have.has(keyOf(x))));
      // Words that only half match a name go below its results, an idea that matches no name goes first
      if (idea) rows.splice((all[0] && (all[0].score || 0) >= 60) ? rows.length : 0, 0, idea);
      // When more results land only the rows that changed are redrawn (reconcileSearch), the rest, and how far each was scrolled, stay put
      const k = focusKey(document.activeElement);
      const people = searchRow("people", "Cast and Crew", r.people || [], "person");
      // Someone typing an actor's name wants the people first
      const peopleFirst = (r.people || []).length && (!all.length || (all[0].score || 0) < 60);
      // Youtubio and the like come in last, there own rows with videos and channels kept apart
      const vrows = [searchRow("vids", "Videos", vids.filter((x) => x.shape !== "square"), "video"), searchRow("chans", "Channels", vids.filter((x) => x.shape === "square"), "video")];
      S.SEARCH_EMBEDS = r.embeds || [];
      const liveRow = searchRow("live", "Live TV", [...(r.channels || []), ...S.SEARCH_EMBEDS, ...ext.filter((x) => x.kind === "live")], "live");
      const secs = [...(peopleFirst ? [people, ...rows] : [...rows, people]), liveRow, searchRow("eps", "Episodes", r.episodes, "wide"), ...vrows].filter(Boolean);
      const tail = (ideaNote && !idea && !named ? `<p class="secondary s-note">${esc(ideaNote)}</p>` : "") + "";
      // A new search starts from an empty page, the same search just gets updated
      if (box.dataset.rec !== String(my)) { box.innerHTML = ""; box.dataset.rec = String(my); }
      reconcileSearch(box, secs, secs.length || tail ? tail : `<div class="empty"><h2>Nothing found for “${esc(q)}”</h2><p>Check the spelling or try an actor, director or genre.</p></div>`);
      refocus(k);
    };
    // Back to a search that was already drawn: all of it was there, so it is drawn straight away
    if (kept) { draw(); return; }
    // Nothing is drawn until everything is in: the library, the addons, the videos and the ideas are all asked for at once and the one generic
    // "Searching" loader stays up until the last one answers (a failed or slow one counts as having no results), then the page is drawn once
    // in its final order, instead of rows appearing and moving as each addon replies
    const asks = [];
    // Search by idea: words describing what you feel like (funny, a heist with a clever team) find matches by what the titles are about, next to the ones with the words in their name
    if (q.length >= 3 && !r.titles.some((x) => nameHit(q, x.name)) && !(r.people || []).length) asks.push(api("/api/search/ideas?q=" + encodeURIComponent(q)).then((x) => {
      ideas = x.titles || [];
      ideaNote = !ideas.length && x.state === "indexing" ? `Still reading your library for ideas (${x.done} of ${x.total}), try again in a minute.` : "";
    }).catch(() => {}));
    asks.push(api("/api/search/addons?q=" + encodeURIComponent(q), undefined, undefined, sc.signal).then((x) => { ext = x.external; personFound = !!x.person; }).catch(() => {}));
    if (HAS_VIDEO_ADDON) asks.push(api("/api/search/addons?videos=1&q=" + encodeURIComponent(q), undefined, undefined, sc.signal).then((x) => { vids = x.external; if (x.none) HAS_VIDEO_ADDON = false; }).catch(() => {}));
    await Promise.all(asks);
    if (my !== seq || n !== S.ROUTE_N || !$("#sres")) return;
    draw();
  };
  input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, TV ? 450 : 220); });
  // Search on the keyboard (the fire tv keyboard's go button, or play pause) searches straight away and closes it
  $("#sForm").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(t);
    input.blur();
    run().then(() => { if (TV) { const f = $("#sres .tile"); if (f) f.focus(); } });
  });
  $("#sres").addEventListener("click", async (e) => {
    const pa = e.target.closest("[data-play]");
    if (pa) {
      e.preventDefault();
      const tt = await api(`/api/title/${pa.dataset.tid}`);
      return playFile(pa.dataset.play, { title: tt, from: 0 });
    }
    // Anything opened from search goes into this profile's Recently Searched
    const a = e.target.closest("a.tile");
    if (!a) return;
    const href = a.getAttribute("href") || "";
    const m = href.match(/^#\/title\/([^/?]+)/), d = href.match(/^#\/discover\/([^/]+)\/([^/?]+)/);
    const name = (a.querySelector(".cap") || {}).textContent || "";
    const body = m ? { title_id: m[1] } : d ? { kind: safeDecode(d[1]), id: safeDecode(d[2]), name, poster: a.dataset.poster || null } : null;
    if (body) api("/api/search/recent", body).catch(() => {});
  });
  run();
}
const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Everything in the library with one actor or director
export async function pagePerson(name) {
  const n = S.ROUTE_N;
  const r = await api("/api/person?name=" + encodeURIComponent(name));
  if (n !== S.ROUTE_N) return;
  app.innerHTML = topbar("search") + backBtn() + `<main class="page">
      <div class="person-head"><span class="person-big">${ic("person")}</span><div><h1 class="large-title" style="margin:0">${esc(r.name)}</h1>
        <div class="secondary">${r.titles.length} title${r.titles.length === 1 ? "" : "s"} in your library</div></div></div>
      ${r.titles.length ? `<div class="grid">${r.titles.map(posterTile).join("")}</div>` : `<div class="empty"><h2>Nothing with ${esc(r.name)} yet</h2></div>`}</main>`;
  wireTopbar();
}

// Before typing: what this profile opened from search lately, or a mix of things to watch if there's nothing yet
async function drawStart(box) {
  const my = ++START_SEQ;
  box.innerHTML = `<div class="sk sk-line" style="width:200px;margin-top:32px"></div><div class="grid">${Array.from({ length: 12 }, () => '<div class="sk sk-poster"></div>').join("")}</div>`;
  const r = await api("/api/search/start").catch(() => ({ recent: [], explore: [] }));
  if (my !== START_SEQ || !$("#sres") || $("#sq").value.trim()) return;
  box.innerHTML = (r.recent.length ? `<h2 class="section-title search-head">Recently Searched <button id="clearRecent">Clear</button></h2><div class="grid">${r.recent.map(posterTile).join("")}</div>` : "")
    + (r.explore.length ? `<h2 class="section-title search-head">${r.recent.length ? "Something to Watch" : "Explore"}</h2><div class="grid">${r.explore.slice(0, r.recent.length ? 12 : 18).map(posterTile).join("")}</div>` : "")
    || `<div class="empty"><h2>Search Kino</h2><p>Find films and shows by name, actor, genre or episode title.</p></div>`;
  const c = $("#clearRecent");
  if (c) c.onclick = async () => { await api("/api/search/recent", undefined, "DELETE"); drawStart(box); };
}
let START_SEQ = 0;

// Voice search. The android app uses the phone's own voice typing, browsers with speech recognition built in
// (chrome, edge, safari) use that, and everything else records a few seconds and the server works out the words.
// If the built in one fails (brave and opera have it but it never works) it quietly switches to the server
let VOICE_SERVER = false;

function setupMic(input, onDone) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $("#micBtn");
  if (!btn) return;
  const put = (text) => {
    if (!text) return;
    input.value = text.replace(/[.?!]$/, "");
    input.dispatchEvent(new Event("input"));
    onDone && onDone();
  };
  if (ANDROID && window.KinoAndroid.hasVoice()) {
    btn.hidden = false;
    window.kinoVoice = put;
    btn.onclick = () => window.KinoAndroid.startVoice();
    return;
  }
  const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  if (!SR && !canRecord) return;
  btn.hidden = false;
  const listening = (on, label) => {
    btn.classList.toggle("listening", on);
    btn.setAttribute("aria-label", on ? "Stop Listening" : "Search by Voice");
    input.placeholder = on ? label || "Listening…" : "Films, shows, actors, directors and more";
  };
  let stop = null;
  btn.onclick = () => {
    if (stop) { stop(); return; }
    if (SR && !VOICE_SERVER) browserVoice(); else recordVoice();
  };

  function browserVoice() {
    const rec = new SR();
    let heard = false, failed = false;
    rec.lang = navigator.language || "en-GB";
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    listening(true);
    stop = () => rec.stop();
    rec.onresult = (e) => {
      heard = true;
      input.value = Array.from(e.results).map((r) => r[0].transcript).join("").replace(/[.?!]$/, "");
      input.dispatchEvent(new Event("input"));
    };
    rec.onerror = (e) => {
      failed = true;
      if (e.error === "not-allowed") return toast("Microphone access is blocked, allow it in your browser settings");
      if (e.error === "no-speech") return toast("Didn't catch that, try again");
      // network, service-not-allowed and language-not-supported mean the browser cant do it, the server takes over
      if (canRecord) { VOICE_SERVER = true; setTimeout(recordVoice, 50); }
      else toast("Voice search isn't working in this browser");
    };
    rec.onend = () => { stop = null; if (!VOICE_SERVER || !failed) listening(false); if (heard && !failed) onDone && onDone(); };
    try { rec.start(); } catch (_) { stop = null; listening(false); if (canRecord) { VOICE_SERVER = true; recordVoice(); } }
  }

  async function recordVoice() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (_) { toast("Microphone access is blocked, allow it in your browser settings"); return; }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);
    // Stops by itself once you've said something and gone quiet, or after 8 seconds
    let ctx, timer, spoke = false, quietSince = 0;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser(); an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      timer = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length);
        if (rms > 0.025) { spoke = true; quietSince = 0; }
        else if (spoke) { quietSince = quietSince || Date.now(); if (Date.now() - quietSince > 1100) finish(); }
      }, 100);
    } catch (_) {}
    const cap = setTimeout(() => finish(), 8000);
    function finish() { if (rec.state === "recording") rec.stop(); }
    stop = finish;
    rec.onstop = async () => {
      clearInterval(timer); clearTimeout(cap); stop = null;
      stream.getTracks().forEach((t) => t.stop());
      if (ctx) ctx.close().catch(() => {});
      listening(true, "Working it out…");
      try {
        const r = await fetch("/api/voice", { method: "POST", headers: { "X-Kino": "1", "Content-Type": rec.mimeType || "audio/webm" }, body: new Blob(chunks, { type: rec.mimeType || "audio/webm" }), credentials: "same-origin" });
        const j = await r.json().catch(() => ({}));
        listening(false);
        if (!r.ok) return toast(j.detail || "Voice search didn't work, try again");
        if (!j.text) return toast("Didn't catch that, try again");
        put(j.text);
      } catch (_) { listening(false); toast("Voice search didn't work, try again"); }
    };
    rec.start();
    listening(true);
  }
}