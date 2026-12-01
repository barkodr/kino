// Layout and accessibility checks run inside a Kino page by shots.py --check.
// Returns a list of problems: sideways scroll, things off screen, cut off text, small tap targets,
// low contrast text (from computed colours), buttons and links with no name, and skipped heading levels.
// Only what is visible on screen right now is looked at.
() => {
  const W = innerWidth, H = innerHeight, out = [];
  const touch = matchMedia("(pointer: coarse)").matches;
  const tv = document.body.classList.contains("tv");
  const name = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += "#" + el.id;
    const c = [...el.classList].slice(0, 3).join(".");
    if (c) s += "." + c;
    const t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
    return t ? `${s} "${t}"` : s;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return false;  // also the screen reader only text (.sr), which is 1px on purpose
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || +cs.opacity === 0) return false;
    return r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  };
  // Inside a box that scrolls or clips sideways (a row of posters), being past the edge is fine
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o !== "visible") return true;
    }
    return false;
  };
  const add = (kind, el, extra) => out.push({ kind, el: name(el), ...(extra || {}) });

  const sw = document.documentElement.scrollWidth;
  if (sw > W + 1) out.push({ kind: "hscroll", el: "page", px: sw - W });

  const all = [...document.querySelectorAll("body *")].filter((el) => !el.closest("svg") && !["SCRIPT", "STYLE", "BR"].includes(el.tagName));
  for (const el of all) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (cs.position !== "fixed" && (r.right > W + 2 || r.left < -2) && !clipped(el) && r.width < W * 1.5) add("offscreen", el, { left: Math.round(r.left), right: Math.round(r.right) });
    // Text cut off with no ... and no line clamp
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText && cs.overflow !== "visible" && cs.clip === "auto" && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 3)) {
      const soft = cs.textOverflow === "ellipsis" || cs.webkitLineClamp !== "none";
      add(soft ? "truncated" : "clipped", el);
    }
    if (ownText) {
      // Contrast against the first solid background behind it
      const fg = cs.color.match(/[\d.]+/g).map(Number);
      let bg = null, img = false;
      for (let p = el; p; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.backgroundImage !== "none" || ps.backdropFilter && ps.backdropFilter !== "none") { img = true; break; }
        const b = ps.backgroundColor.match(/[\d.]+/g);
        if (b && (b[3] === undefined || +b[3] > 0.9)) { bg = b.map(Number); break; }
      }
      if (!bg && !img) bg = [0, 0, 0];
      if (bg && !img) {
        const lum = (c) => { const v = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        const a = fg[3] === undefined ? 1 : fg[3];
        const mix = fg.slice(0, 3).map((x, i) => x * a + bg[i] * (1 - a));
        const L1 = lum(mix), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
        const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
        if (ratio < need && !el.closest("[disabled], [aria-disabled=true]")) add("contrast", el, { ratio: +ratio.toFixed(2), need });
      }
      if (tv && parseFloat(cs.fontSize) < 14) add("tv-small-text", el, { px: parseFloat(cs.fontSize) });
    }
    const tag = el.tagName;
    const interactive = tag === "BUTTON" || (tag === "A" && el.hasAttribute("href")) || tag === "SELECT" || (tag === "INPUT" && el.type !== "hidden") || el.getAttribute("role") === "button";
    if (interactive) {
      const nm = (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").trim() || [...el.querySelectorAll("img[alt]")].map((i) => i.alt).join("").trim() || (el.labels && el.labels.length ? "l" : "") || el.getAttribute("aria-labelledby");
      const hiddenAT = el.closest("[aria-hidden=true]");
      if (!nm && tag !== "INPUT" && !hiddenAT) add("no-name", el);
      if (tag === "INPUT" && !nm && !el.placeholder && el.type !== "range") add("no-name", el);
      // Tap area: a ::before that pokes out counts, so look at it too
      const be = getComputedStyle(el, "::before");
      let w = r.width, h = r.height;
      if (be.content !== "none" && be.position === "absolute") {
        const px = (v) => parseFloat(v) || 0;
        h = Math.max(h, h - px(be.top) - px(be.bottom)); w = Math.max(w, w - px(be.left) - px(be.right));
      }
      if (touch && !tv && (w < 44 || h < 44) && !(tag === "A" && cs.display === "inline")) add(w < 24 || h < 24 ? "tap-tiny" : "tap-small", el, { w: Math.round(w), h: Math.round(h) });
    }
    if (tag === "IMG" && !el.hasAttribute("alt")) add("img-no-alt", el);
  }
  // Heading levels that skip (h1 then h3)
  let last = 0;
  for (const h of document.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    if (!shown(h)) continue;
    const l = +h.tagName[1];
    if (last && l > last + 1) add("heading-skip", h, { from: last, to: l });
    last = l;
  }
  return out;
}
