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
 * Kino's player screen, one layer of it: the boxes over the player: errors with Report Error, Are you still watching, Playback Info.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerDialogs extends PlayerUpNext {
    // ---- done by the layers above
    abstract void closeMenu();
    abstract JSONObject playInfo();
    abstract void done();
    abstract void done(String error);
    abstract void openExternal(String pkg);
    abstract void switchEngine(String which);
    abstract void switchEngine(String which, boolean keep);
    abstract String vlcPackage();
    abstract void hev(String stage, String why);
    abstract void retryStart(double at);
    abstract void switchChannel(int d);



    /** Report Error in an error box: one report to the server (Server page, Error Reports) with what was playing, the message and the last steps */
    void reportError(String stage, String message, TextView btn) {
        btn.setEnabled(false);
        final JSONObject b = reportBody(stage, message, false);
        new Thread(() -> {
            boolean ok = false;
            try {
                post("/api/error-report", b.toString());
                ok = true;
            } catch (Exception ignored) { }
            final boolean sent = ok;
            runOnUiThread(() -> { btn.setText(sent ? "Reported, thanks" : "Couldn't send, try again"); btn.setEnabled(!sent); });
        }).start();
    }

    /** What an error report holds: the stage and message, what was playing, the app, the player's last steps. auto: sent by itself (no button pressed) */
    JSONObject reportBody(String stage, String message, boolean auto) {
        JSONArray ev = new JSONArray();
        synchronized (recent) { for (String l : recent) ev.put(l); }
        JSONObject b = new JSONObject();
        try {
            b.put("stage", stage).put("message", message).put("fid", fid).put("title", title != null ? title.getText().toString() : "").put("app", BuildConfig.VERSION_NAME)
                    .put("events", ev).put("state", (eng != null ? eng.name() : "") + (tv ? " tv" : " phone"));
            if (auto) b.put("auto", true).put("kind", "native");
        } catch (Exception ignored) { }
        return b;
    }

    /** Every error the player shows is also sent to the server by itself (the setting Send Error Reports Automatically on the profile, on unless turned off):
     *  the same error once a minute, thirty at most. No button, nothing the viewer waits for */
    void autoReport(String stage, String message) {
        if (!autoErrors || !reports.allow("native", stage + message, System.currentTimeMillis())) return;
        final JSONObject b = reportBody(stage, message, true);
        slog("auto report " + stage);
        new Thread(() -> { try { post("/api/error-report", b.toString()); } catch (Exception ignored) { } }).start();
    }

    /** A box for an error: reported by itself, then the same box as any other */
    LinearLayout errorDialog(String heading, String body) {
        autoReport(heading, body);
        return dialog(heading, body);
    }


    // ---------------------------------------------------------------- dialogs

    LinearLayout dialog(String heading, String body) {
        closeMenu();
        if (card != null) root.removeView(card);
        card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackground(rounded(0xF21E1E20, dp(26)));
        card.setPadding(dp(28), dp(26), dp(28), dp(22));
        card.setElevation(dp(16));
        TextView hd = text(22, Color.WHITE, true);
        hd.setText(heading);
        hd.setGravity(Gravity.CENTER);
        card.addView(hd);
        TextView bd = text(15, 0x99FFFFFF, false);
        bd.setText(body);
        bd.setGravity(Gravity.CENTER);
        bd.setPadding(0, dp(8), 0, dp(18));
        bd.setLineSpacing(0, 1.15f);
        card.addView(bd);
        root.addView(card, new FrameLayout.LayoutParams(dp(420), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        return card;
    }


    void buttons(LinearLayout c, TextView... bs) {
        for (int i = 0; i < bs.length; i++) {
            LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
            if (i > 0) l.topMargin = dp(8);
            c.addView(bs[i], l);
        }
        bs[0].post(bs[0]::requestFocus);
    }


    void closeDialog() {
        if (card != null) { root.removeView(card); card = null; }
    }


    /** Player menu, Playback Info: what this file is, what Kino did with it and how the decoder is getting on, to read out or send */
    void showPlayInfo() {
        JSONObject d = playInfo();
        StringBuilder b = new StringBuilder();
        String[][] rows = {{"codec", "File"}, {"format", "Decoder sees"}, {"mode", "How it plays"}, {"why", "Why"}, {"engine", "Player"}, {"decoder", "Decoder"},
                {"first_frame", "First picture after (s)"}, {"dropped", "Dropped frames"}, {"retries", "Reconnects"}, {"mb", "Loaded (MB)"}, {"caps", "This device decodes"}, {"app", "App"}};
        for (String[] r : rows) {
            Object v = d.opt(r[0]);
            if (v == null || String.valueOf(v).isEmpty() || v == JSONObject.NULL) continue;
            b.append(r[1]).append(": ").append(v).append('\n');
        }
        LinearLayout c = dialog("Playback Info", b.toString().trim());
        TextView close = pill("Close", true);
        close.setOnClickListener(v -> closeDialog());
        buttons(c, close);
    }


    void askStill() {
        eng.pause();
        LinearLayout c = dialog("Are you still watching?", info.optString("title") + (info.optString("sub").isEmpty() ? "" : "\n" + info.optString("sub")));
        TextView yes = pill("Continue Watching", true), no = pill("Stop", false);
        yes.setOnClickListener(v -> { closeDialog(); lastInput = System.currentTimeMillis(); eng.play(); });
        no.setOnClickListener(v -> { closeDialog(); done(); });
        buttons(c, yes, no);
        h.postDelayed(() -> { if (card == c) { closeDialog(); done(); } }, 600000);
    }


    void showError(String msg) {
        slog("error_box " + msg);
        errorShown = true;
        loading = false;
        loadLayer.setVisibility(View.GONE);
        LinearLayout c = errorDialog("This won't play here", msg + ". Another player might manage it.");
        String other = eng.name().equals("exo") ? "android" : "exo";
        TextView tryOther = pill(other.equals("android") ? "Try Android Player" : "Try Kino Player", true);
        String vlc = vlcPackage();
        TextView ext = pill(vlc != null ? "Open in VLC" : "Another App", false);
        TextView web = pill("Web Player", false);
        TextView report = pill("Report Error", false);
        report.setOnClickListener(v -> reportError("This won't play here", msg, report));
        tryOther.setOnClickListener(v -> { closeDialog(); errorShown = false; switchEngine(other, false); });
        ext.setOnClickListener(v -> { closeDialog(); errorShown = false; openExternal(vlc); });
        web.setOnClickListener(v -> { closeDialog(); done(msg); });
        buttons(c, tryOther, ext, web, report);
    }


    /** One box for every way a start can fail: the reason, Try Again (when it can help), Report Error and Back. Never a silent close, never a second screen */
    void showStartFailed(String why, boolean retry, double at) {
        resolving = false;
        leaving = false;
        errorShown = true;
        loading = true;
        loadLayer.setVisibility(View.VISIBLE);
        loadLayer.setAlpha(1f);
        if (hintView != null) hintView.setText("");
        slog("start_failed_box " + why);
        hev("start_failed", why);
        LinearLayout c = errorDialog("This didn't start", why);
        TextView again = pill("Try Again", true), report = pill("Report Error", false), back = pill("Back", false);
        report.setOnClickListener(v -> reportError("This didn't start", why, report));
        back.setOnClickListener(v -> { closeDialog(); done(); });
        again.setOnClickListener(v -> retryStart(at));
        if (retry) buttons(c, again, report, back); else buttons(c, report, back);
    }


    void liveDown(String why, String playerSaid) {
        String body = why.isEmpty() ? "It might be off air right now, or the link stopped working." : why;
        if (playerSaid != null && !playerSaid.isEmpty()) body += "\n(" + playerSaid + ")";
        LinearLayout c = errorDialog("This channel isn't working", body);
        TextView next = pill("Next Channel", true), again = pill("Try Again", false), web = pill("Web Player", false), close = pill("Close", false), reportL = pill("Report Error", false);
        final String reportBody = body;
        reportL.setOnClickListener(v -> reportError("This channel isn't working", reportBody, reportL));
        next.setOnClickListener(v -> { closeDialog(); relaunchLoading("Tuning in"); switchChannel(1); });
        again.setOnClickListener(v -> { closeDialog(); errorShown = false; relaunchLoading("Tuning in"); eng.open(base + "/api/live/" + fid + "/index.m3u8", true, -1, new ArrayList<>()); });
        final String said = body;
        web.setOnClickListener(v -> { closeDialog(); done(said); });
        close.setOnClickListener(v -> { closeDialog(); done(); });
        if (liveList != null && liveList.length() > 1) buttons(c, next, again, web, reportL, close);
        else buttons(c, again, web, reportL, close);
    }
}
