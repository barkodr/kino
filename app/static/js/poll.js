// Polling for pages that keep up to date.
import { S } from "./state.js";
import { focusKey, refocus } from "./focus.js";

export function startPoll(fn, ms) {
  stopPoll();
  // Each poll gets its own object, so a loop thats been stopped and restarted while a fetch was in flight dies instead of going on as an orphan
  const mine = S.POLL = { t: null };
  const tick = async () => {
    const k = focusKey(document.activeElement);
    try { await fn(); } catch (e) { if (e.message !== "pick profile") console.warn(e); }
    if (S.POLL !== mine) return;
    refocus(k);
    mine.t = setTimeout(tick, document.hidden ? ms * 5 : ms);
  };
  tick();
}
export function stopPoll() { if (S.POLL) clearTimeout(S.POLL.t); S.POLL = null; }