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
 * Kino's player screen, one layer of it: starting the video in an engine: direct play, the converted stream, switching engines.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerEngine extends PlayerMenus {
    // ---- done by the layers above
    abstract void startFailed(String why);
    abstract boolean sourceCanMoveOn();
    abstract void sourceFailed(String msg);
    abstract void sourceFailed(String msg, double at);
    abstract void armStartStall(long ms);



    /** What is left of starting once the info is known: the loading screen's last step, then the engine */
    void beginMedia() {
        resolving = false;
        initSubtitles();
        if (!live) {
            // The same lines the loading screen had, then Starting
            if (statLines.isEmpty() || !STARTING.equals(statLines.get(statLines.size() - 1).text)) step(STARTING, null);
            slog("open");
        }

        // Live channels always play in the Kino player (ExoPlayer). The Android one cant do the live stream format and gives
        // "the device's player said no (1/-1004)", and once it had been switched to for a film the choice stuck for everything
        // A TV always uses the Kino player too: the Android one has no converted-stream fallback and sat buffering for ages when the choice
        // had got stuck on it (the "Try Android Player" button used to save it for every film after)
        String pick = live || tv ? "exo" : prefs.getString("engine", "exo");
        startEngine(pick.equals("android") ? "android" : "exo", info.optDouble("start", 0));
        h.removeCallbacks(tick);
        h.post(tick);
        h.postDelayed(saver, 10000);
    }


    // ---------------------------------------------------------------- engines

    Engine makeEngine(String which) {
        if (which.equals("android")) {
            // MediaPlayer sends its own User-Agent (stagefright) unless told otherwise. Kino's profile cookie is tied to the app's User-Agent,
            // so every request was turned down ("Pick a profile first") and MediaPlayer sat there buffering, then Reconnecting, for good
            Map<String, String> mh = new HashMap<>(headers);
            if (ua != null && !ua.isEmpty()) mh.put("User-Agent", ua);
            return new MediaEngine(this, mh, this);
        }
        return new ExoEngine(this, headers, ua, info.optString("audioLang"), info.optString("subLang"), info.optString("subSize", "m"), lowRam, this);
    }


    /** The server can convert this source: Library files, TorBox copies, and (5.4 pages and servers) an addon's own source */
    boolean canConvert() {
        return !info.optBoolean("isStream") || info.optBoolean("torbox") || info.optBoolean("canConvert");
    }


    /** No picture is coming: converted stream with the video re-encoded (once), else the next source, else the reason */
    void noPictureNow(String why) {
        if (leaving || live) return;
        h.removeCallbacks(noPicture);
        plog("no_picture", why);
        if (!vtTried && canConvert()) {
            double at = pos();
            if (started) relaunchLoading(SWITCHING); else { loading = true; loadLayer.setVisibility(View.VISIBLE); loadLayer.setAlpha(1f); startStep(SWITCHING, null); }
            hlsInExo(at, true);
        } else if (sourceCanMoveOn()) sourceFailed("no picture this TV can show");
        else if (!started) startFailed("this TV can't show the picture of this file: " + why);
        else showError("This TV can't show the picture of this file (" + why + ")");
    }


    /** The converted stream from at. Only the Kino player (exoplayer) plays it, so the Android player hands over to it first */
    void hlsInExo(double at, boolean vt) {
        if (!(eng instanceof ExoEngine)) {
            gotFrame = false;
            h.removeCallbacks(noPicture);
            eng.release(); video.removeAllViews();
            eng = makeEngine("exo");
            video.addView(eng.view(), match());
            audioPicked = false;
        }
        startHls(at, vt);
    }


    void startEngine(String which, double at) {
        gotFrame = false;
        h.removeCallbacks(noPicture);
        if (eng != null) { eng.release(); video.removeAllViews(); }
        eng = makeEngine(which);
        if (live) eng.live(true);
        video.addView(eng.view(), match());
        audioPicked = false;
        errorShown = false;
        boolean dovi = info.optBoolean("dovi");
        // The converted stream only works with exoplayer, the backup player always plays the file as it is. A video this device has no decoder for
        // (the page's probe of it against Caps) goes straight to the converted picture instead of a black screen first
        JSONObject v = info.optJSONObject("video");
        boolean cant = !live && v != null && !Caps.playable(v, this) && canConvert();
        if (which.equals("exo") && cant) { decisionWhy = "no decoder for " + v.optString("codec") + " here"; startHls(at, true); }
        else if (which.equals("exo") && (info.optBoolean("forceHls") || (dovi && !hasDecoder("video/dolby-vision")))) startHls(at);
        else startDirect(at);
    }


    /** The subtitles of this video: the server's list (Play2Info made it), the profile's looks and language, this file's delay */
    void initSubtitles() {
        if (live) return;
        JSONObject profile = info.optJSONObject("prefs") != null ? info.optJSONObject("prefs") : new JSONObject();
        subs = new SubtitleController(new SubtitleController.Host() {
            @Override public String fid() { return fid; }
            @Override public double posSeconds() { return pos(); }
            @Override public void toast(String t) { PlayerEngine.this.toast(t); }
            @Override public void log(String l) { slog(l); }
            @Override public Resp fetch(String path) throws Exception { return PlayerEngine.this.fetch(path); }
            @Override public void saveProfilePrefs(JSONObject p) {
                new Thread(() -> { try { put("/api/profile", new JSONObject().put("prefs", p).toString()); } catch (Exception ignored) { } }).start();
            }
            @Override public void runOnUi(Runnable r) { runOnUiThread(r); }
            @Override public void changed() { runOnUiThread(PlayerEngine.this::subtitlesChanged); }
            @Override public float density() { return getResources().getDisplayMetrics().density; }
            @Override public int screenWidthPx() { return getResources().getDisplayMetrics().widthPixels; }
            @Override public int screenHeightPx() { return getResources().getDisplayMetrics().heightPixels; }
        }, subText, prefs);
        subs.start(info.optJSONArray("subtitles"), profile, info.optString("subLang"));
    }

    void startDirect(double at) {
        hls = false;
        offset = 0;
        List<Engine.Sub> subs = new ArrayList<>();   // none: the subtitles are drawn by the player itself (SubtitleController)
        JSONObject v = info.optJSONObject("video");
        String codec = v == null || v.isNull("codec") ? "" : v.optString("codec");
        String what = v == null ? "" : (codec.toUpperCase(Locale.ROOT) + (v.optInt("height") >= 2000 ? " 4K" : v.optInt("height") >= 1000 ? " 1080p" : ""));
        if (live) {
            step("Tuning in", info.optString("title"));
            eng.open(base + rel(info.optString("url")), true, -1, subs);
            return;
        }
        startStep(eng.name().equals("exo") ? "Direct play" : "Direct play with the Android player", what.trim());
        armStartStall(QUIET_MS);
        decision = "direct";
        engineOpenAt = System.currentTimeMillis();
        eng.open(base + rel(info.optString("url")), false, (long) (at * 1000), subs);
        if (speed != 1f) eng.speed(speed);
    }

    void startHls(double at) { startHls(at, vtTried); }


    // vt: the picture is converted whatever the server would pick (the copied one showed nothing). caps: what this device decodes (5.4), an older
    // server ignores both and goes by hevc like before
    void startHls(double at, boolean vt) {
        hls = true;
        triedHls = true;
        if (vt) vtTried = true;
        stopSession();
        // Only the newest ask counts: a second one while the first is on its way (a no picture switch and an error from the file it replaces)
        // used to have the server stop the first, and that first one then closed the player with "a newer start took over"
        final int seq = ++hlsSeq;
        hlsPending = true;
        if (eng != null) eng.pause();
        if (!vt || !SWITCHING.equals(lastStepText())) startStep("Kino is converting it for this TV", at > 1 ? "from " + clock(at) : null);
        armStartStall(QUIET_MS);
        new Thread(() -> {
            try {
                JSONObject body = new JSONObject().put("t", at).put("audio", info.optInt("audioN", 0)).put("hevc", hasDecoder("video/hevc")).put("ad", audioDelay)
                        .put("caps", new JSONObject(Caps.json(this))).put("ch", chOverride > 0 ? chOverride : Caps.wantChannels(this));
                if (vt) body.put("vt", true);
                JSONObject r = new JSONObject(post("/api/play/" + Uri.encode(fid), body.toString()));
                runOnUiThread(() -> {
                    if (isFinishing() || seq != hlsSeq) { stopSession(r.optString("sid")); return; }
                    hlsPending = false;
                    sid = r.optString("sid");
                    offset = r.optDouble("offset", at);
                    decision = r.optString("decision", vt ? "transcode" : "copy");
                    if (!r.optString("why").isEmpty()) decisionWhy = r.optString("why");
                    if (!r.optString("video").isEmpty()) serverVideo = r.optString("video");
                    if (vt) startStep(SWITCHING, "converting the video for this screen");
                    else startStep("Buffering", "transcode".equals(decision) ? "converting the video for this screen" : null);
                    engineOpenAt = System.currentTimeMillis();
                    eng.open(base + rel(r.optString("url")), true, 0, new ArrayList<>());
                    if (speed != 1f) eng.speed(speed);
                });
            } catch (Exception e) {
                runOnUiThread(() -> { if (!isFinishing() && seq == hlsSeq) { hlsPending = false; startFailed(message(e)); } });
            }
        }).start();
    }


    /** What happened with this start, for the Player menu's Playback Info and the server's Playback Problems card */
    JSONObject playInfo() {
        JSONObject d = new JSONObject();
        try {
            d.put("engine", eng == null ? "" : eng.name()).put("mode", hls ? decision : "direct").put("app", BuildConfig.VERSION_NAME);
            if (!decisionWhy.isEmpty()) d.put("why", decisionWhy);
            JSONObject v = info.optJSONObject("video");
            String probe = serverVideo.isEmpty() && v != null && !v.isNull("codec") ? (v.optString("codec") + " " + v.optString("profile") + " " + v.optInt("height") + "p").trim() : serverVideo;
            if (!probe.isEmpty()) d.put("codec", probe);
            if (eng instanceof ExoEngine) {
                ExoEngine x = (ExoEngine) eng;
                d.put("format", x.videoFormat()).put("decoder", x.decoder).put("dropped", x.dropped).put("retries", x.reconnects).put("mb", Math.round(x.bytes / 1e5) / 10.0);
            }
            if (firstFrameAt > 0) d.put("first_frame", (firstFrameAt - pressAt) / 1000.0).put("open_to_frame", engineOpenAt > 0 ? (firstFrameAt - engineOpenAt) / 1000.0 : null);
            d.put("caps", Caps.line(this));
        } catch (Exception ignored) { }
        return d;
    }


    /** One step of moving on to the next episode, in the server's Next Episode log (the page's steps are there too), so what this side did can be read */
    void hev(String stage, String why) {
        slog("handoff " + stage + (why == null ? "" : " " + why));
        final String f = fid, st = stage, w = why;
        final double p = eng != null ? pos() : 0;
        new Thread(() -> {
            try {
                JSONObject d = new JSONObject().put("stage", "player_" + st).put("app", BuildConfig.VERSION_NAME).put("pos", Math.round(p));
                if (w != null) d.put("why", w);
                JSONObject e = new JSONObject().put("kind", "handoff").put("media", f).put("data", d);
                post("/api/playlog", new JSONObject().put("events", new JSONArray().put(e)).toString());
            } catch (Exception ignored) { }
        }).start();
    }


    /** One playlog event for the server (kinds the server knows: play_info, no_picture). Never in the way of playing */
    void plog(String kind, String why) {
        if (live) return;
        final JSONObject d = playInfo();
        try { if (why != null) d.put("why", why); } catch (Exception ignored) { }
        slog(kind + " " + d);
        final String f = fid;
        final double secs = ((firstFrameAt > 0 ? firstFrameAt : System.currentTimeMillis()) - pressAt) / 1000.0;
        new Thread(() -> {
            try {
                JSONObject e = new JSONObject().put("kind", "decode_error".equals(kind) ? "no_picture" : kind).put("media", f).put("secs", secs).put("data", d);
                post("/api/playlog", new JSONObject().put("events", new JSONArray().put(e)).toString());
            } catch (Exception ignored) { }
        }).start();
    }
}
