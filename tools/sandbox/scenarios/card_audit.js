// Read only check of every card picture on the page (Home rows, the hero, Wrapped). Run with page.evaluate(source).
// A card is fine when it shows a loaded picture, or a fallback (.ph: a tile with the name, or the poster blurred behind it).
// Problems: "broken" (an img that failed and is still there, the browser's broken picture icon), "empty" (no picture and no fallback).
// Cards whose lazy picture has not been asked for yet (far off to the side) count as "waiting", not as a problem.
(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > 0.05; };
  const name = (c) => (c.getAttribute("aria-label") || c.querySelector(".cap, .tvc-name, .fresh-name, .kw-h, h2")?.textContent || c.textContent || "").trim().slice(0, 60);
  const out = { cards: 0, ok: 0, fallback: 0, waiting: 0, problems: [] };
  const boxes = [...document.querySelectorAll(".shelf .tile .art, .fresh-card .fresh-bg, .hero-slide.on .hero-bg, .kw-art")];
  for (const box of boxes) {
    if (!vis(box) || box.closest(".more-card")) continue;  // the TV's "All Movies" card is text by design
    out.cards++;
    const card = box.closest(".tile, .fresh-card, .hero-slide, .kw-s, li") || box;
    const imgs = [...box.querySelectorAll("img")].filter((i) => !i.classList.contains("logo-over") && !i.classList.contains("fresh-logo"));
    const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute("src") && vis(i));
    const shown = imgs.filter((i) => i.complete && i.naturalWidth > 0 && vis(i));
    const fb = [...box.querySelectorAll(".ph, .ph-art, .kw-ph, .hero-ph")].filter(vis);
    const waiting = imgs.filter((i) => !i.complete);
    if (broken.length) out.problems.push({ what: "broken", name: name(card), src: broken[0].getAttribute("src") });
    else if (shown.length) out.ok++;
    else if (fb.length) out.fallback++;
    else if (waiting.length) out.waiting++;
    else out.problems.push({ what: "empty", name: name(card) });
  }
  return out;
})()
