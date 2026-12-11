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
 * Kino's player screen, one layer of it: the watchers: a source that keeps buffering, a fake copy, a live channel that stalls.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerWatch extends PlayerEvents {
    // ---- done by the layers above
    abstract void done();
    abstract void done(String error);


    void armStartStall(long ms) {
        stallStart = System.currentTimeMillis();
        lastData = 0;
        lastBuffered = 0;
        // A loading screen after the picture was up (a seek, a reconnect, the converted stream) gets a fresh minute
        if (started) startDeadline = stallStart + 60000;
        h.removeCallbacks(startStall);
        h.postDelayed(startStall, 2000);
    }


    void retuneLive() {
        h.removeCallbacks(liveStall);
        eng.open(base + "/api/live/" + fid + "/index.m3u8" + (liveTc ? "?tc=1" : "") + (Caps.wantChannels(this) > 2 ? (liveTc ? "&" : "?") + "ch=" + Caps.wantChannels(this) : ""), true, -1, new ArrayList<>());
    }


    void switchChannel(int d) {
        if (liveList == null || liveList.length() < 2) return;
        liveIdx = (liveIdx + d + liveList.length()) % liveList.length();
        JSONObject ch = liveList.optJSONObject(liveIdx);
        if (ch == null) return;
        fid = ch.optString("id");
        liveTc = false;
        title.setText(ch.optString("name"));
        plName.setText(ch.optString("name"));
        showLogo(ch.optString("logo"));
        String now = ch.optString("now");
        sub.setText(now);
        sub.setVisibility(now.isEmpty() ? View.GONE : View.VISIBLE);
        toast((liveIdx + 1) + "  " + ch.optString("name"));
        errorShown = false;
        closeDialog();
        relaunchLoading("Tuning in");
        eng.open(base + "/api/live/" + Uri.encode(ch.optString("id")) + "/index.m3u8", true, -1, new ArrayList<>());
    }


    void checkStall(double p) {
        long now = System.currentTimeMillis();
        if (!loading && p > 5 && playedAt == 0) playedAt = now;
        // A file with no other source (the Library, a TorBox copy) that has been stuck loading for 40 s: it never sat there for good without a
        // word. Try Again opens it again from here, the converted stream is offered when the server can make one, Back closes
        if (!loading && card == null && !errorShown && !live && !sourceCanMoveOn() && bufStart > 0 && now - bufStart > 40000 && now - stallAskedAt > 180000) {
            stallAskedAt = now;
            plog("stall_long", "stuck loading for 40 s");
            LinearLayout c = errorDialog("This keeps loading", "Nothing has come in for 40 seconds. The source or the line may be slow right now.");
            TextView again = pill("Try Again", true), conv = pill("Convert It", false), back = pill("Back", false), reportK = pill("Report Error", false);
            reportK.setOnClickListener(v -> reportError("This keeps loading", "Nothing has come in for 40 seconds", reportK));
            again.setOnClickListener(v -> { closeDialog(); double at = pos(); relaunchLoading("Reconnecting"); if (hls) startHls(at); else startEngine(eng.name(), at); });
            conv.setOnClickListener(v -> { closeDialog(); double at = pos(); relaunchLoading("Kino is converting it for this TV"); hlsInExo(at, false); });
            back.setOnClickListener(v -> { closeDialog(); done(); });
            if (!hls && canConvert()) buttons(c, again, conv, reportK, back); else buttons(c, again, reportK, back);
            return;
        }
        if (loading || card != null || errorShown || !sourceCanMoveOn() || playedAt == 0) return;
        if (stallDismissed || now - stallAskedAt < 180000 || now - lastSeekAt < 10000) return;
        while (!stalls.isEmpty() && now - stalls.peekFirst()[0] > 90000) stalls.pollFirst();
        // Not stuck right now and the last stop was a while ago: it is playing fine, so no card
        if (bufStart == 0 && (stalls.isEmpty() || now - stalls.peekLast()[0] > 30000)) return;
        long total = 0;
        for (long[] x : stalls) total += x[1];
        long cur = bufStart > 0 ? now - bufStart : 0;
        // Three stops of over a second in a minute and a half, or 15 seconds of waiting in it, or 10 seconds stuck in one go
        if (cur < 10000 && total + cur < 15000 && stalls.size() + (cur >= 1200 ? 1 : 0) < 3) return;
        stallAskedAt = now;
        if (info.optBoolean("autoNextSource")) { moveOn("That source kept buffering", pos(), false); return; }
        final String stallWhy = "Another source might play smoother. Kino can switch and carry on from " + clock(pos()) + ".";
        LinearLayout c = errorDialog("This source keeps buffering", stallWhy);
        TextView next = pill("Next Source", true), keep = pill("Keep Waiting", false), reportS = pill("Report Error", false);
        next.setOnClickListener(v -> { closeDialog(); moveOn("Switched sources", pos(), false); });
        keep.setOnClickListener(v -> { closeDialog(); stalls.clear(); stallDismissed = true; });
        reportS.setOnClickListener(v -> reportError("This source keeps buffering", stallWhy, reportS));
        buttons(c, next, keep, reportS);
    }


    void checkFake(double d) {
        if (fakeAsked || loading || !info.optBoolean("checkFake")) return;
        double len = Math.max(d, info.optDouble("duration", 0));
        // The 30 second one (green), and the 2 minute one TorBox sends now (black, "Already downloading" and a QR code).
        // A real film or episode is never that short. The picture cant be looked at here so only the length counts
        // Or far shorter than the film or episode should be (the web player passes how long it is meant to be)
        double expect = info.optDouble("expect", 0);
        boolean shortClip = len >= 27 && len <= 33, longClip = len >= 100 && len <= 140;
        boolean tooShort = expect >= 20 && len > 0 && len < expect * 60 * 0.35;
        if (!shortClip && !longClip && !tooShort) return;
        fakeAsked = true;
        int mins = (int) Math.max(1, Math.round(len / 60));
        String how = shortClip ? "30 second" : mins + " minute";
        boolean more = sourceCanMoveOn();
        if (more && info.optBoolean("autoNextSource")) { moveOn("That copy was a " + how + " placeholder", 0, true); return; }
        eng.pause();
        final String fakeHead = "This copy is only " + (shortClip ? "30 seconds" : mins + (mins == 1 ? " minute" : " minutes")) + " long";
        final String fakeWhy = "It's probably a placeholder, the download didn't really finish on TorBox." + (more ? "" : " There aren't any other sources to try right now.");
        LinearLayout c = errorDialog(fakeHead, fakeWhy);
        TextView next = pill("Next Source", true), keep = pill(more ? "Keep Watching" : "OK", !more), reportF = pill("Report Error", false);
        next.setOnClickListener(v -> { closeDialog(); moveOn("Skipped the placeholder", 0, true); });
        keep.setOnClickListener(v -> { closeDialog(); eng.play(); });
        reportF.setOnClickListener(v -> reportError(fakeHead, fakeWhy, reportF));
        if (more) buttons(c, next, keep, reportF);
        else buttons(c, keep, reportF);
    }
}
