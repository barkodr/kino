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
 * Kino's player screen, one layer of it: the server's play call: the start, the next episode, another source, Try Again and cancel.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerSession extends PlayerWatch {


    void done() { done(null); }


    void done(String error) {
        // Back (or Close) while the server is still getting the video ready (the first start, the next episode, another source): the play is cancelled
        if (resolving) { cancelResolving(); return; }
        if (leaving) return;
        if (error == null && ended && !live && info.optJSONObject("next") != null && (wantNext || info.optBoolean("autoplay", true)) && startChain()) return;
        leaving = true;
        double p = eng != null ? pos() : 0, d = dur();
        if (!loading && !live) postProgress(p, d);
        try {
            JSONObject r = new JSONObject().put("fid", fid).put("pos", p).put("dur", d).put("ended", ended).put("engine", eng != null ? eng.name() : "").put("live", live);
            if (error != null) r.put("error", error);
            // Closed before the picture was ever up (Back on the loading screen): the page puts the remote back on the card
            if (!started && !live && error == null && !ended) { r.put("cancelled", true).put("secs", (System.currentTimeMillis() - pressAt) / 1000.0); slog("close cancelled"); }
            setResult(RESULT_OK, new Intent().putExtra("result", r.toString()));
        } catch (Exception ignored) { }
        closeNow();
    }


    /** What plays this video again: the spec the page opened the player with, or the file itself */
    JSONObject currentSpec() {
        JSONObject sp = info.optJSONObject("play2");
        if (sp != null) return sp;
        try { return new JSONObject().put("file", fid); } catch (Exception e) { return new JSONObject(); }
    }


    // While the server gets it ready the seconds and the 15 second hint keep moving (the normal tick only runs with an engine)
    final Runnable resolveTick = new Runnable() {
        @Override public void run() {
            if (!resolving || isFinishing()) return;
            drawLines(false);
            h.postDelayed(this, 500);
        }
    };


    /**
     * Asks the server to play something (POST /api/play2, or its next episode and source-failed calls) and follows it: each step it reports goes on the
     * loading screen. When it is ready the info is made (Play2Info) and the player starts it, in place for the first start, again (recreate) for
     * a next episode or another source. When it fails there is one box with Try Again, Report Error and Back
     */
    void startPlay2(final String path, final JSONObject body, final boolean recreateWhenReady) {
        final int run = ++play2Run;
        resolving = true;
        play2Shown = 0;
        errorShown = false;
        h.removeCallbacks(resolveTick);
        h.post(resolveTick);
        new Thread(() -> {
            String seen = play2Id;
            try {
                JSONObject v = new JSONObject(post(path, body == null ? "{}" : body.toString()));
                final String id = v.optString("id", seen == null ? "" : seen);
                for (;;) {
                    final JSONObject view = v;
                    if (run != play2Run || isFinishing()) {
                        // Cancelled while the answer was on its way: the job it started is stopped too
                        if (run != play2Run && !id.isEmpty() && path.equals("/api/play2")) { try { del("/api/play2/" + id); } catch (Exception ignored) { } }
                        return;
                    }
                    runOnUiThread(() -> { if (run == play2Run) { if (!id.isEmpty()) play2Id = id; showPlay2(view); } });
                    String st = v.optString("state");
                    if ("ready".equals(st)) {
                        final JSONObject ready = v.getJSONObject("ready");
                        JSONArray extra = null;
                        try { extra = new JSONObject(getTimeout("/api/addon-subs/" + Uri.encode(ready.optString("fid")), 2500)).optJSONArray("subs"); } catch (Exception ignored) { }
                        final JSONArray ex = extra;
                        runOnUiThread(() -> { if (run == play2Run) onPlay2Ready(ready, ex, recreateWhenReady); });
                        return;
                    }
                    if (!"working".equals(st)) {
                        if (!"cancelled".equals(st)) runOnUiThread(() -> { if (run == play2Run) showStartFailed(view.optString("error", "That didn't start"), view.optBoolean("retry"), retryFrom()); });
                        return;
                    }
                    v = new JSONObject(get("/api/play2/" + Uri.encode(id) + "?wait=8&v=" + v.optInt("v")));
                }
            } catch (Exception e) {
                runOnUiThread(() -> { if (run == play2Run) showStartFailed(message(e), true, retryFrom()); });
            }
        }).start();
    }


    double retryFrom() { return eng != null ? pos() : info.optDouble("start", info.optDouble("from", 0)); }


    /** The server's steps on the loading screen, only forward, with its quiet line on the current one */
    void showPlay2(JSONObject v) {
        JSONArray lines = v.optJSONArray("lines");
        for (int i = 0; lines != null && i < lines.length(); i++) {
            JSONObject l = lines.optJSONObject(i);
            if (l == null || "todo".equals(l.optString("state")) || i < play2Shown) continue;
            step(l.optString("text"), null);
            play2Shown = i + 1;
        }
        String n = v.isNull("note") ? "" : v.optString("note");
        note(n);
        slog("play2 " + v.optString("state") + " step " + v.optInt("step") + (n.isEmpty() ? "" : " " + n));
    }


    void onPlay2Ready(JSONObject ready, JSONArray extra, boolean recreateWhenReady) {
        JSONObject n;
        try {
            n = Play2Info.build(ready, launch != null ? launch : info, Caps.wantChannels(this), extra, play2Id);
            n.put("ua", ua);
            if (launch == null && info.optJSONObject("play2") != null && !n.has("play2")) n.put("play2", info.optJSONObject("play2"));
        } catch (Exception e) {
            showStartFailed("The server's answer couldn't be read (" + message(e) + ")", true, retryFrom());
            return;
        }
        slog("play2 ready " + n.optString("fid") + " from " + n.optDouble("start", 0));
        hev("ready", n.optString("fid"));
        if (recreateWhenReady) {
            try { n.put("inPlace", true); } catch (Exception ignored) { }
            nextJson = n.toString();
            carryLines = linesJson();
            carryPressAt = pressAt;
            chaining = false;
            h.removeCallbacksAndMessages(null);
            recreate();
            return;
        }
        applyInfo(n);
    }


    /** The first start: the title, pictures and Up Next card for what the server picked, then the engine */
    void applyInfo(JSONObject n) {
        info = n;
        autoErrors = n.optBoolean("autoErrors", autoErrors);
        fid = n.optString("fid");
        launch = null;
        launchMode = false;
        title.setText(n.optString("title"));
        plName.setText(n.optString("title"));
        sub.setText(n.optString("sub"));
        sub.setPadding(0, dp(live ? 2 : 6), 0, 0);
        sub.setVisibility(n.optString("sub").isEmpty() ? View.GONE : View.VISIBLE);
        JSONObject art = n.optJSONObject("art");
        String bg = art != null ? art.optString("background") : "", lg = art != null ? art.optString("logo") : "";
        if (!(bg + "|" + lg).equals(shownArt)) {
            shownArt = bg + "|" + lg;
            if (!bg.isEmpty() && !"null".equals(bg)) loadImage(img(bg, false, lowRam ? 640 : 960), b -> plBg.setImageBitmap(b));
            showLogo(lg);
        }
        stats.setVisibility(n.optBoolean("loadStats", true) ? View.VISIBLE : View.GONE);
        fillUpNext();
        refreshButtons();
        startDeadline = System.currentTimeMillis() + 120000;
        beginMedia();
    }


    /** Stops what plays and what it started so the server can be asked for another source or episode (the screen stays, the loader goes up over it) */
    void releaseForResolve() {
        leaving = true;
        h.removeCallbacksAndMessages(null);
        stopSession();
        if (eng != null) { eng.release(); eng = null; }
    }


    /** Try Again: the same thing asked for again from the same place, behind the loading screen */
    void retryStart(double at) {
        closeDialog();
        errorShown = false;
        showLoader();
        startPlay2("/api/play2", withFrom(retrySpec != null ? retrySpec : currentSpec(), at), !launchMode);
    }


    /** Back while the server is getting something ready: the play is cancelled once and the player closes */
    void cancelResolving() {
        play2Run++;
        resolving = false;
        leaving = true;
        final String id = play2Id;
        if (id != null) new Thread(() -> { try { del("/api/play2/" + Uri.encode(id)); } catch (Exception ignored) { } }).start();
        slog("close cancelled while getting it ready");
        hev("cancelled", null);
        try {
            JSONObject r = new JSONObject().put("fid", fid).put("pos", 0).put("dur", 0).put("ended", chaining).put("live", false).put("engine", "");
            if (!chaining && !started) r.put("cancelled", true).put("secs", (System.currentTimeMillis() - pressAt) / 1000.0);
            setResult(RESULT_OK, new Intent().putExtra("result", r.toString()));
        } catch (Exception ignored) { }
        closeNow();
    }


    /** The episode ended and the next one plays: this one stops, the loading screen comes up and the server (same play) gets the next episode ready */
    boolean startChain() {
        JSONObject n = info.optJSONObject("next");
        if (play2Id == null || n == null || live) return false;
        double p = eng != null ? pos() : 0, d = dur();
        try {
            retrySpec = n.isNull("video_id") || n.optString("video_id").isEmpty() ? new JSONObject().put("file", n.optString("id"))
                    : new JSONObject().put("kind", "series").put("id", n.optString("video_id"));
        } catch (Exception e) { return false; }
        if (!loading) postProgress(p, d);
        markWatched(fid);
        chaining = true;
        String ep = n.isNull("season") ? "" : "S" + n.optInt("season") + ", E" + n.optInt("episode");
        releaseForResolve();
        showLoader();
        hev("next", ep);
        startPlay2("/api/play2/" + Uri.encode(play2Id) + "/next", null, true);
        return true;
    }


    /** The next episode's sources (and its file's details, which probes it) are looked up a while after an episode starts, so Next only has to open what is
     *  already known. Before, all of it started after the press and a slow addon or a cold Storage Box file meant a long wait on the loading screen */
    void warmNext() {
        JSONObject n = info.optJSONObject("next");
        if (n == null || live || leaving || isFinishing()) return;
        final String vid = n.isNull("video_id") ? "" : n.optString("video_id"), nid = n.isNull("id") ? "" : n.optString("id");
        new Thread(() -> {
            try {
                if (!vid.isEmpty()) {
                    JSONObject r = new JSONObject(getTimeout("/api/streams/series/" + Uri.encode(vid), 50000));
                    JSONArray ss = r.optJSONArray("streams");
                    if (ss != null && ss.length() > 0) getTimeout("/api/file/" + Uri.encode(ss.getJSONObject(0).optString("id")), 30000);
                } else if (!nid.isEmpty()) getTimeout("/api/file/" + Uri.encode(nid), 30000);
                hev("warm_next", vid.isEmpty() ? nid : vid);
            } catch (Exception ignored) { }
        }).start();
    }


    /** Finished: marked watched (also an addon source), so Play offers the next one and not this one again */
    void markWatched(String f) {
        new Thread(() -> { try { post("/api/watched", new JSONObject().put("file_id", f).put("watched", true).toString()); } catch (Exception ignored) { } }).start();
    }


    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        String j = nextJson != null ? nextJson : madeFrom;
        if (j != null) out.putString("kinoNext", j);
    }
}
