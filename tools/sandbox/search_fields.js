// Measures one search field in the page. Read only, except that it moves the focus to each part of the field and back.
// Called as (opts) => {...} with opts = {id, tv, touch, inset}. Works on the old markup too (.search with a button in it) so before and after
// can be compared. Returns the numbers and a list of violations.
(o) => {
  const inp = document.getElementById(o.id);
  if (!inp) return { id: o.id, missing: true, violations: ["field not on the page"] };
  const field = inp.closest(".sf") || inp.closest(".search") || inp.closest(".field") || inp;
  const pill = field.classList.contains("sf") || field === inp ? inp : field;   // the box that has the fill
  const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const shown = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  const px = (v) => parseFloat(v) || 0;
  const v = [];
  const round = (n) => Math.round(n * 10) / 10;

  // ---- colours
  const parse = (s) => {
    let m = s.match(/rgba?\(([^)]+)\)/);
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    m = s.match(/color\(srgb ([^)]+)\)/);
    if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; }
    return [0, 0, 0, 0];
  };
  const over = (top, bot) => { const a = top[3] + bot[3] * (1 - top[3]); if (!a) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (top[i] * top[3] + bot[i] * bot[3] * (1 - top[3])) / a).concat([a]); };
  const pageBg = () => { const c = parse(getComputedStyle(document.documentElement).backgroundColor); return c[3] ? over(c, [255, 255, 255, 1]) : [0, 0, 0, 1]; };
  const bgOf = (el) => {
    const layers = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let acc = layers.length && layers[layers.length - 1][3] >= 1 ? layers.pop() : pageBg();
    while (layers.length) acc = over(layers.pop(), acc);
    return acc;
  };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

  const P = R(pill), F = R(field);
  const pcs = getComputedStyle(pill), ics = getComputedStyle(inp);
  const out = { id: o.id, kind: field.classList.contains("sf") ? "sf" : field.className || field.tagName, pill: P, zoom,
    radius: px(pcs.borderTopLeftRadius), font: round(px(ics.fontSize) * zoom), buttons: [] };

  // text area: the input's own box minus its padding
  const T = R(inp);
  const text = { l: T.l + px(ics.paddingLeft) * zoom, r: T.r - px(ics.paddingRight) * zoom };
  out.text = text;
  const btns = [...field.querySelectorAll("button")].filter(shown);
  const placeholder = parse(getComputedStyle(inp, "::placeholder").color);
  const pillBg = bgOf(pill);
  out.placeholder_contrast = round(ratio(over(placeholder, pillBg), pillBg));
  if (out.placeholder_contrast < 4.5) v.push(`placeholder contrast ${out.placeholder_contrast} < 4.5`);
  const minFont = o.tv ? (innerWidth >= 1800 ? 20 : 14) : 14;
  if (out.font < minFont) v.push(`input text ${out.font}px < ${minFont}px`);
  if ((o.touch || o.tv) && P.h < 44 - 0.5) v.push(`field ${round(P.h)}px tall < 44`);

  const inner = P.h;
  btns.forEach((b, i) => {
    const B = R(b), cs = getComputedStyle(b), name = b.getAttribute("aria-label") || b.textContent.trim() || b.id || "button";
    const svg = b.querySelector("svg");
    const icon = parse(getComputedStyle(svg || b).color);
    const fill = bgOf(b);
    const rec = { name, rect: B, h: round(B.h), w: round(B.w), radius: px(cs.borderTopLeftRadius), fill: fill.map(Math.round), icon_contrast: round(ratio(over(icon, fill), fill)),
      top_gap: round(B.t - P.t), bottom_gap: round(P.b - B.b) };
    // a bigger area to press than the button you see (a ::before laid over it)
    const bf = getComputedStyle(b, "::before");
    let hit = { ...B };
    if (bf.content && bf.content !== "none" && bf.position === "absolute") {
      hit = { l: B.l - Math.max(0, -px(bf.left)) * zoom, r: B.r + Math.max(0, -px(bf.right)) * zoom, t: B.t - Math.max(0, -px(bf.top)) * zoom, b: B.b + Math.max(0, -px(bf.bottom)) * zoom };
      hit.w = hit.r - hit.l; hit.h = hit.b - hit.t;
    }
    rec.hit = { w: round(hit.w), h: round(hit.h) };
    const want = inner - 2 * o.inset * zoom;   // a 1080p screen is zoomed 1.2, the inset with it
    if (Math.abs(B.h - want) > 1) v.push(`${name}: height ${rec.h} is not the inner height ${round(inner)} minus ${o.inset}px (x${zoom}) each side (${round(want)})`);
    if (Math.abs(rec.top_gap - rec.bottom_gap) > 1) v.push(`${name}: not centred (top ${rec.top_gap}, bottom ${rec.bottom_gap})`);
    if (B.l < P.l - 0.5 || B.r > P.r + 0.5 || B.t < P.t - 0.5 || B.b > P.b + 0.5) v.push(`${name}: sticks out of the field`);
    if (B.l < text.r - 0.5 && B.r > text.l) v.push(`${name}: overlaps the text area (text ends at ${round(text.r)}, button starts at ${round(B.l)})`);
    if (rec.icon_contrast < 3) v.push(`${name}: icon contrast ${rec.icon_contrast} < 3 against its fill`);
    const circ = Math.abs(rec.radius - Math.min(B.w, B.h) / 2) <= 1 || rec.radius >= Math.min(B.w, B.h) / 2;
    const nested = Math.abs(rec.radius - (out.radius - o.inset)) <= 1;
    if (!circ && !nested) v.push(`${name}: radius ${rec.radius} is neither round nor the field's ${out.radius} minus the inset`);
    if (o.tv && (B.w < 44 - 0.5 || B.h < 44 - 0.5)) v.push(`${name}: ${rec.w}x${rec.h} focus target < 44 on TV`);
    if (o.touch && !o.tv && (hit.w < 44 - 0.5 || hit.h < 44 - 0.5)) v.push(`${name}: ${rec.hit.w}x${rec.hit.h} tap target < 44`);
    out.buttons.push(rec);
  });
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = R(btns[i]), b = R(btns[j]);
    if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) v.push(`buttons ${i} and ${j} overlap`);
  }

  // ---- focus: a ring that shows, is not cut off by a scroll box, and moves nothing
  const ringOf = (e) => {
    const cs = getComputedStyle(e);
    let ext = 0, color = null;
    if (cs.outlineStyle !== "none" && px(cs.outlineWidth) > 0) { ext = Math.max(ext, px(cs.outlineWidth) + px(cs.outlineOffset)); color = parse(cs.outlineColor); }
    // box-shadow: the first ring (no blur) wins; "rgb(...) 0px 0px 0px 3px"
    (cs.boxShadow || "").split(/,(?![^(]*\))/).forEach((sh) => {
      if (/inset/.test(sh)) return;
      const nums = sh.replace(/(rgba?|color)\([^)]*\)/g, "").trim().split(/\s+/).map(px);
      const col = (sh.match(/(rgba?|color)\([^)]*\)/) || [""])[0];
      if (nums.length >= 4 && nums[2] === 0 && nums[3] > 0 && parse(col)[3] > 0.3) { if (nums[3] > ext) { ext = nums[3]; color = parse(col); } }
    });
    return { ext: ext * zoom, color };
  };
  // no transitions while measuring, so a ring is read at its end state
  const still = document.createElement("style");
  still.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; }";
  document.head.appendChild(still);
  const was = document.activeElement;
  const parts = [inp].concat(btns);
  out.focus = [];
  const before = R(field);
  parts.forEach((e) => {
    // what draws the ring: the button itself, or for the text box the field around it (old markup lit the whole .search with :focus-within)
    e.focus({ preventScroll: true });
    const ringEl = e === inp ? (pill === inp ? inp : field) : e;
    let ring = ringOf(ringEl);
    if (!ring.ext && e === inp) ring = ringOf(inp);
    const E = R(ringEl);
    const name = e === inp ? "field" : e.getAttribute("aria-label") || e.textContent.trim();
    const rec = { name, ring: round(ring.ext) };
    if (!ring.ext) v.push(`${name}: no visible focus ring`);
    else {
      const bg = bgOf(field.parentElement || document.body);
      rec.ring_contrast = round(ratio(over(ring.color, bg), bg));
      if (rec.ring_contrast < 3) v.push(`${name}: focus ring contrast ${rec.ring_contrast} < 3`);
      const box = { l: E.l - ring.ext, r: E.r + ring.ext, t: E.t - ring.ext, b: E.b + ring.ext };
      for (let a = ringEl.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === "visible" && cs.overflowY === "visible" && cs.clipPath === "none") continue;
        const A = R(a);
        if (box.l < A.l - 0.5 || box.r > A.r + 0.5 || box.t < A.t - 0.5 || box.b > A.b + 0.5) { v.push(`${name}: focus ring cut off by ${a.className || a.tagName}`); break; }
      }
    }
    const now = R(field);
    if (Math.abs(now.w - before.w) > 0.5 || Math.abs(now.h - before.h) > 0.5 || Math.abs(now.l - before.l) > 0.5) v.push(`${name}: focus changes the field's size`);
    out.focus.push(rec);
  });
  if (was && was.focus) was.focus({ preventScroll: true }); else inp.blur();
  still.remove();
  out.hscroll = document.documentElement.scrollWidth > innerWidth + 1;
  if (out.hscroll) v.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${innerWidth})`);
  out.violations = v;
  return out;
}
