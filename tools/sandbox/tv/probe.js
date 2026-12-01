// Kino sandbox probe. Put into the page by the harness (browser and Android WebView over CDP). Read only: it watches and measures,
// it never changes the page. Everything sits on window.__ks
(() => {
  if (window.__ks) return;
  const T0 = performance.now();
  const now = () => Math.round(performance.now() - T0) / 1000;
  const ks = (window.__ks = { t0wall: Date.now(), loaders: [], video: [], vevents: [], state: {} });

  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const short = (el) => {
    if (!el || el.nodeType !== 1) return null;
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
    if (cls.length) s += "." + cls.join(".");
    return s;
  };
  const path = (el) => {
    const out = [];
    for (let a = el; a && a.nodeType === 1 && a !== document.body && out.length < 6; a = a.parentElement) out.unshift(short(a));
    return out.join(" > ");
  };
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };

  // What an element is, in words a test can match against
  ks.describe = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const shelf = el.closest(".shelf, .hist, section");
    const h2 = shelf && shelf.querySelector("h2");
    const row = el.closest(".row, .episodes, .chips, .toolbar");
    const peers = row ? Array.from(row.querySelectorAll("a[href], button")).filter((x) => x.closest(".row, .episodes, .chips, .toolbar") === row) : [];
    const shelves = Array.from(document.querySelectorAll(".shelf, .hist"));
    return {
      tag: el.tagName.toLowerCase(), id: el.id || null, cls: typeof el.className === "string" ? clean(el.className) : "",
      text: clean(el.getAttribute("aria-label") || el.innerText || el.textContent).slice(0, 120),
      href: el.getAttribute("href"), data: Object.assign({}, el.dataset), rect: rectOf(el), path: path(el), sel: short(el),
      shelf: shelf ? clean(shelf.getAttribute("aria-label") || (h2 && h2.innerText) || "") : null,
      shelf_index: shelf ? shelves.indexOf(shelf) : -1,
      index_in_row: row ? peers.indexOf(el) : -1, row_size: row ? peers.length : 0,
      in_sidebar: !!el.closest("#side"), in_player: !!el.closest("#player"),
    };
  };

  // Is the element fully on screen, cut off by the screen or a scrolling box, or covered by something else
  ks.vis = (el) => {
    if (!el || el.nodeType !== 1) return null;
    const r = el.getBoundingClientRect();
    const vw = innerWidth, vh = innerHeight;
    let clip = { l: 0, t: 0, r: vw, b: vh };
    const viewport_cut = { left: Math.max(0, Math.round(-r.left)), top: Math.max(0, Math.round(-r.top)), right: Math.max(0, Math.round(r.right - vw)), bottom: Math.max(0, Math.round(r.bottom - vh)) };
    const clipped_by = [];
    for (let a = el.parentElement; a && a !== document.documentElement && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      const ox = cs.overflowX !== "visible", oy = cs.overflowY !== "visible";
      if (!ox && !oy) continue;
      const ar = a.getBoundingClientRect();
      const cut = { left: ox ? Math.max(0, Math.round(ar.left - r.left)) : 0, right: ox ? Math.max(0, Math.round(r.right - ar.right)) : 0,
                    top: oy ? Math.max(0, Math.round(ar.top - r.top)) : 0, bottom: oy ? Math.max(0, Math.round(r.bottom - ar.bottom)) : 0 };
      if (cut.left > 1 || cut.right > 1 || cut.top > 1 || cut.bottom > 1) clipped_by.push({ by: path(a), overflow: cs.overflowX + "/" + cs.overflowY, cut });
      if (ox) { clip.l = Math.max(clip.l, ar.left); clip.r = Math.min(clip.r, ar.right); }
      if (oy) { clip.t = Math.max(clip.t, ar.top); clip.b = Math.min(clip.b, ar.bottom); }
    }
    const iw = Math.max(0, Math.min(r.right, clip.r) - Math.max(r.left, clip.l));
    const ih = Math.max(0, Math.min(r.bottom, clip.b) - Math.max(r.top, clip.t));
    const area = Math.max(1, r.width * r.height);
    const fraction = Math.round((iw * ih / area) * 1000) / 1000;
    // Covered: the top thing at a few points inside the visible part has to be the element or something inside it
    const occluded_by = [];
    const pts = [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];
    for (const [fx, fy] of pts) {
      const x = r.left + r.width * fx, y = r.top + r.height * fy;
      if (x < clip.l || x > clip.r || y < clip.t || y > clip.b || x < 0 || y < 0 || x >= vw || y >= vh) continue;
      const top = document.elementFromPoint(x, y);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        const d = path(top);
        if (!occluded_by.some((o) => o.by === d)) occluded_by.push({ by: d, at: [Math.round(x), Math.round(y)] });
      }
    }
    // Fixed things (sidebar, top bar) that overlap the element. elementFromPoint skips pointer-events:none, this does not
    const fixed_overlap = [];
    for (const f of document.querySelectorAll("body *")) {
      if (f === el || f.contains(el) || el.contains(f)) continue;
      const cs = getComputedStyle(f);
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05 || f.closest("[hidden]")) continue;
      const fr = f.getBoundingClientRect();
      const ow = Math.min(r.right, fr.right) - Math.max(r.left, fr.left), oh = Math.min(r.bottom, fr.bottom) - Math.max(r.top, fr.top);
      if (ow > 2 && oh > 2 && fr.width * fr.height < vw * vh * 0.9) fixed_overlap.push({ by: path(f), px: [Math.round(ow), Math.round(oh)] });
      if (fixed_overlap.length > 6) break;
    }
    return { rect: rectOf(el), viewport: [vw, vh], fraction, viewport_cut, clipped_by, occluded_by, fixed_overlap,
             fully_visible: fraction >= 0.995 && !occluded_by.length,
             margin: { top: Math.round(r.top), bottom: Math.round(vh - r.bottom), left: Math.round(r.left), right: Math.round(vw - r.right) } };
  };

  ks.focused = () => {
    const el = document.activeElement;
    const d = el && el !== document.body ? ks.describe(el) : { tag: "body", text: "", path: "body", sel: "body", rect: null };
    d.vis = el && el !== document.body ? ks.vis(el) : null;
    d.scroll = { x: Math.round(scrollX), y: Math.round(scrollY) };
    const row = el && el.closest && el.closest(".row, .episodes, .chips");
    d.row_scroll = row ? Math.round(row.scrollLeft) : null;
    d.hash = location.hash;
    return d;
  };

  // ---- loaders and overlays: every change of what is up and what it says, with times
  const shown = (el) => {
    if (!el || !el.isConnected || el.closest("[hidden]")) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const textOf = {
    // The player itself only counts as up or down, its text is everything on top of it (the clock changes every second)
    "#player": () => "",
    "#pLoad": (el) => {
      const logo = el.querySelector("#plLogo");
      const name = logo ? clean((logo.querySelector("img") || {}).alt || logo.textContent) : "";
      const lines = Array.from(el.querySelectorAll("#plStats > div")).map((d) => clean((d.children[0] || {}).textContent) + (d.children[1] && !d.children[1].hidden && d.children[1].textContent ? " (" + clean(d.children[1].textContent) + ")" : ""));
      const hint = clean((el.querySelector("#plHint") || {}).textContent || "");
      return (name ? "[" + name + "] " : "") + lines.join(" | ") + (hint ? " || " + hint : "");
    },
  };
  const WATCH = [
    ["loading-screen", "#pLoad"], ["player-spinner", "#playerSpinner"], ["player-message", "#pMsg"], ["player", "#player"],
    ["still-watching", "#pStill"], ["up-next", "#upNext"], ["sheet", ".sheet-wrap"], ["toast", "#toast"], ["trailer", ".trailer-view"],
    ["page-skeleton", "#pdBox[aria-busy=true], .sk-btn"],
  ];
  function poll() {
    const st = {};
    for (const [name, sel] of WATCH) {
      const el = Array.from(document.querySelectorAll(sel)).find(shown);
      if (el) st[name] = (textOf[sel] ? textOf[sel](el) : clean(el.innerText)).slice(0, 300);
    }
    // Anything else fixed that covers most of the screen
    for (const el of document.querySelectorAll("body > *, body > * > *")) {
      if (el.matches("#player, #pLoad, #playerSpinner, #pMsg, .sheet-wrap, #toast, .trailer-view, #app, #side, #routeSay")) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== "fixed" || !shown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width * r.height >= innerWidth * innerHeight * 0.6) st["fullscreen:" + short(el)] = clean(el.innerText).slice(0, 300);
    }
    const t = now();
    for (const k of new Set([...Object.keys(st), ...Object.keys(ks.state)])) {
      if (st[k] !== ks.state[k]) ks.loaders.push({ t, wall: Date.now(), name: k, shown: k in st, text: st[k] === undefined ? null : st[k] });
    }
    ks.state = st;
    if (ks.loaders.length > 3000) ks.loaders.splice(0, 1000);
    // The web player's video
    const v = document.getElementById("video");
    if (v) {
      let buf = 0;
      try { buf = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0; } catch (_) {}
      const s = { t, ct: Math.round(v.currentTime * 100) / 100, rs: v.readyState, ns: v.networkState, paused: v.paused, ended: v.ended,
                  err: v.error ? v.error.code + " " + (v.error.message || "") : null, dur: isFinite(v.duration) ? Math.round(v.duration) : null,
                  buf: Math.round(buf * 10) / 10, src: (v.currentSrc || "").replace(location.origin, "").slice(0, 120) };
      const last = ks.video[ks.video.length - 1];
      if (!last || last.ct !== s.ct || last.rs !== s.rs || last.paused !== s.paused || last.err !== s.err || last.src !== s.src || t - last.t > 2) ks.video.push(s);
      if (ks.video.length > 2000) ks.video.splice(0, 500);
      if (!v.__ks) {
        v.__ks = true;
        for (const ev of ["loadstart", "loadedmetadata", "canplay", "playing", "waiting", "stalled", "pause", "seeking", "seeked", "ended", "error", "emptied", "abort"]) {
          v.addEventListener(ev, () => ks.vevents.push({ t: now(), ev, ct: Math.round(v.currentTime * 100) / 100, src: (v.currentSrc || "").replace(location.origin, "").slice(0, 120) }));
        }
      }
    }
  }
  ks.poll = poll;
  ks.timer = setInterval(poll, 100);
  ks.now = now;
})();
