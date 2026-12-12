// Settings.
import { $, $$, ANDROID, TV, ago, app, esc } from "./util.js";
import { ic, pav } from "./icons.js";
import { ME, S, hooks, isAdmin } from "./state.js";
import { confirmSheet, sheet, soundSettings, toast, wireSoundSettings } from "./ui.js";
import { api } from "./api.js";
import { applyPrefs, themePicker, wireThemePicker } from "./theme.js";
import { drawAddons, drawDevices, drawLiveAdmin, foldOpen, listFold } from "./settings_admin.js";
import { NATIVE_KEY, SURR_KEY, defaultPlayer, nativeOk, playerBroken, surroundSetting } from "./player/caps.js";
import { adminLogin, editProfile, pinPad, splitJoint } from "./profiles.js";
import { topbar, wireTopbar } from "./sidebar.js";
import { drawInterests } from "./history.js";


// ---------------------------------------------------------- settings
const LANG_OPTS = ["English", "German", "French", "Spanish", "Italian", "Dutch", "Polish", "Portuguese", "Russian", "Japanese", "Korean", "Chinese", "Swedish", "Danish", "Norwegian", "Finnish", "Turkish", "Arabic", "Hindi"];

export async function pageSettings() {
  const n = S.ROUTE_N;
  const me = await api("/api/me");
  if (n !== S.ROUTE_N) return;
  ME.profile = me.profile; ME.admin = me.admin; ME.ip = me.ip;
  const p = ME.profile, pr = p.prefs;
  const sel = (id, opts, val) => `<select class="plain" id="${id}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  // A Playback card: its title, one plain line about it, and a spot that says Saved when one of its settings changes. The card is closed by the caller
  const pbCard = (id, title, about) => `<section class="card set-card pb-card" data-tab="playback" id="${id}"><div class="set-card-head"><h2 class="set-title">${title}</h2><span class="secondary pb-saved" aria-live="polite"></span></div><p class="secondary set-hint">${about}</p>`;
  const toggle = (id, on, label, hint) => `<label class="set-row"><span><b>${label}</b>${hint ? `<span class="secondary">${hint}</span>` : ""}</span><input type="checkbox" class="switch" id="${id}" ${on ? "checked" : ""}></label>`;

  const SET_TABS = [["you", "You"], ["playback", "Playback"], ["access", "Access"], ...(isAdmin() ? [["addons", "Live TV & Addons"]] : [])];
  let curTab = "you";
  try { const v = localStorage.getItem("kino-settings-tab"); if (SET_TABS.some((t) => t[0] === v)) curTab = v; } catch (_) {}
  app.innerHTML = topbar("settings") + `<main class="page admin-page settings" data-active="${curTab}">
      <h1 class="large-title">Settings</h1>
      <nav class="admin-tabs" role="tablist" aria-label="Settings">${SET_TABS.map(([k, l]) => `<button role="tab" data-stab="${k}" aria-selected="${k === curTab}">${l}</button>`).join("")}</nav>
      <section class="card set-card" data-tab="you">
        <h2 class="set-title">Profile</h2>
        <div class="set-profile">${pav(p, "lg")}<div class="grow"><div class="set-name">${esc(p.name)}</div><div class="secondary">${p.members ? `A joint profile for ${esc(p.members.map((m) => m.name).join(" and "))}. It sees both of their history and what they like, and what you watch here counts for both of them.` : "Everyone on this profile shares the watch history and these settings."}</div></div>
          <button class="btn secondary small" id="editMe">${ic("pencil")} Edit</button></div>
        ${p.members ? `<div class="set-row"><span><b>Joint Profile</b><span class="secondary">${p.locked ? `Opens with ${esc(p.members.map((m) => m.name).join("'s or "))}'s code` : "Locks when either of you sets a code on your own profile"}</span></span>
          <span class="actions"><button class="btn secondary small" id="splitMe">${ic("people")} Split</button></span></div>`
      : `<div class="set-row"><span><b>Profile Lock</b><span class="secondary">${p.locked ? "A 4 digit code is needed to open this profile" : "Ask for a 4 digit code when someone picks this profile"}</span></span>
          <span class="actions">${p.locked ? `<button class="btn secondary small" id="pinChange">Change Code</button><button class="btn secondary small" id="pinOff">Remove</button>` : `<button class="btn secondary small" id="pinSet">${ic("lock")} Set Code</button>`}</span></div>`}
      </section>
      <section class="card set-card" id="intCard" data-tab="you"><h2 class="set-title">Your Interests</h2><div class="sk sk-line" style="width:60%"></div></section>
      <section class="card set-card" data-tab="you">
        <h2 class="set-title">Appearance</h2>
        <div class="set-row"><span><b>Theme</b><span class="secondary">Automatic follows this device's light or dark setting</span></span>${themePicker("setTheme")}</div>
        ${soundSettings()}
      </section>
      <section class="card set-card" data-tab="you">
        <h2 class="set-title">Android App</h2>
        ${ANDROID ? `<div class="set-row"><span><b>Kino for Android ${esc(window.KinoAndroid.version())}</b><span class="secondary">You're using the app${TV ? " on a TV" : ""}. Get updates from the same link below.</span></span></div>` : ""}
        ${ANDROID && playerBroken() ? `<div class="set-row"><span><b>Kino Player</b><span class="secondary">The Kino Player crashed on this device, so videos play in the web player for now. Try it again if the app has been updated.</span></span><button class="btn secondary small" id="pTryNative">Try Again</button></div>` : ""}
        ${nativeOk() ? `<div class="set-row"><span><b>Default Player</b><span class="secondary">Kino Player is the app's own, smoothest and the one to use. Android Player is the device's built in one, it can fix broken colours on some TVs but can't play live TV. Web Player is the page's own, the same as on a computer. Live TV always uses the Kino Player (and falls back to the Web Player if that can't open a channel)</span></span>
          <select class="plain" id="pPlayer" aria-label="Default player">${[["exo", "Kino Player"], ["android", "Android Player"], ["web", "Web Player"]].filter(([v]) => !(TV && v === "web")).map(([v, l]) => `<option value="${v}" ${v === defaultPlayer() ? "selected" : ""}>${l}</option>`).join("")}</select></div>` : ""}
        <div class="set-row"><span><b>Phones, Tablets and Android TV</b><span class="secondary">Full screen player, picture in picture, voice search and TV remote support</span></span>
          <a class="btn secondary small" href="/app" download>${ic("download")} Download</a></div>
        <div class="set-row"><span><b>Fire TV</b><span class="secondary">Install the free Downloader app, then type <b class="mono">${esc(location.host)}/app</b> into it</span></span></div>
      </section>
      ${pbCard("pbAudio", "Audio and Subtitles", "Which language plays and how subtitles look. Kino picks them by itself when a video has them.")}
        <div class="set-row"><span><b>Audio Language</b><span class="secondary">Picked automatically when a film has more than one</span></span>${sel("pAudioL", [["", "Original"], ...LANG_OPTS.map((l) => [l, l])], pr.audio_lang)}</div>
        <div class="set-row"><span><b>Surround Sound</b><span class="secondary">Keeps 5.1 and 7.1 sound when a video is converted, on this device only. Auto asks this browser how many speakers it has, if that gets it wrong pick 5.1 or 7.1. Off is stereo</span></span>${sel("pSurr", [["auto", "Auto"], ["off", "Off"], ["6", "5.1"], ["8", "7.1"]], surroundSetting())}</div>
        <div class="set-row"><span><b>Subtitles</b><span class="secondary">Turned on automatically when the language is there</span></span>${sel("pSubL", [["", "Off"], ...LANG_OPTS.map((l) => [l, l])], pr.sub_lang)}</div>
        <div class="set-row"><span><b>Subtitle Size</b></span>${sel("pSubS", [["s", "Small"], ["m", "Medium"], ["l", "Large"], ["xl", "Extra Large"]], pr.sub_size)}</div>
        <div class="set-row"><span><b>Subtitle Colour</b></span>${sel("pSubC", [["white", "White"], ["yellow", "Yellow"], ["cyan", "Cyan"], ["green", "Green"]], pr.sub_color || "white")}</div>
        <div class="set-row"><span><b>Subtitle Background</b><span class="secondary">A box behind the words makes them easiest to read</span></span>${sel("pSubB", [["box", "Box"], ["shadow", "Shadow only"], ["none", "None"]], pr.sub_bg || "box")}</div>
      </section>
      ${pbCard("pbNext", "Next Episode and Intros", "What happens when an episode ends, and when nobody has touched anything for a while.")}
        ${toggle("pAuto", pr.autoplay, "Autoplay Next Episode", "Starts the next episode after a short countdown")}
        ${toggle("pSkip", pr.skip_intro, "Skip Intros Automatically", "Only works where Kino knows the intro")}
        <div class="set-row"><span><b>Are You Still Watching?</b><span class="secondary">Pauses and asks after this long with nobody touching anything</span></span>${sel("pStillAfter", [["0", "Never"], ["30", "30 Minutes"], ["60", "1 Hour"], ["90", "1.5 Hours"], ["120", "2 Hours"], ["180", "3 Hours"], ["240", "4 Hours"]], String(pr.still_watching || 0))}</div>
      </section>
      ${pbCard("pbSources", "Sources and Loading", "How Kino starts a video and what it does when a copy doesn't work.")}
        ${toggle("pFake", pr.auto_next_source, "Switch Sources Automatically", "When a copy turns out to be a 30 second placeholder (TorBox sends one when a download didn't really finish) or keeps buffering, the next source plays by itself instead of asking")}
        ${toggle("pAutoErr", pr.auto_error_reports !== false, "Send Error Reports Automatically", "When something breaks on this device (a page that won't load, a video that won't start, a server error) a short report goes to the server by itself, so it can be fixed without you having to tell anyone. It holds what was playing and the last few steps, never passwords or links with keys. Turn off to send reports only with the Report Error button")}
        ${toggle("pEngSrc", pr.english_sources !== false, "English Sources Only", "Hides sources in other languages (Russian, Hindi, Italian and so on). English, German and French stay: German and French ones are listed apart, after the English ones, and only play when you pick one (or set your Audio Language to German or French). If nothing else is left they all show")}
        ${toggle("pLoadStats", pr.load_stats !== false, "Loading Details", "Shows what Kino is doing while a video starts, like the speed and audio track")}
      </section>
      ${pbCard("pbBrowse", "Previews and Artwork", "Trailers and pictures while you look around, before anything plays.")}
        ${toggle("pPrev", pr.previews !== false, "Autoplay Previews", "Plays a trailer when you hover over a film or show, and in the background of its page. Only on computers, and it uses data")}
        ${toggle("pPrevSnd", pr.preview_sound !== false, "Sound on Previews", "Trailers that play on their own start with the sound on (your browser only allows it once you've clicked something on the page). Turn off to start them muted")}
        ${toggle("pBlur", pr.blur_watched, "Blur Watched", "Blurs the artwork of films and episodes you've already watched")}
      </section>
      ${pbCard("pbLive", "Live TV", "Which channels the Live TV page lists.")}
        ${toggle("pLiveEng", pr.live_english !== false, "English Channels Only", "Hides channels in other languages, like the Polish, Czech or Hindi ones that sit in a UK playlist. Channels with no known language still show")}
        ${toggle("pLiveAll", pr.live_all_countries, "Show All Countries in Live TV", "Live TV only lists the UK, US, France and Germany. Turn this on to see channels from every other country too")}
      </section>
      ${pbCard("pbShare", "Sharing", "What addons get to know about this profile.")}
        ${toggle("pShare", pr.share_events, "Share Watch Activity with Addons", "Lets tracking addons like Trakt see what this profile watches")}
      </section>
      ${isAdmin() ? `<div id="adminSettings"><div class="card skel" data-tab="access" style="height:160px"></div></div>` : `
      <section class="card set-card" data-tab="access"><h2 class="set-title">Admin</h2><div class="set-row"><span><b>Admin Tools</b><span class="secondary">Profiles, allowed networks, addons, sync and server</span></span><button class="btn secondary small" id="setAdminIn">${ic("lock")} Sign In</button></div></section>`}
    </main>`;
  wireTopbar();
  const setTab = (k) => { const m = $("main.settings"); if (!m) return; m.dataset.active = k; $$("[data-stab]", m).forEach((b) => b.setAttribute("aria-selected", String(b.dataset.stab === k))); try { localStorage.setItem("kino-settings-tab", k); } catch (_) {} };
  $$("[data-stab]").forEach((b) => (b.onclick = () => setTab(b.dataset.stab)));
  $("#editMe").onclick = () => editProfile(p, () => hooks.route());
  const setPin = async (remove) => {
    let old = "";
    if (p.locked) {
      old = await pinPad("Enter the Current Code", async (c) => c);
      if (!old) return;
    }
    let code = "";
    if (!remove) {
      code = await pinPad("Choose a 4 Digit Code", async (c) => c, "You'll need it every time you open this profile");
      if (!code) return;
      const again = await pinPad("Enter It Again", async (c) => { if (c !== code) throw new Error("Those codes don't match"); return c; });
      if (!again) return;
    }
    try { const r = await api("/api/profile/pin", { old, pin: code }); ME.profile = r.profile; toast(remove ? "Lock removed" : "Profile locked"); hooks.route(); }
    catch (e) { toast(e.message, 5000); }
  };
  const sm = $("#splitMe"); if (sm) sm.onclick = () => splitJoint(p);
  const ps = $("#pinSet"), pc = $("#pinChange"), po = $("#pinOff");
  if (ps) ps.onclick = () => setPin(false);
  if (pc) pc.onclick = () => setPin(false);
  if (po) po.onclick = () => setPin(true);
  wireThemePicker($("#setTheme"));
  wireSoundSettings(app);
  drawInterests();
  const saveP = async (ev) => {
    const prefs = { audio_lang: $("#pAudioL").value, sub_lang: $("#pSubL").value, sub_size: $("#pSubS").value, sub_color: $("#pSubC").value, sub_bg: $("#pSubB").value, autoplay: $("#pAuto").checked, skip_intro: $("#pSkip").checked, share_events: $("#pShare").checked, blur_watched: $("#pBlur").checked, still_watching: Number($("#pStillAfter").value), load_stats: $("#pLoadStats").checked, previews: $("#pPrev").checked, preview_sound: $("#pPrevSnd").checked, auto_next_source: $("#pFake").checked, live_all_countries: $("#pLiveAll").checked, live_english: $("#pLiveEng").checked, english_sources: $("#pEngSrc").checked, auto_error_reports: $("#pAutoErr").checked };
    const r = await api("/api/profile", { prefs }, "PUT");
    ME.profile = r.profile;
    applyPrefs();
    const said = ev && ev.target && ev.target.closest(".pb-card") ? $(".pb-saved", ev.target.closest(".pb-card")) : null;
    if (said) { said.textContent = "Saved"; clearTimeout(said._t); said._t = setTimeout(() => { said.textContent = ""; }, 1800); }
  };
  ["pAudioL", "pSubL", "pSubS", "pSubC", "pSubB", "pAuto", "pSkip", "pBlur", "pShare", "pStillAfter", "pLoadStats", "pFake", "pPrev", "pPrevSnd", "pLiveEng", "pLiveAll", "pEngSrc", "pAutoErr"].forEach((id) => $("#" + id).addEventListener("change", saveP));
  const su = $("#pSurr"); if (su) su.onchange = () => {
    try { localStorage.setItem(SURR_KEY, su.value); } catch (_) {}
    try { if (window.KinoAndroid && typeof window.KinoAndroid.setSurround === "function") window.KinoAndroid.setSurround(su.value); } catch (_) {}
    const card = su.closest(".pb-card"), said = card ? $(".pb-saved", card) : null; if (said) { said.textContent = "Saved"; setTimeout(() => { said.textContent = ""; }, 1800); }
  };
  const si = $("#setAdminIn"); if (si) si.onclick = () => adminLogin(() => hooks.route());
  const tn = $("#pTryNative"); if (tn) tn.onclick = () => { try { window.KinoAndroid.resetPlayer(); } catch (_) {} toast("The Kino Player is back on"); hooks.route(); };
  const pp = $("#pPlayer"); if (pp) pp.onchange = () => {
    const v = pp.value;
    try { localStorage.setItem(NATIVE_KEY, v === "web" ? "0" : "1"); } catch (_) {}
    if (v !== "web" && typeof window.KinoAndroid.setPlayer === "function") window.KinoAndroid.setPlayer(v);
    toast(v === "web" ? "Videos play in the web player" : v === "android" ? "Videos play in the Android player" : "Videos play in the Kino player");
  };
  drawAccountCard();
  if (isAdmin()) drawAdminSettings();
}

// ---- accounts: each person signs in with their email and a password, on any device
const acWhen = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "never");
async function drawPeople() {
  const box = $("#peopleBody");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/accounts"); } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
  const badge = $("#peopleBadge"); if (badge) { const nw = r.waiting.length + (r.signups || []).length; badge.hidden = !nw; badge.textContent = `${nw} waiting`; }
  box.innerHTML = `${r.mail ? "" : `<div class="note">${ic("info")} Email isn't set up on the server yet, so invites can't be sent. You'll get a link to pass on yourself. Set SMTP_HOST, SMTP_USER and SMTP_PASS in /etc/kino/kino.env.</div>`}
      ${(r.signups || []).length ? `<h3 class="sr-sub">Asked To Join</h3><div class="list">${r.signups.map((i) => `<div class="li li-acct"><span class="grow"><b>${esc(i.name)}</b> <span class="secondary">${esc(i.email)} · confirmed their email ${esc(acWhen(i.created))}</span></span>
        <button class="btn primary small" data-sapprove="${i.id}">Approve</button><button class="btn secondary small" data-sdeny="${i.id}">Deny</button></div>`).join("")}</div>` : ""}
      ${r.waiting.length ? `<h3 class="sr-sub">Waiting For You</h3><div class="list">${r.waiting.map((i) => `<div class="li li-acct"><span class="grow"><b>${esc(i.name || i.email)}</b> <span class="secondary">${esc(i.email)} · asked by ${esc(i.by)}</span></span>
        <button class="btn primary small" data-iapprove="${i.id}">Approve</button><button class="btn secondary small" data-ideny="${i.id}">Deny</button></div>`).join("")}</div>` : ""}
      ${listFold("peopleList", `Accounts (${r.accounts.length})`, `<div class="list">${r.accounts.map((a) => `<div class="li li-acct"><span class="grow"><b>${esc(a.name)}</b> <span class="secondary">${esc(a.email)} · signed in on ${a.devices} device${a.devices === 1 ? "" : "s"} · last ${esc(acWhen(a.last_login))}</span></span>
        <label class="inline-check" title="Trusted people can invite their family, you approve each one"><input type="checkbox" class="switch" data-atrust="${a.id}" ${a.trusted ? "checked" : ""}> Can invite</label>
        <button class="btn secondary small" data-areset="${a.id}">Reset Password</button><button class="btn secondary small" data-aremove="${a.id}">Remove</button></div>`).join("") || `<p class="secondary">Nobody has an account yet. Invite someone below.</p>`}</div>`)}
      ${r.sent.length ? `<h3 class="sr-sub">Invites Sent</h3><div class="list">${r.sent.map((i) => `<div class="li li-acct"><span class="grow">${esc(i.name || i.email)} <span class="secondary">${esc(i.email)} · open until ${esc(acWhen(i.expires))}</span></span><button class="btn secondary small" data-iresend="${i.id}">Send Again</button></div>`).join("")}</div>` : ""}
      <form class="invite-form" id="inviteForm"><input class="plain" id="invName" placeholder="Name" maxlength="40" autocomplete="off"><input class="plain" id="invEmail" type="email" placeholder="Email to invite" required autocomplete="off">
        <label class="inline-check"><input type="checkbox" class="switch" id="invTrust"> Can invite</label><button class="btn primary small" type="submit">${ic("plus")} Invite</button></form>
      <p class="secondary" style="font-size:13px;margin-top:6px">Mail comes from ${esc(r.mail_from)}. People who ask to join are emailed to ${esc((r.approvers || []).join(", ") || "nobody yet (set APPROVER_EMAIL)")}. The old device and network approvals keep working next to accounts.</p>`;
  const showLink = (res) => { if (res.link) { const sh = sheet(`<h2>Invite link</h2><p class="secondary">Email isn't set up, so send this link yourself. It works once, for 7 days.</p><input class="plain" readonly value="${esc(res.link)}" style="width:100%" id="invLinkBox"><div class="actions end"><button class="btn primary" data-close>Done</button></div>`); setTimeout(() => $("#invLinkBox", sh.el).select(), 60); } };
  $("#inviteForm").onsubmit = async (e) => {
    e.preventDefault();
    try { const res = await api("/api/admin/accounts/invite", { email: $("#invEmail").value, name: $("#invName").value, trusted: $("#invTrust").checked }); toast(res.sent ? "Invite sent" : "Invite made"); showLink(res); drawPeople(); } catch (err) { toast(err.message, 5000); }
  };
  $$("[data-sapprove]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/accounts/signups/${b.dataset.sapprove}/approve`, {}).catch((e) => toast(e.message)); toast("Approved, they've been told"); drawPeople(); }));
  $$("[data-sdeny]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/accounts/signups/${b.dataset.sdeny}/deny`, {}).catch((e) => toast(e.message)); drawPeople(); }));
  $$("[data-iapprove]", box).forEach((b) => (b.onclick = async () => { const res = await api(`/api/admin/accounts/invites/${b.dataset.iapprove}/approve`, {}).catch((e) => toast(e.message)); if (res) { toast(res.sent ? "Approved, the invite is on its way" : "Approved"); showLink(res); drawPeople(); } }));
  $$("[data-ideny]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/accounts/invites/${b.dataset.ideny}/deny`, {}); drawPeople(); }));
  $$("[data-iresend]", box).forEach((b) => (b.onclick = async () => { const res = await api(`/api/admin/accounts/invites/${b.dataset.iresend}/resend`, {}).catch((e) => toast(e.message)); if (res) { toast(res.sent ? "Sent again" : "New link made"); showLink(res); } }));
  $$("[data-atrust]", box).forEach((b) => (b.onchange = async () => { await api(`/api/admin/accounts/${b.dataset.atrust}`, { trusted: b.checked }, "PUT"); toast(b.checked ? "They can invite family now" : "They can't invite any more"); }));
  $$("[data-areset]", box).forEach((b) => (b.onclick = async () => { const res = await api(`/api/admin/accounts/${b.dataset.areset}/reset`, {}).catch((e) => toast(e.message)); if (res) { toast(res.sent ? "A reset link is on its way" : "Reset link made"); showLink(res); } }));
  $$("[data-aremove]", box).forEach((b) => (b.onclick = async () => {
    if (await confirmSheet("Remove this person?", "Their account is deleted and every device they were signed in on stops working straight away.", "Remove", true)) { await api(`/api/admin/accounts/${b.dataset.aremove}`, undefined, "DELETE"); toast("Removed"); drawPeople(); }
  }));
}

// The signed in person's own account: devices, password, and inviting family when they are allowed to
async function drawAccountCard() {
  const r = await api("/api/account").catch(() => null);
  const host = $("#acctCard") || (() => { const sec = document.createElement("section"); sec.className = "card set-card"; sec.id = "acctCard"; sec.dataset.tab = "access"; const first = $(".set-card"); if (first && first.parentElement) first.parentElement.insertBefore(sec, first); return sec; })();
  if (!r || !r.account) { host.remove(); return; }
  const a = r.account;
  host.innerHTML = `<h2 class="set-title">Your Account</h2>
      <div class="set-row"><span><b>${esc(a.name)}</b><span class="secondary">${esc(a.email)}</span></span><span class="actions"><button class="btn secondary small" id="acPw">Change Password</button><button class="btn secondary small" id="acOut">Sign Out</button></span></div>
      ${listFold("acDevs", `Signed in on ${r.sessions.length} device${r.sessions.length === 1 ? "" : "s"}`, `<div class="list">${r.sessions.map((s) => `<div class="li"><span class="grow">${esc(s.ua || "A browser")}${s.this ? " <span class=\"badge\">This device</span>" : ""} <span class="secondary">last used ${esc(acWhen(s.last_seen))}</span></span>${s.this ? "" : `<button class="btn secondary small" data-sout="${esc(s.id)}">Sign Out</button>`}</div>`).join("")}</div>`)}
      ${a.trusted ? `<h3 class="sr-sub">Invite Family</h3>${r.invites.length ? `<div class="list">${r.invites.map((i) => `<div class="li"><span class="grow">${esc(i.name || i.email)} <span class="secondary">${esc(i.email)} · ${i.status === "awaiting" ? "waiting for the admin to approve" : "invite sent"}</span></span></div>`).join("")}</div>` : ""}
        <form class="invite-form" id="acInvite"><input class="plain" id="aiName" placeholder="Name" maxlength="40" autocomplete="off"><input class="plain" id="aiEmail" type="email" placeholder="Their email" required autocomplete="off"><span></span><button class="btn primary small" type="submit">${ic("plus")} Invite</button></form>
        <p class="secondary" style="font-size:13px">${a.free ? "They get the invite straight away." : "The admin approves each invite before it is sent."}</p>` : ""}`;
  $("#acOut").onclick = async () => { await api("/api/account/logout", {}); location.href = "/gate"; };
  $("#acPw").onclick = () => {
    const sh = sheet(`<h2>Change Password</h2><div class="ac-form"><label class="ac-field"><span>Current password</span><input id="cpOld" type="password" autocomplete="current-password"></label><label class="ac-field"><span>New password (at least 10 characters)</span><input id="cpNew" type="password" autocomplete="new-password"></label></div>
        <p class="secondary" style="font-size:13px">You'll be signed out of your other devices.</p><div class="actions end"><button class="btn secondary" data-close>Cancel</button><button class="btn primary" id="cpGo">Save</button></div>`);
    $("#cpGo", sh.el).onclick = async () => { try { await api("/api/account/password", { current: $("#cpOld").value, new: $("#cpNew").value }); sh.close(); toast("Password changed"); } catch (e) { toast(e.message, 5000); } };
  };
  $$("[data-sout]", host).forEach((b) => (b.onclick = async () => { await api(`/api/account/sessions/${b.dataset.sout}`, undefined, "DELETE"); drawAccountCard(); }));
  const inv = $("#acInvite"); if (inv) inv.onsubmit = async (e) => { e.preventDefault(); try { const res = await api("/api/account/invite", { email: $("#aiEmail").value, name: $("#aiName").value }); toast(res.waiting ? "Sent to the admin to approve" : res.sent ? "Invite sent" : "Invite made"); drawAccountCard(); } catch (err) { toast(err.message, 5000); } };
}

async function drawAdminSettings() {
  const [pr, al] = await Promise.all([api("/api/profiles"), api("/api/admin/allowlist")]);
  const box = $("#adminSettings");
  if (!box) return;
  const mine = al.your_ip;
  const applied = al.applied;
  // Profiles, networks and devices fold away (closed to start with), a redraw keeps the ones that were open
  const wasOpen = new Set($$("details.set-fold[open]", box).map((d) => d.id));
  const fold = (id, title, badge, body, tab = "access") => `<details class="card set-card set-fold" data-tab="${tab}" id="${id}" ${wasOpen.has(id) || foldOpen(id) ? "open" : ""}><summary><h2 class="set-title">${title}</h2>
      <span class="badge fold-badge" ${badge ? "" : "hidden"}>${badge || ""}</span><span class="fold-chev" aria-hidden="true">${ic("chevron")}</span></summary><div class="fold-body">${body}</div></details>`;
  box.innerHTML = `
      <section class="card set-card" id="profCard" data-tab="access"><div class="set-card-head"><h2 class="set-title">Profiles</h2><span class="badge" ${pr.pending && pr.pending.length ? "" : "hidden"}>${pr.pending ? pr.pending.length : 0} asked</span></div>
        ${pr.pending && pr.pending.length ? `<h3 class="sr-sub">Asked For</h3><div class="list">${pr.pending.map((p) => `<div class="li">${pav(p, "xs")}<span class="grow">${esc(p.name)}</span>
          <button class="btn primary small" data-papprove="${p.id}">Approve</button><button class="btn secondary small" data-pdeny="${p.id}">Deny</button></div>`).join("")}</div>` : ""}
        ${listFold("profList", `Profiles (${pr.profiles.length})`, `<div class="list">${pr.profiles.map((p) => `<div class="li">${pav(p, "xs")}<span class="grow">${esc(p.name)}${p.folder ? ` <span class="secondary">${esc(p.folder)}</span>` : ""}${p.locked ? ` <span class="badge">${ic("lock")} Locked</span>` : ""}</span>
          ${p.locked && !p.members ? `<button class="btn secondary small" data-unlock="${p.id}" title="Takes the code off, you never see what it was">Remove Lock</button>` : ""}
          <button class="btn secondary small" data-editp="${p.id}">${ic("pencil")} Edit</button></div>`).join("")}</div>`)}
        <div class="actions end"><button class="btn secondary small" id="addP">${ic("plus")} Add Profile</button></div></section>
      <section class="card set-card" id="peopleCard" data-tab="access"><div class="set-card-head"><h2 class="set-title">People</h2><span class="badge" id="peopleBadge" hidden></span></div><div id="peopleBody"><div class="skel" style="height:80px"></div></div></section>
      <section class="card set-card" id="netCard" data-tab="access"><h2 class="set-title">Allowed Networks</h2>
        <p class="secondary set-hint">Only these internet addresses can open Kino. Add the home IP of each family member. Changes apply within a few seconds.</p>
        ${listFold("netList", `Networks (${al.entries.length})`, `<div class="list">${al.entries.map((e) => `<div class="li"><span class="grow"><b>${esc(e.label)}</b> <span class="secondary mono">${esc(e.cidr)}</span></span>
          <span class="r">${e.added ? ago(e.added) : ""}</span><button class="round-btn sm" data-rmip="${esc(e.cidr)}" aria-label="Remove ${esc(e.label)}" title="Remove">${ic("trash")}</button></div>`).join("")}</div>`)}
        <form class="ip-form" id="ipForm">
          <input id="ipLabel" placeholder="Name, like Mum's house" maxlength="40" required>
          <input id="ipCidr" placeholder="IP address, like 84.150.12.34" required spellcheck="false" autocapitalize="none">
          <button class="btn primary small" type="submit">${ic("plus")} Add</button>
        </form>
        <div class="note">Your current address is <b class="mono">${esc(mine)}</b>. <button class="linkish" id="fillMine">Use This Address</button>
          ${applied ? `<span class="${applied.ok ? "" : "err-note"}"> · nginx ${applied.ok ? `updated ${ago(applied.applied_at)}` : `not updated: ${esc(applied.error || "unknown error")}`}</span>` : ""}</div>
        <div class="form-err" id="ipErr" role="alert"></div></section>
      <section class="card set-card" id="devicesCard" data-tab="access"><div class="set-card-head"><h2 class="set-title">Allowed Devices</h2><span class="badge" id="devBadge" hidden></span></div><div id="devicesBody"><div class="skel" style="height:80px"></div></div></section>
      <section class="card set-card" id="sessCard" data-tab="access"><h2 class="set-title">Admin Sign-ins</h2><div id="sessBody"><div class="skel" style="height:80px"></div></div></section>
      ${fold("liveCard", "Live TV", "", `<div id="liveBody"><div class="skel" style="height:80px"></div></div>`, "addons")}
      ${fold("liveFilterCard", "Hide Channels", "", `<div id="liveFilterBody"><div class="skel" style="height:80px"></div></div>`, "addons")}
      ${fold("embedCard", "Live TV Embed Sources", "", `<div id="embedBody"></div>`, "addons")}
      ${fold("addonsCard", "Addons", "", `<div id="addonsBody"><div class="skel" style="height:80px"></div></div>`, "addons")}`;
  drawDevices();
  drawPeople();
  drawSessions();
  drawAddons();
  drawLiveAdmin();
  drawLiveFilter();
  $$("[data-editp]", box).forEach((b) => (b.onclick = () => editProfile(pr.profiles.find((x) => x.id === Number(b.dataset.editp)), () => drawAdminSettings(), pr.folders)));
  $$("[data-papprove]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/profiles/${b.dataset.papprove}/approve`, {}); toast("Profile approved"); drawAdminSettings(); }));
  $$("[data-pdeny]", box).forEach((b) => (b.onclick = async () => { await api(`/api/admin/profiles/${b.dataset.pdeny}`, undefined, "DELETE"); toast("Request removed"); drawAdminSettings(); }));
  $$("[data-unlock]", box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet("Remove this lock?", "Anyone can open the profile again until they set a new code. You never get to see the old code.", "Remove Lock"))) return;
    await api(`/api/admin/profiles/${b.dataset.unlock}/pin-reset`, {}); toast("Lock removed"); drawAdminSettings();
  }));
  $("#addP").onclick = () => editProfile(null, () => drawAdminSettings(), pr.folders);
  $("#fillMine").onclick = () => { $("#ipCidr").value = mine; $("#ipLabel").focus(); };
  $("#ipForm").onsubmit = async (e) => {
    e.preventDefault();
    try { await api("/api/admin/allowlist", { cidr: $("#ipCidr").value, label: $("#ipLabel").value }); toast("Network added"); drawAdminSettings(); }
    catch (er) { $("#ipErr").textContent = er.message; }
  };
  $$("[data-rmip]", box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet("Remove this network?", `${b.dataset.rmip} won't be able to open Kino anymore.`, "Remove"))) return;
    try { await api("/api/admin/allowlist?cidr=" + encodeURIComponent(b.dataset.rmip), undefined, "DELETE"); toast("Network removed"); drawAdminSettings(); }
    catch (er) { $("#ipErr").textContent = er.message; }
  }));
}

// Where an admin is signed in right now. Admin belongs to one profile on one device and ends after a while of not being used, this shows every sign in
// and lets you end any of them, or all of them
async function drawSessions() {
  const box = $("#sessBody");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/sessions"); } catch (e) { box.innerHTML = `<p class="secondary set-hint">${esc(e.message)}</p>`; return; }
  const list = r.sessions || [];
  box.innerHTML = `<p class="secondary set-hint">Admin only works on the device and profile you signed in on, and ends ${r.idle_hours} hours after you last used it. These are the sign ins that are open right now.</p>
      ${listFold("sessList", `Signed in now (${list.length})`, `<div class="list">${list.map((x) => `<div class="li"><span class="grow"><b>${esc(x.device)}</b>${x.this ? ` <span class="badge">This device</span>` : ""}<br><span class="secondary">${x.profile ? esc(x.profile) + " · " : ""}signed in ${ago(x.created)}${x.ip ? ` · <span class="mono">${esc(x.ip)}</span>` : ""}</span></span>
        ${x.this ? "" : `<button class="btn secondary small" data-revoke="${esc(x.id)}">Sign Out</button>`}</div>`).join("") || `<p class="secondary set-hint">None.</p>`}</div>`)}
      <div class="actions end"><button class="btn danger small" id="revokeAll">Sign Out Everywhere</button></div>`;
  $$("[data-revoke]", box).forEach((b) => (b.onclick = async () => { await api("/api/admin/sessions/revoke", { id: b.dataset.revoke }); toast("Signed out"); drawSessions(); }));
  $("#revokeAll").onclick = async () => {
    if (!(await confirmSheet("Sign out of admin everywhere?", "Every device, including this one, has to sign in again to use admin.", "Sign Out Everywhere"))) return;
    await api("/api/admin/sessions/revoke", { all: true }); ME.admin = null; toast("Signed out of admin everywhere"); hooks.route();
  };
}

// Live TV: hide the kinds of channel nobody here watches. Nothing is hidden until it is switched on. Favourites stay, whatever they are
async function drawLiveFilter() {
  const box = $("#liveFilterBody");
  if (!box) return;
  let r;
  try { r = await api("/api/admin/live/filter"); } catch (e) { box.innerHTML = `<div class="err-note">${esc(e.message)}</div>`; return; }
  if (!$("#liveFilterBody")) return;
  box.innerHTML = `<p class="secondary set-hint">Switch on the kinds of channel nobody here watches and they leave Live TV and the Guide for everyone. Channels that are favourites stay. Channels that get watched move to the top by themselves.</p>
      ${r.categories.map((c) => `<label class="set-row"><span><b>${esc(c.label)}</b><span class="secondary">${c.count} channel${c.count === 1 ? "" : "s"} in your playlists</span></span><input type="checkbox" class="switch" data-fcat="${c.key}" ${c.on ? "checked" : ""}></label>`).join("")}
      <h3 class="sr-sub">Words in a Channel's Name</h3>
      <div class="int-list">${r.words.length ? r.words.map((w) => `<button class="int-chip" data-fword="${esc(w)}" aria-label="Show channels with ${esc(w)} again" title="Remove"><span>${esc(w)}</span>${ic("close")}</button>`).join("") : `<span class="secondary">No words yet. A channel with the word in its name is hidden.</span>`}</div>
      <form class="ip-form" id="fwForm"><input id="fwWord" placeholder="A word, like shopping" maxlength="40" autocomplete="off"><button class="btn primary small" type="submit">${ic("plus")} Hide</button></form>`;
  const save = async (cats, words, msg) => {
    try { await api("/api/admin/live/filter", { cats, words }, "PUT"); toast(msg); drawLiveFilter(); } catch (e) { toast(e.message, 5000); }
  };
  const cur = () => ({ cats: $$("[data-fcat]", box).filter((c) => c.checked).map((c) => c.dataset.fcat), words: r.words });
  $$("[data-fcat]", box).forEach((c) => (c.onchange = () => save(cur().cats, r.words, c.checked ? "Hidden from Live TV" : "Shown in Live TV again")));
  $$("[data-fword]", box).forEach((b) => (b.onclick = () => save(cur().cats, r.words.filter((x) => x !== b.dataset.fword), "Shown again")));
  $("#fwForm", box).onsubmit = (e) => {
    e.preventDefault();
    const w = $("#fwWord", box).value.trim().toLowerCase();
    if (w.length < 2) return;
    save(cur().cats, [...r.words, w], "Hidden from Live TV");
  };
}