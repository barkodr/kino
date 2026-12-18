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
 * Kino's player screen, one layer of it: drawing helpers (dp, text, pills, rounded boxes, the focus ring), images, the toast, the server calls and the start log.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerUi extends PlayerState {
    // ---- done by the layers above
    abstract void closeMenu();



    // Tvs cut a bit off the edges of the picture (overscan), so controls stay at least 5% in from every side
    int safeX() { return Math.max(dp(40), Math.round(getResources().getDisplayMetrics().widthPixels * (tv ? 0.05f : 0.03f))); }

    int safeY() { return Math.max(dp(20), Math.round(getResources().getDisplayMetrics().heightPixels * (tv ? 0.05f : 0.02f))); }


    int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }


    TextView text(float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        // Read from the sofa: nothing on a TV is under 16sp
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, tv ? Math.max(16f, sp) : sp);
        t.setTextColor(color);
        t.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        if (!bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        t.setIncludeFontPadding(false);
        return t;
    }


    android.graphics.drawable.Drawable focusRing(int fill, boolean oval, float radius) {
        GradientDrawable ring = new GradientDrawable();
        GradientDrawable body = new GradientDrawable();
        if (oval) { ring.setShape(GradientDrawable.OVAL); body.setShape(GradientDrawable.OVAL); }
        else { ring.setCornerRadius(radius); body.setCornerRadius(Math.max(0, radius - dp(4))); }
        ring.setColor(0x00000000);
        ring.setStroke(dp(3), FOCUS_RING);
        body.setColor(fill);
        android.graphics.drawable.LayerDrawable ld = new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{ring, body});
        int inset = dp(5);   // 3 dp ring and 2 dp gap
        ld.setLayerInset(1, inset, inset, inset, inset);
        return ld;
    }


    /** White pill buttons for skip intro, up next and the dialogs */
    TextView pill(String label, boolean primary) {
        TextView b = text(16, primary ? Color.BLACK : Color.WHITE, true);
        b.setText(label);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(24), dp(14), dp(24), dp(14));   // room for the focus ring and its gap inside the edge
        StateListDrawable bg = new StateListDrawable();
        bg.addState(new int[]{android.R.attr.state_focused}, focusRing(Color.WHITE, false, dp(12)));
        bg.addState(new int[]{}, rounded(primary ? 0xEBFFFFFF : 0x40767680, dp(12)));
        b.setBackground(bg);
        if (!primary) b.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{Color.BLACK, Color.WHITE}));
        b.setFocusable(true);
        b.setClickable(true);
        b.setSoundEffectsEnabled(false);
        b.setSingleLine(true);
        b.setEllipsize(TextUtils.TruncateAt.END);
        return b;
    }


    View space(int w) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(w), 1));
        return v;
    }


    String img(String u, boolean trim, int w) {
        return base + "/api/img?u=" + Uri.encode(u) + (trim ? "&trim=1" : "") + "&w=" + w;
    }


    void loadImage(String url, Got cb) {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setRequestProperty("User-Agent", ua);
                for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
                c.setConnectTimeout(10000);
                c.setReadTimeout(15000);
                if (c.getResponseCode() != 200) return;
                Bitmap b = BitmapFactory.decodeStream(c.getInputStream());
                if (b != null) runOnUiThread(() -> { if (!isFinishing()) cb.on(b); });
            } catch (Exception ignored) { }
        }).start();
    }


    /** A line in the log for the sandbox's start tests: the time since OK was pressed, and what happened */
    void slog(String what) {
        String line = String.format(Locale.ROOT, "t=%d %s", System.currentTimeMillis() - pressAt, what);
        Log.i(START_TAG, line);
        // The last 40 lines are kept for Report Error
        synchronized (recent) { recent.add(line); while (recent.size() > 40) recent.remove(0); }
    }


    View item(String label, boolean on, Runnable run) { return item(label, on, run, false); }

    /** keepOpen: a row that stays focusable and does not close the menu when pressed (the caller sets what it does), for the subtitle looks */
    View item(String label, boolean on, Runnable run, boolean keepOpen) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), 0, dp(14), 0);
        row.setMinimumHeight(dp(50));
        ImageView ck = new ImageView(this);
        ck.setImageResource(R.drawable.ic_check);
        ck.setImageTintList(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{0xFF0050B3, 0xFF0A84FF}));   // focused: a deeper blue, the bright one is 3.7 : 1 on the white fill
        ck.setDuplicateParentStateEnabled(true);   // the row has the focus, not the picture in it
        ck.setVisibility(on ? View.VISIBLE : View.INVISIBLE);
        row.addView(ck, new LinearLayout.LayoutParams(dp(18), dp(18)));
        TextView t = text(16, Color.WHITE, on);
        t.setText(label);
        t.setSingleLine(true);
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setPadding(dp(12), 0, 0, 0);
        t.setDuplicateParentStateEnabled(true);
        t.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{Color.BLACK, run == null && !keepOpen ? 0x80FFFFFF : Color.WHITE}));
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (run != null || keepOpen) {
            StateListDrawable bg = new StateListDrawable();
            bg.addState(new int[]{android.R.attr.state_focused}, focusRing(Color.WHITE, false, dp(10)));
            bg.addState(new int[]{android.R.attr.state_pressed}, rounded(0x33FFFFFF, dp(10)));
            bg.addState(new int[]{}, rounded(0x00000000, dp(10)));
            row.setBackground(bg);
            row.setFocusable(true);
            row.setClickable(true);
            row.setSoundEffectsEnabled(false);
            if (run != null) row.setOnClickListener(v -> { if (!keepOpen) closeMenu(); run.run(); });
        }
        menu.addView(row);
        return row;
    }


    /** A menu row with the name on one line and a quiet second line under it (the source, the sound, the language): rows never wrap and never grow because of a chip */
    View item2(String name, String extra, boolean on, Runnable run) {
        View row = item(name, on, run);
        if (extra == null || extra.isEmpty() || !(row instanceof LinearLayout)) return row;
        LinearLayout r = (LinearLayout) row;
        TextView t = (TextView) r.getChildAt(1);
        r.removeView(t);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(12), dp(6), 0, dp(6));
        // The row is what has the focus: without this the two lines get the container's own state (never focused), keep their white and vanish on the white fill
        col.setDuplicateParentStateEnabled(true);
        t.setPadding(0, 0, 0, 0);
        col.addView(t);
        TextView ex = text(12, 0x80FFFFFF, false);
        ex.setText(extra);
        ex.setSingleLine(true);
        ex.setEllipsize(TextUtils.TruncateAt.END);
        ex.setDuplicateParentStateEnabled(true);
        ex.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{0x99000000, 0x80FFFFFF}));
        col.addView(ex);
        r.addView(col, 1, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        return row;
    }


    final Runnable hideToast = () -> toastView.animate().alpha(0f).setDuration(250).withEndAction(() -> toastView.setVisibility(View.GONE)).start();


    void toast(String t) {
        toastView.setText(t);
        toastView.setVisibility(View.VISIBLE);
        toastView.setAlpha(0f);
        toastView.animate().alpha(1f).setDuration(200).start();
        h.removeCallbacks(hideToast);
        h.postDelayed(hideToast, 2800);
    }


    void stopSession() { stopSession(sid); sid = null; }


    void stopSession(String s) {
        if (s == null || s.isEmpty()) return;
        new Thread(() -> { try { post("/api/play/" + s + "/stop", "{}"); } catch (Exception ignored) { } }).start();
    }


    String get(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        String txt = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
        if (code >= 400) {
            String msg = "";
            try { msg = new JSONObject(txt).optString("detail", ""); } catch (Exception ignored) { }
            throw new Exception(msg.isEmpty() ? "The server said " + code : msg);
        }
        return txt;
    }


    String getTimeout(String path, int ms) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setConnectTimeout(ms);
        c.setReadTimeout(ms);
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        String txt = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
        if (code >= 400) throw new Exception("The server said " + code);
        return txt;
    }


    void delete(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod("DELETE");
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        int code = c.getResponseCode();
        c.disconnect();
        if (code >= 400) throw new Exception("The server said " + code);
    }


    void del(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod("DELETE");
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        c.getResponseCode();
        c.disconnect();
    }


    /** A GET that says what the server answered (code and text) instead of failing on 202 and 4xx */
    Resp fetch(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        return new Resp(code, in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8));
    }

    /** A PUT with a JSON body (the profile's settings) */
    String put(String path, String json) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod("PUT");
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        try (OutputStream o = c.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        String txt = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
        if (code >= 400) throw new Exception(txt.isEmpty() ? "The server said " + code : txt);
        return txt;
    }

    String post(String path, String json) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod("POST");
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        try (OutputStream o = c.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
        int code = c.getResponseCode();
        InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
        String txt = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
        if (code >= 400) {
            String msg = txt;
            try { msg = new JSONObject(txt).optString("detail", txt); } catch (Exception ignored) { }
            throw new Exception(msg.isEmpty() ? "The server said " + code : msg);
        }
        return txt;
    }


    /** Closes the player now: nothing of the loader or the buffering ring is on screen as it goes, and no closing animation (the page behind is what shows next) */
    void closeNow() {
        if (loadLayer != null) { loadLayer.animate().cancel(); loadLayer.setVisibility(View.GONE); }
        if (bufSpin != null) bufSpin.setVisibility(View.GONE);
        finish();
        overridePendingTransition(0, 0);
    }

    void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            // The window's controls only exist once its decor view does: asked for before the screen was built (onCreate used to do that) Android 11 and
            // newer crash right there (a Google TV closed the whole app when Play was pressed), older ones, like a Fire TV, never got here. Asking for the
            // decor view first makes it, and a failure here must never take the player down
            try {
                getWindow().getDecorView();
                WindowInsetsController c = getWindow().getInsetsController();
                if (c != null) {
                    c.hide(WindowInsets.Type.systemBars());
                    c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                }
            } catch (RuntimeException ignored) { }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }
}
