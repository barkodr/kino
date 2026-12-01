// The page a device sees when its not on an allowed network and the admin hasnt approved it yet.
// The device code comes first: one press of Ask for Access and the admin allows it in Settings. Email sign in is the second option (docs/auth.md)
(() => {
  // On a TV (the app, or ?tv=1 to try it) the page uses the TV sizes: bigger text, 5 percent away from the edges, nothing running off the screen
  if (/KinoTV/.test(navigator.userAgent) || /[?&]tv=1/.test(location.search)) document.body.classList.add("tv");
  const $ = (s) => document.querySelector(s);
  const H = { "X-Kino": "1", "Content-Type": "application/json" };
  const msg = (t) => ($("#gateMsg").textContent = t);
  const WHERE = "Settings, Access, Allowed Devices";
  let signup = false, lastStatus = "";

  // What went wrong, in words: the server's own message when there is one, otherwise from the status (nginx and the proxy answer with plain pages)
  const why = (r, j) => {
    if (!r) return "Couldn't reach Kino, check your connection.";
    if (j && j.detail) return j.detail;
    if (r.status === 429) return "Too many tries in a short time, wait a minute and try again.";
    if (r.status === 502 || r.status === 503 || r.status === 504) return "Kino is restarting or busy, try again in a moment.";
    if (r.status === 403) return "That was blocked (error 403), tell the admin.";
    return `That didn't work (error ${r.status}), try again.`;
  };

  // Which part of the card shows: dev (the device code), in (email sign in) or up (create an account)
  const show = (pane, focus) => {
    for (const p of ["Dev", "In", "Up"]) $("#pane" + p).hidden = p.toLowerCase() !== pane;
    $("#showUp").hidden = !signup;
    const el = focus && $(focus);
    if (el) el.focus();
  };

  async function check() {
    const r = await fetch("/api/gate/status", { credentials: "same-origin" }).then((x) => x.json()).catch(() => null);
    if (!r) return msg("Couldn't reach Kino, check your connection.");
    if (r.allowed) { location.replace("/"); return; }
    signup = !!r.signup;
    $("#showUp").hidden = !signup;
    $("#gateCode").textContent = r.code || "···-···";
    const name = $("#gateName");
    if (!name.value && document.activeElement !== name) name.value = r.name || r.name_hint || "";
    if (r.status === lastStatus) return;
    lastStatus = r.status;
    if (r.status === "pending") {
      $("#gateForm").hidden = true;
      $("#devTitle").textContent = "Waiting for the Admin";
      $("#devLead").textContent = `Ask the admin to allow this code in ${WHERE}. Kino opens here by itself once they do.`;
      msg(r.name ? `Asked as "${r.name}".` : "");
      if (!$("#paneDev").hidden) $("#showSign").focus();
    } else if (r.status === "denied") {
      $("#gateForm").hidden = true;
      $("#devTitle").textContent = "Not Allowed";
      $("#devLead").textContent = `The admin turned this device down. If that was a mistake, ask them to allow this code in ${WHERE}.`;
      msg("");
    } else {
      $("#gateForm").hidden = false;
      $("#devTitle").textContent = "New Device";
      $("#devLead").textContent = "The admin allows each device once. After that, Kino opens here on any network.";
    }
  }

  $("#gateForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = $("#askBtn");
    b.disabled = true;
    const r = await fetch("/api/gate/request", { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify({ name: $("#gateName").value }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    b.disabled = false;
    if (!r || !r.ok) return msg(why(r, j));
    check();
  });

  // Signing in with an email account: any device, any network
  $("#signForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = e.target.querySelector("button"), m = $("#signMsg");
    b.disabled = true; m.textContent = "";
    const r = await fetch("/api/account/login", { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify({ email: $("#gateEmail").value, password: $("#gatePw").value }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (r && r.ok) { location.replace("/"); return; }
    m.textContent = why(r, j);
    $("#gatePw").value = "";
    b.disabled = false;
  });
  $("#forgotBtn").addEventListener("click", async () => {
    const m = $("#signMsg"), em = $("#gateEmail").value.trim();
    if (!em) { m.textContent = "Type your email above first, then choose Forgot your password."; $("#gateEmail").focus(); return; }
    const r = await fetch("/api/account/forgot", { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify({ email: em }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    m.textContent = r && r.ok ? "If that email has an account, a link to choose a new password is on its way." : why(r, j);
  });

  $("#showSign").onclick = () => show("in", "#gateEmail");
  $("#backDev").onclick = () => show("dev", $("#gateForm").hidden ? "#showSign" : "#askBtn");
  $("#showUp").onclick = () => show("up", "#upName");
  $("#upBack").onclick = () => show("in", "#gateEmail");

  // A rough strength hint while typing (the server does the real checks, including leaked password lists)
  const meter = () => {
    const pw = $("#upPw").value, el = $("#pwMeter");
    if (!pw) { el.textContent = ""; return; }
    const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
    const score = (pw.length >= 14 ? 2 : pw.length >= 10 ? 1 : 0) + (kinds >= 3 ? 1 : 0) + (new Set(pw).size >= 8 ? 1 : 0);
    el.textContent = pw.length < 10 ? "Too short, use at least 10 characters" : score >= 3 ? "Strong" : score === 2 ? "Okay, a longer one is better" : "Weak, try a few words together";
    el.dataset.s = pw.length < 10 ? "0" : String(score);
  };
  $("#upPw").addEventListener("input", meter);
  let upEmail = "";
  $("#upFormEl").addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = $("#upMsg"), b = e.target.querySelector("button[type=submit]");
    if ($("#upPw").value !== $("#upPw2").value) { m.textContent = "The two passwords don't match"; return; }
    b.disabled = true; m.textContent = ""; const was = b.textContent; b.textContent = "Checking and sending...";
    const r = await fetch("/api/account/signup", { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify({ name: $("#upName").value, email: $("#upEmail").value, password: $("#upPw").value, website: $("#upWebsite").value }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    b.disabled = false; b.textContent = was;
    if (!r || !r.ok) { m.textContent = why(r, j); return; }
    upEmail = $("#upEmail").value.trim().toLowerCase();
    $("#upTo").textContent = upEmail; $("#upForm").hidden = true; $("#upCode").hidden = false; $("#upCodeIn").focus();
  });
  $("#codeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = $("#codeMsg"), b = e.target.querySelector("button");
    b.disabled = true; m.textContent = "";
    const r = await fetch("/api/account/signup/verify", { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify({ email: upEmail, code: $("#upCodeIn").value }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    b.disabled = false;
    if (r && r.ok) { $("#upCode").hidden = true; $("#upWait").hidden = false; return; }
    m.textContent = why(r, j);
  });
  $("#resendBtn").addEventListener("click", async () => {
    await fetch("/api/account/signup/resend", { method: "POST", headers: H, credentials: "same-origin", body: JSON.stringify({ email: upEmail }) }).catch(() => null);
    $("#codeMsg").textContent = "If that email is waiting for a code, a new one is on its way (you can ask once a minute).";
  });

  // Old links to /gate#signup still open the account form when it can work
  check().then(() => {
    if (location.hash === "#signup" && signup) show("up", "#upName");
    else if (location.hash === "#signin") show("in", "#gateEmail");
    else if (!$("#gateForm").hidden) $("#askBtn").focus();
  });
  // Keeps checking so it opens straight away when the admin approves it
  setInterval(check, 8000);
})();
