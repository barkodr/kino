// Movies and TV Shows (filters, paging), My List.
import { $, $$, LITE, TV, app, esc } from "./util.js";
import { S } from "./state.js";
import { api } from "./api.js";
import { reportBtn } from "./report.js";
import { keyboardOnDemand, searchField, wireSearch } from "./searchfield.js";
import { recycleSoon } from "./tv.js";
import { posterTile } from "./tiles.js";
import { topbar, wireTopbar } from "./sidebar.js";


// ---------------------------------------------------------- movies and shows
// Long grids draw the first batch and add more as you get near the bottom, a few hundred posters at once was too
// much for a fire tv
const GRID_STEP = 48;
function batch(grid, list) {
  let shown = Math.min(list.length, GRID_STEP);
  const more = () => {
    if (!grid.isConnected) { removeEventListener("scroll", more); return; }
    if (shown >= list.length || grid.getBoundingClientRect().bottom > innerHeight * 2.5) return;
    grid.insertAdjacentHTML("beforeend", list.slice(shown, shown + GRID_STEP).map(posterTile).join(""));
    shown = Math.min(list.length, shown + GRID_STEP);
  };
  if (grid._more) removeEventListener("scroll", grid._more);
  grid._more = more;
  addEventListener("scroll", more, { passive: true });
  grid.addEventListener("focusin", more);
}

export async function pageBrowse(kind) {
  const n = S.ROUTE_N;
  const noun = kind === "movie" ? "movie" : "show";
  const first = await api(`/api/browse?kind=${kind}`);
  if (n !== S.ROUTE_N) return;
  const genres = first.genres || [];
  // Seasons (Christmas, Halloween and so on) with enough titles of this type, the one it is now first and marked Now
  const seasons = first.seasons || [];
  const seasonName = (k) => (seasons.find((s) => s.key === k) || {}).name || "";
  app.innerHTML = topbar(kind === "movie" ? "movies" : "shows") + `<main class="page">
      <h1 class="large-title">${kind === "movie" ? "Movies" : "TV Shows"}</h1>
      <div class="toolbar">
        ${searchField({ form: "qForm", input: "q", label: `Search ${noun}s`, placeholder: `Search ${noun}s`, go: "qGo" })}
        <select class="plain" id="sort" aria-label="Sort"><option value="added">Recently Added</option><option value="name">Name</option><option value="year">Newest</option><option value="old">Oldest</option><option value="rating">Rating</option></select>
        ${seasons.length ? `<select class="plain" id="season" aria-label="Season"><option value="">Any Season</option>${seasons.map((s) => `<option value="${esc(s.key)}">${esc(s.name)}${s.now ? " · Now" : ""}</option>`).join("")}</select>` : ""}
        <select class="plain" id="decade" aria-label="Decade"><option value="">Any Year</option>${(first.decades || []).map((d) => `<option value="${d}">${d}s</option>`).join("")}</select>
        <select class="plain" id="minr" aria-label="Rating"><option value="">Any Rating</option><option value="6">6+ on IMDb</option><option value="7">7+ on IMDb</option><option value="8">8+ on IMDb</option></select>
        ${first.has_ext ? `<select class="plain" id="src" aria-label="Where"><option value="">All Titles</option><option value="lib">In Your Library</option></select>` : ""}
        <span class="secondary" id="count" style="font-size:15px"></span>
      </div>
      ${genres.length ? `<div class="chips" role="group" aria-label="Genres"><button class="chip on" data-g="" aria-pressed="true">All Genres</button>${genres.map((g) => `<button class="chip" data-g="${esc(g)}" aria-pressed="false">${esc(g)}</button>`).join("")}</div>` : ""}
      <div class="grid" id="grid"></div>
      <div class="grid-more" id="gridMore" hidden></div></main>`;
  wireTopbar();
  // Everything comes from the server a page at a time with the filters applied, and the next page loads as you get
  // near the bottom. Changing a filter starts again from the top
  const picked = [];
  const val = (id) => ($("#" + id) ? $("#" + id).value : "");
  // The filters are kept in the address (#/movies?g=Comedy&sort=year), so Back from a title comes back to the same list, not the
  // whole lot from the top. Opening Movies from the sidebar has none so it starts fresh like before
  const was = new URLSearchParams(location.hash.split("?")[1] || "");
  (was.get("g") || "").split(",").filter((g) => genres.includes(g)).forEach((g) => picked.push(g));
  ["sort", "season", "decade", "minr", "src"].forEach((id) => { const el = $("#" + id), v = was.get(id); if (el && v && [...el.options].some((o) => o.value === v)) el.value = v; });
  if (was.get("q")) $("#q").value = was.get("q");
  $$(".chip[data-g]").forEach((x) => { const on = x.dataset.g ? picked.includes(x.dataset.g) : !picked.length; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
  const remember = () => {
    const q = new URLSearchParams();
    if (picked.length) q.set("g", picked.join(","));
    ["sort", "season", "decade", "minr", "src"].forEach((id) => { const v = val(id); if (v && !(id === "sort" && v === "added")) q.set(id, v); });
    if (val("q").trim()) q.set("q", val("q").trim());
    const h = location.hash.split("?")[0] + (q.toString() ? "?" + q : "");
    if (h !== location.hash) try { history.replaceState(history.state, "", h); } catch (_) {}
  };
  let next = 0, seq = 0, busy = false, shown = 0;
  // The bottom of the list says what is happening: a spinner while the next page is coming, a Load More button when there is more (the remote can
  // press it, so more can always be asked for even when the scroll never says so), and when that is all there is, that it is all, with how many
  const drawMore = () => {
    const m = $("#gridMore");
    if (!m) return;
    const had = !!document.activeElement && document.activeElement.id === "moreBtn";
    m.hidden = !shown && !next;
    m.innerHTML = busy ? `<span class="spin small"></span>Loading more` : next ? `<button class="btn secondary" id="moreBtn">Load More</button>` : shown ? `<span>That's all of them, ${shown} ${shown === 1 ? noun : noun + "s"}</span>` : "";
    const b = $("#moreBtn", m);
    if (b) b.onclick = () => load(false);
    // The remote was on the button when it was swapped for the spinner: it goes to the last title meanwhile, and back on the button when that is there again
    if (had) { const t = b || $$("#grid .tile").pop(); if (t) t.focus({ preventScroll: true }); }
  };
  const query = () => `/api/browse?kind=${kind}&genres=${encodeURIComponent(picked.join(","))}&decade=${val("decade") || 0}&minr=${val("minr") || 0}&src=${val("src")}&sort=${val("sort")}&season=${encodeURIComponent(val("season"))}&q=${encodeURIComponent(val("q").trim())}`;
  const put = (r, reset) => {
    const grid = $("#grid");
    if (reset) { grid.innerHTML = ""; shown = 0; window.scrollTo(0, 0); }
    // Nothing yet but the server says the rest is still being made (next is set): the loading spinner stays, not "no titles"
    if (!r.items.length && reset && !r.next) grid.innerHTML = val("season")
      ? `<div class="empty" style="grid-column:1/-1"><h2>No ${esc(seasonName(val("season")))} titles here yet</h2><p>Try another season or genre.</p></div>`
      : `<div class="empty" style="grid-column:1/-1"><h2>No matches</h2><p>Try a different filter or genre.</p></div>`;
    else grid.insertAdjacentHTML("beforeend", r.items.map(posterTile).join(""));
    shown += r.items.length;
    next = r.next;
    $("#count").textContent = `${shown}${next ? "+" : ""} ${noun}${shown === 1 ? "" : "s"}${r.library != null && val("src") !== "ext" ? ` · ${r.library} in your library` : ""}`;
    drawMore();
    if (LITE) recycleSoon();
    fill();
  };
  const load = async (reset) => {
    const my = reset ? ++seq : seq;
    if (busy && !reset) return;
    if (reset) remember();
    busy = true;
    if (!reset) drawMore();
    // A season looked up for the first time can take a few seconds, so a slow answer shows that it is loading instead of the old list
    const slow = reset ? setTimeout(() => { const g = $("#grid"); if (g && my === seq) g.innerHTML = `<div class="grid-more" style="grid-column:1/-1" role="status"><span class="spin small"></span>Loading</div>`; }, 400) : 0;
    try {
      const r = await api(query() + `&skip=${reset ? 0 : next}`);
      if (my === seq && n === S.ROUTE_N && $("#grid")) put(r, reset);
    } catch (_) {
      const g = $("#grid");
      if (reset && my === seq && g && $(".grid-more", g)) g.innerHTML = `<div class="empty" style="grid-column:1/-1"><h2>Couldn't load this list</h2><p>Try again in a moment.</p>${reportBtn("list", "Couldn't load this list")}</div>`;
    }
    clearTimeout(slow);
    busy = false;
    if (my === seq && $("#gridMore")) drawMore();
    // The fill inside put() ran while this was still busy and did nothing: ask again now, so a short page (a filter that few titles pass) keeps
    // loading until the grid is long enough instead of waiting for a scroll that a TV remote never makes on a grid that is not tall enough
    if (my === seq && n === S.ROUTE_N) fill();
  };
  // Keeps loading while the bottom of the grid is near the screen, so a big screen fills up straight away
  const fill = () => {
    const g = $("#grid");
    if (!g || !next || busy) return;
    if (g.getBoundingClientRect().bottom < innerHeight * 2.2) load(false);
  };
  const onScroll = () => { if (!$("#grid") || n !== S.ROUTE_N) { removeEventListener("scroll", onScroll); return; } fill(); };
  addEventListener("scroll", onScroll, { passive: true });
  $("#grid").addEventListener("focusin", fill);
  $$(".chip[data-g]").forEach((c) => (c.onclick = () => {
    const g = c.dataset.g;
    if (!g) picked.length = 0;
    else if (picked.includes(g)) picked.splice(picked.indexOf(g), 1);
    else picked.push(g);
    $$(".chip[data-g]").forEach((x) => { const on = x.dataset.g ? picked.includes(x.dataset.g) : !picked.length; x.classList.toggle("on", on); x.setAttribute("aria-pressed", on); });
    load(true);
  }));
  let qt;
  keyboardOnDemand($("#q"));
  wireSearch($("#qForm"));
  $("#q").addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => load(true), 300); });
  // Enter on the keyboard (or OK / play on a TV remote) and the Search button both search straight away and put the keyboard away
  $("#qForm").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(qt);
    $("#q").blur();
    load(true).then(() => { if (TV) { const f = $("#grid a.tile"); if (f) f.focus({ preventScroll: true }); } });
  });
  ["sort", "season", "decade", "minr", "src"].forEach((id) => $("#" + id) && $("#" + id).addEventListener("input", () => load(true)));
  if ([...was.keys()].length) {
    // Came back with filters on, so the list is asked for again with them before the page counts as drawn (Back puts the scroll back after that)
    const r = await api(query() + "&skip=0").catch(() => first);
    if (n !== S.ROUTE_N || !$("#grid")) return;
    put(r, true);
  } else put(first, true);
}

// ---------------------------------------------------------- my list
export async function pageMyList() {
  const n = S.ROUTE_N;
  const r = await api("/api/mylist");
  if (n !== S.ROUTE_N) return;
  app.innerHTML = topbar("mylist") + `<main class="page"><h1 class="large-title">My List</h1>
      ${r.items.length ? `<div class="grid">${r.items.map((t) => posterTile(t).replace('<div class="art">', `<div class="art">${t.new_count ? `<span class="new-dot">${t.new_count} New</span>` : ""}`)).join("")}</div>`
      : `<div class="empty"><h2>Nothing in your list yet</h2><p>Use the + button on any film or show to keep it here.</p></div>`}</main>`;
  wireTopbar();
}