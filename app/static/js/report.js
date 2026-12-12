// Report Error button and the manual error report.
import { esc } from "./util.js";
import { errContext } from "./errors.js";
import { api } from "./api.js";

export const reportBtn = (stage, message) => `<button class="btn secondary small" data-report="${esc(String(message || "").slice(0, 300))}" data-stage="${esc(stage)}">Report Error</button>`;

// Every message the player shows is an error, so each one has Report Error: one report to the server (Server page, Error Reports) with what was
// playing, the message and the page's last steps. After it is sent the button says so and is switched off
export async function reportError(stage, message, btn) {
  if (btn) btn.disabled = true;
  try {
    await api("/api/error-report", { stage, message, kind: "manual", ...errContext() });
    if (btn) btn.textContent = "Reported, thanks";
  } catch (e) { if (btn) { btn.disabled = false; btn.textContent = "Couldn't send, try again"; } }
}

export function start_report() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-report]");
    if (!b) return;
    e.preventDefault();
    reportError(b.dataset.stage || "error", b.dataset.report, b);
  });
}
