package page.reece.kino;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.RenderEffect;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.ForegroundColorSpan;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Kino's player screen, one layer of it: the Subtitles, Audio, Speed, Sources and Player menus and what they do.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerMenus extends PlayerDialogs {
    // ---- done by the layers above
    abstract void done();
    abstract void done(String error);
    abstract void startHls(double at);
    abstract void startHls(double at, boolean vt);
    abstract boolean canConvert();
    abstract void hev(String stage, String why);
    abstract JSONObject currentSpec();
    abstract void releaseForResolve();
    abstract void startPlay2(final String path, final JSONObject body, final boolean recreateWhenReady);
    abstract void startEngine(String which, double at);



    // ---------------------------------------------------------------- menus

    void openMenu(String which) {
        openMenuName = which;
        focusBeforeMenu = getCurrentFocus();
        menuWrap.removeAllViews();
        menu = new LinearLayout(this);
        menu.setOrientation(LinearLayout.VERTICAL);
        menu.setPadding(dp(6), dp(8), dp(6), dp(6));
        TextView head = text(12, 0x99FFFFFF, true);
        head.setLetterSpacing(0.06f);
        head.setPadding(dp(12), dp(4), dp(12), dp(8));
        menu.addView(head);
        View firstOn = null;
        switch (which) {
            case "subs": {
                head.setText("SUBTITLES");
                firstOn = buildSubtitleMenu();
                break;
            }
            case "audio": {
                head.setText("AUDIO");
                // Sound Output first: Stereo, 5.1 or 7.1, as far as the track in use goes. Picking one makes the converted stream with it
                int maxCh = trackChannels();
                if (!live && (hls || canConvert()) && maxCh >= 3) {
                    TextView sh = text(12, 0x99FFFFFF, true);
                    sh.setLetterSpacing(0.06f);
                    sh.setText("SOUND OUTPUT");
                    sh.setPadding(dp(12), dp(4), dp(12), dp(4));
                    menu.addView(sh);
                    int cur = Math.min(chOverride > 0 ? chOverride : Caps.wantChannels(this), maxCh >= 8 ? 8 : 6);
                    int[] outs = maxCh >= 8 ? new int[]{2, 6, 8} : new int[]{2, 6};
                    for (int o : outs) {
                        final int pick = o;
                        View v = item(o == 2 ? "Stereo" : o == 6 ? "5.1 Surround" : "7.1 Surround", o == (cur >= 8 ? 8 : cur >= 6 ? 6 : 2), () -> { chOverride = pick; relaunchLoading("Switching the sound"); startHls(pos()); });
                        if (firstOn == null) firstOn = v;
                    }
                    TextView sh2 = text(12, 0x99FFFFFF, true);
                    sh2.setLetterSpacing(0.06f);
                    sh2.setText("TRACKS");
                    sh2.setPadding(dp(12), dp(10), dp(12), dp(4));
                    menu.addView(sh2);
                }
                for (Engine.Track t : eng.audio()) {
                    View v = item(t.label + (t.supported ? "" : " (not on this TV)"), t.selected, t.supported ? () -> eng.pickAudio(t.id) : null);
                    if (t.selected || firstOn == null) firstOn = v;
                }
                if (hls) item("Pick audio on the Kino web player when the TV converts", false, null);
                // Audio sync: resync on the spot, and for files that go through the server, shift the sound by hand
                item("Resync Now", false, () -> {
                    if (hls) { relaunchLoading("Resyncing"); startHls(pos()); } else seekTo(Math.max(0, pos() - 0.05));
                    toast("Audio resynced");
                });
                boolean canShift = !live && (!info.optBoolean("isStream") || info.optBoolean("torbox"));
                if (canShift) {
                    // The same seven choices as the web player's Audio Sync: a second, half a second and a quarter of a second, earlier or later
                    for (double d : new double[]{-1, -0.5, -0.25, 0, 0.25, 0.5, 1}) {
                        double a = Math.abs(d);
                        String secs = a == Math.rint(a) ? String.valueOf((int) a) : String.valueOf(a);
                        String l = d == 0 ? "Sound In Sync" : "Sound " + secs + "s " + (d < 0 ? "Earlier" : "Later");
                        item(l, audioDelay == d, () -> { audioDelay = d; relaunchLoading("Shifting the sound"); startHls(pos()); });
                    }
                }
                break;
            }
            case "speed": {
                head.setText("SPEED");
                for (float s : new float[]{0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f}) {
                    View v = item(s == 1f ? "Normal" : (s == (int) s ? String.valueOf((int) s) : String.valueOf(s)) + "×", s == speed, () -> { speed = s; eng.speed(s); bSpeed.setBadge(s == 1f ? null : (s == (int) s ? String.valueOf((int) s) : String.valueOf(s)) + "\u00d7"); });
                    if (s == speed) firstOn = v;
                }
                break;
            }
            case "sources": {
                head.setText("SOURCES");
                JSONArray srcs = info.optJSONArray("sources");
                boolean altHead = false;
                for (int i = 0; srcs != null && i < srcs.length(); i++) {
                    JSONObject x = srcs.optJSONObject(i);
                    if (x == null) continue;
                    if (x.optBoolean("alt") && !altHead) {
                        altHead = true;
                        TextView ah = text(12, 0x99FFFFFF, true);
                        ah.setText("GERMAN AND FRENCH, ONLY WHEN YOU PICK ONE");
                        ah.setPadding(dp(12), dp(10), dp(12), dp(4));
                        menu.addView(ah);
                    }
                    final String id = x.optString("id");
                    String lang = x.optString("lang");
                    String extra = join(" · ", "en".equals(lang) || lang.isEmpty() ? "" : ("de".equals(lang) ? "German" : "fr".equals(lang) ? "French" : lang), x.optString("quality"), sizeText(x.optLong("bytes")), "dead".equals(x.optString("health")) ? "Not answering right now" : "",
                            x.optString("sound").isEmpty() ? "" : "Sound " + x.optString("sound"), x.optString("addon"));
                    boolean on = id.equals(fid);
                    View v = item2(Play2Info.nice(x.optString("label")), extra, on, on ? null : () -> pickSource(id));
                    if (!on && firstOn == null) firstOn = v;   // the playing source is not selectable, the focus starts on the first one that is
                }
                if (srcs == null || srcs.length() == 0) item("No other sources for this video", false, null);
                break;
            }
            case "intro": {
                head.setText("MARK INTRO");
                item("Intro Starts Here", false, () -> markIntro("start"));
                item("Intro Ends Here", false, () -> markIntro("end"));
                JSONObject it = info.optJSONObject("intro");
                if (it != null && "marked".equals(it.optString("source"))) item("Clear Marked Intro", false, () -> markIntro("clear"));
                break;
            }
            case "player": {
                head.setText("PLAYER");
                String cur = eng.name();
                firstOn = item("Kino Player", cur.equals("exo"), () -> switchEngine("exo"));
                View a = item("Android Player", cur.equals("android"), () -> switchEngine("android"));
                if (cur.equals("android")) firstOn = a;
                // The page's own player, from the same place and the same source
                if (!live && !tv) item("Web Player", false, () -> done("Switched to the web player"));
                String vlc = vlcPackage();
                item(vlc != null ? "Open in VLC" : "Open in Another App", false, () -> openExternal(vlc));
                if (vlc != null) item("Open in Another App", false, () -> openExternal(null));
                if (!live) item("Playback Info", false, this::showPlayInfo);
                TextView hint = text(12, 0x80FFFFFF, false);
                hint.setText("Try another player if the picture or sound is wrong. Kino remembers your pick on this device.");
                hint.setPadding(dp(12), dp(8), dp(12), dp(4));
                hint.setLineSpacing(0, 1.2f);
                menu.addView(hint);
                break;
            }
        }
        ScrollView sc = new ScrollView(this);
        sc.setVerticalScrollBarEnabled(false);
        sc.setBackground(rounded(0xF52C2C2E, dp(16)));
        sc.setElevation(dp(12));
        sc.addView(menu);
        // One width for every menu (the spec's 320, never wider than the screen minus 32)
        int mw = Math.min(dp(320), getResources().getDisplayMetrics().widthPixels - dp(32));
        FrameLayout.LayoutParams ml = new FrameLayout.LayoutParams(mw, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        ml.setMargins(0, safeY() + dp(20), safeX(), safeY() + dp(78));
        menuWrap.addView(sc, ml);
        menuWrap.setVisibility(View.VISIBLE);
        sc.setAlpha(0f);
        sc.setTranslationY(dp(10));
        sc.animate().alpha(1f).translationY(0).setDuration(200).start();
        h.removeCallbacks(hideLater);
        View f = firstOn;
        if (refocusTag != null) {
            View again = menu.findViewWithTag(refocusTag);
            if (again != null) f = again;
            refocusTag = null;
        }
        if (f != null) f.post(f::requestFocus);
    }


    /** The channels of the audio track in use (what Sound Output can offer), 0 when the tracks are not known */
    /** What the menu shows again after a change to the subtitles (the one picked, the delay, a look), if it is open */
    void subtitlesChanged() {
        if (menuWrap != null && menuWrap.getVisibility() == View.VISIBLE && "subs".equals(openMenuName)) {
            openMenu("subs");   // the click that changed it said which row to be on (refocusTag)
        }
    }

    /** The Subtitles menu, the same as the web player's: Off, the video's subtitles (one line for the name, the source as a quiet line under it), then the
     *  delay (earlier, later, reset) and the four looks, each press on a look goes to its next value. Returns the row to start on */
    View buildSubtitleMenu() {
        View firstOn;
        String sel = subs == null ? null : subs.selected();
        firstOn = item("Off", sel == null, () -> { if (subs != null) subs.select(null, true); });
        JSONArray list = subs == null ? new JSONArray() : subs.list();
        for (int i = 0; i < list.length(); i++) {
            JSONObject s = list.optJSONObject(i);
            if (s == null) continue;
            final String id = s.optString("id");
            String extra = join(" \u00b7 ", s.optString("source"), "embedded".equals(s.optString("kind")) && !s.optBoolean("ready") ? "prepares first" : "");
            View v = item2(s.optString("label"), extra, id.equals(sel), () -> { if (subs != null) subs.select(id, false); });
            if (id.equals(sel)) firstOn = v;
        }
        int at = 0;
        for (int i = 0; i < list.length(); i++) if (sel != null && sel.equals(list.optJSONObject(i).optString("id"))) at = i + 1;
        slog("subs menu " + list.length() + " selected " + at);
        if (list.length() == 0) item("No subtitles for this video", false, null);
        if (subs != null && sel != null) {
            addSubtitleDelayRow();
            for (int k = 0; k < SubLook.KEYS.length; k++) {
                final String key = SubLook.KEYS[k];
                View row = item(SubLook.LABELS[k] + ": " + SubLook.name(key, subs.lookValue(key)), false, null, true);
                row.setTag(key);
                row.setOnClickListener(v -> { refocusTag = key; subs.cycleLook(key); });
            }
        }
        return firstOn;
    }

    /** Delay: the words and three small buttons, earlier by half a second, later by half a second and back to none (shown when there is a delay) */
    void addSubtitleDelayRow() {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(6), dp(10), dp(6));
        TextView t = text(16, Color.WHITE, false);
        t.setText("Delay  " + Vtt.delayLabel(subs.delay()));
        t.setSingleLine(true);
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        String[] names = subs.delay() != 0 ? new String[]{"\u2212", "+", "Reset"} : new String[]{"\u2212", "+"};
        double[] steps = subs.delay() != 0 ? new double[]{-0.5, 0.5, 0} : new double[]{-0.5, 0.5};
        for (int i = 0; i < names.length; i++) {
            final double d = steps[i];
            final String tag = "delay" + i;
            TextView b = pill(names[i], false);
            b.setTag(tag);
            b.setContentDescription(d < 0 ? "Show subtitles 0.5 seconds earlier" : d > 0 ? "Show subtitles 0.5 seconds later" : "Reset the subtitle delay");
            b.setOnClickListener(v -> { refocusTag = tag; subs.changeDelay(d); });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            lp.leftMargin = dp(6);
            row.addView(b, lp);
        }
        menu.addView(row);
    }

    /** "1.4 GB", "700 MB", "" when it isn't known */
    static String sizeText(long bytes) {
        if (bytes <= 0) return "";
        double gb = bytes / 1073741824.0;
        return gb >= 1 ? String.format(Locale.ROOT, "%.1f GB", gb) : Math.round(bytes / 1048576.0) + " MB";
    }

    int trackChannels() {
        JSONArray tr = info.optJSONArray("tracks");
        if (tr == null || tr.length() == 0) return 0;
        int want = info.optInt("audioN", 0), best = 0;
        for (int i = 0; i < tr.length(); i++) {
            JSONObject t = tr.optJSONObject(i);
            if (t != null && t.optInt("n") == want) return t.optInt("channels");
            if (t != null) best = Math.max(best, t.optInt("channels"));
        }
        return best;
    }


    /** Another source picked from the Sources menu: the server gets it ready and it starts from the same place */
    void pickSource(String id) {
        if (leaving || resolving || play2Id == null) return;
        double at = pos();
        if (!loading) postProgress(at, dur());
        retrySpec = currentSpec();
        final String old = play2Id;
        releaseForResolve();
        showLoader();
        hev("source_picked", id);
        try {
            retrySpec = new JSONObject().put("file", id);
            startPlay2("/api/play2", new JSONObject().put("file", id).put("from", at), true);
            new Thread(() -> { try { del("/api/play2/" + Uri.encode(old)); } catch (Exception ignored) { } }).start();
        } catch (Exception e) { showStartFailed(message(e), true, at); }
    }


    /** Copy link for VLC: a signed link (it works without Kino's login, from this network, for 6 hours) put on the clipboard */
    void copyLink() {
        toast("Making a link…");
        new Thread(() -> {
            try {
                JSONObject r = new JSONObject(post("/api/extlink/" + Uri.encode(fid), "{}"));
                final String u = base + rel(r.getString("url"));
                runOnUiThread(() -> {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("Kino link", u));
                    toast("Link copied, paste it into VLC. It works for 6 hours from this network");
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast(message(e)));
            }
        }).start();
    }


    /** The admin marks where a season's intro starts and ends (the same as the web player's Mark Intro), it works for the whole season */
    void markIntro(String which) {
        final String tid = info.isNull("titleId") ? "" : info.optString("titleId"), season = String.valueOf(info.optInt("season"));
        new Thread(() -> {
            try {
                if ("clear".equals(which)) {
                    delete("/api/admin/intro/" + Uri.encode(tid) + "/" + season);
                    runOnUiThread(() -> { try { info.put("intro", JSONObject.NULL); } catch (Exception ignored) { } toast("Marked intro cleared"); });
                    return;
                }
                final double at = pos();
                introDraft.put(which, at);
                if ("start".equals(which)) { runOnUiThread(() -> toast("Intro start set at " + clock(at) + ". Now go to where it ends.")); return; }
                if (!introDraft.has("start")) { runOnUiThread(() -> toast("Set where the intro starts first")); return; }
                post("/api/admin/intro", new JSONObject().put("title_id", tid).put("season", info.optInt("season")).put("start", introDraft.optDouble("start")).put("end", at).toString());
                final JSONObject d = introDraft;
                runOnUiThread(() -> { try { info.put("intro", new JSONObject().put("start", d.optDouble("start")).put("end", at).put("source", "marked")); } catch (Exception ignored) { } toast("Intro saved for season " + info.optInt("season")); });
                introDraft = new JSONObject();
            } catch (Exception e) {
                runOnUiThread(() -> toast(message(e)));
            }
        }).start();
    }


    void closeMenu() {
        if (menuWrap.getVisibility() != View.VISIBLE) return;
        openMenuName = null;
        menuWrap.setVisibility(View.GONE);
        menuWrap.removeAllViews();
        if (focusBeforeMenu != null) focusBeforeMenu.requestFocus();
        bump();
    }


    void switchEngine(String which) { switchEngine(which, true); }


    // keep: remember the choice for the next film. The error screen's "Try ... Player" is only for this one
    void switchEngine(String which, boolean keep) {
        if (which.equals(eng.name())) return;
        if (live && !which.equals("exo")) { toast("Live TV only plays in the Kino player"); return; }
        double at = pos();
        if (keep && !tv) prefs.edit().putString("engine", which).apply();
        stopSession();
        triedHls = false;
        // A picked player gets its own chance: when it shows no picture either, the converted stream again (in the Kino player)
        vtTried = false;
        hlsRetries = 0;
        relaunchLoading(which.equals("exo") ? "Switching to the Kino player" : "Switching to the Android player");
        startEngine(which, at);
    }


    String vlcPackage() {
        for (String p : new String[]{"org.videolan.vlc", "org.videolan.vlc.betav7neon"}) {
            try { getPackageManager().getPackageInfo(p, 0); return p; } catch (PackageManager.NameNotFoundException ignored) { }
        }
        return null;
    }


    // VLC and other apps get a signed link (they cant send Kino's cookies), and the position to start from
    void openExternal(String pkg) {
        double at = pos();
        eng.pause();
        save();
        toast("Opening " + (pkg != null ? "VLC" : "the other app") + "…");
        new Thread(() -> {
            try {
                JSONObject r = new JSONObject(post("/api/extlink/" + Uri.encode(fid), "{}"));
                Uri u = Uri.parse(base + rel(r.getString("url")));
                runOnUiThread(() -> {
                    Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, "video/*");
                    i.putExtra("title", info.optString("title") + (info.optString("sub").isEmpty() ? "" : "  " + info.optString("sub")));
                    i.putExtra("position", (long) (at * 1000));       // vlc and mx player both read this
                    i.putExtra("from_start", false);
                    i.putExtra("return_result", true);
                    if (pkg != null) i.setPackage(pkg);
                    try {
                        startActivityForResult(pkg != null ? i : Intent.createChooser(i, "Play with"), EXTERNAL);
                    } catch (ActivityNotFoundException e) {
                        toast("No other video player is installed. VLC is free in the app store");
                    }
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast(message(e)));
            }
        }).start();
    }


    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != EXTERNAL) return;
        // VLC and MX Player say where they stopped, Kino saves that and carries on from there
        long p = data != null ? data.getLongExtra("extra_position", data.getIntExtra("position", -1)) : -1;
        long d = data != null ? data.getLongExtra("extra_duration", data.getIntExtra("duration", -1)) : -1;
        if (p > 0) {
            double at = p / 1000.0, du = d > 0 ? d / 1000.0 : dur();
            postProgress(at, du);
            if (du > 0 && at / du > 0.93) { ended = true; done(); return; }
            seekTo(at);
        }
        toast("Back in Kino");
    }
}
