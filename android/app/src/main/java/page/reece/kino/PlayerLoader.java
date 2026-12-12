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
 * Kino's player screen, one layer of it: the one loading screen: its lines, the logo and artwork, the 15 second hint.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerLoader extends PlayerUi {
    // ---- done by the layers above
    abstract void done();
    abstract void done(String error);
    abstract void warmNext();
    abstract void closeDialog();
    abstract void closeMenu();



    void buildLoading() {
        loadLayer = new FrameLayout(this);
        loadLayer.setBackgroundColor(Color.BLACK);
        loadLayer.setClickable(true);
        loadLayer.setSoundEffectsEnabled(false);
        plBg = new ImageView(this);
        plBg.setScaleType(ImageView.ScaleType.CENTER_CROP);
        plBg.setAlpha(0.32f);
        if (Build.VERSION.SDK_INT >= 31 && !lowRam) plBg.setRenderEffect(RenderEffect.createBlurEffect(dp(14), dp(14), Shader.TileMode.CLAMP));
        loadLayer.addView(plBg, match());
        View shade = new View(this);
        GradientDrawable vg = new GradientDrawable();
        vg.setGradientType(GradientDrawable.RADIAL_GRADIENT);
        vg.setGradientRadius(dp(700));
        vg.setColors(new int[]{0x1A000000, 0xBF000000});
        shade.setBackground(vg);
        loadLayer.addView(shade, match());

        LinearLayout mid = new LinearLayout(this);
        mid.setOrientation(LinearLayout.VERTICAL);
        mid.setGravity(Gravity.CENTER_HORIZONTAL);
        FrameLayout logoBox = new FrameLayout(this);
        logoBox.setMinimumHeight(dp(90));
        plLogo = new ImageView(this);
        plLogo.setAdjustViewBounds(true);
        plLogo.setMaxHeight(dp(140));
        plLogo.setMaxWidth(dp(420));
        plLogo.setVisibility(View.GONE);
        logoBox.addView(plLogo, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        plName = text(40, Color.WHITE, true);
        plName.setText(info.optString("title"));
        plName.setGravity(Gravity.CENTER);
        plName.setMaxLines(2);
        logoBox.addView(plName, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        mid.addView(logoBox);
        pulse = ObjectAnimator.ofFloat(logoBox, "alpha", 0.45f, 1f);
        pulse.setDuration(900);
        pulse.setRepeatMode(ValueAnimator.REVERSE);
        pulse.setRepeatCount(ValueAnimator.INFINITE);
        pulse.start();

        stats = new LinearLayout(this);
        stats.setOrientation(LinearLayout.VERTICAL);
        stats.setGravity(Gravity.CENTER_HORIZONTAL);
        stats.setMinimumHeight(dp(92));
        stats.setVisibility(info.optBoolean("loadStats", true) ? View.VISIBLE : View.GONE);
        // The logo sits dead centre, the details hang underneath it without pushing it up
        loadLayer.addView(mid, new FrameLayout.LayoutParams(dp(560), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        FrameLayout.LayoutParams sl = new FrameLayout.LayoutParams(dp(560), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        sl.topMargin = getResources().getDisplayMetrics().heightPixels / 2 + dp(84);
        loadLayer.addView(stats, sl);
        // Bottom of the loading screen, like the page's: after 15 seconds that it is still working, and on a TV that Back cancels
        LinearLayout foot = new LinearLayout(this);
        foot.setOrientation(LinearLayout.VERTICAL);
        foot.setGravity(Gravity.CENTER_HORIZONTAL);
        hintView = text(14, 0xB3FFFFFF, false);
        hintView.setGravity(Gravity.CENTER);
        foot.addView(hintView);
        if (tv) {
            TextView back = text(14, 0x73FFFFFF, false);
            back.setText("Press Back to cancel");
            back.setGravity(Gravity.CENTER);
            back.setPadding(0, dp(6), 0, 0);
            foot.addView(back);
        }
        FrameLayout.LayoutParams fl = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        fl.bottomMargin = tv ? dp(32) : dp(28);
        loadLayer.addView(foot, fl);
        bufSpin = new ProgressBar(this);
        bufSpin.setIndeterminate(true);
        bufSpin.setIndeterminateTintList(ColorStateList.valueOf(Color.WHITE));
        bufSpin.setFocusable(false);
        bufSpin.setVisibility(View.GONE);
        root.addView(bufSpin, new FrameLayout.LayoutParams(dp(56), dp(56), Gravity.CENTER));
        // The loading screen covers the controls, so it has its own close button (not on a tv, the remote has Back)
        if (!tv) {
            RoundButton lc = new RoundButton(R.drawable.ic_close, 44, "Close");
            lc.setBackground(rounded(0x993C3C40, dp(22)));
            lc.setOnClickListener(v -> done());
            FrameLayout.LayoutParams lcp = new FrameLayout.LayoutParams(dp(44), dp(44), Gravity.TOP | Gravity.START);
            lcp.setMargins(safeX(), safeY() + dp(4), 0, 0);
            loadLayer.addView(lc, lcp);
        }
        root.addView(loadLayer, match());

        JSONObject art = info.optJSONObject("art");
        if (art != null) {
            String bg = art.optString("background"), lg = art.optString("logo");
            if (!bg.isEmpty() && !"null".equals(bg)) loadImage(img(bg, false, lowRam ? 640 : 960), b -> plBg.setImageBitmap(b));
            showLogo(lg);
        }
    }


    void showLogo(String url) {
        int tok = ++logoTok;
        plLogo.setVisibility(View.GONE);
        logo.setVisibility(View.GONE);
        plName.setVisibility(View.VISIBLE);
        title.setVisibility(View.VISIBLE);
        if (url == null || url.isEmpty() || "null".equals(url)) return;
        loadImage(img(url, true, 640), b -> {
            if (tok != logoTok) return;
            plLogo.setImageBitmap(b); plLogo.setVisibility(View.VISIBLE); plName.setVisibility(View.GONE);
            logo.setImageBitmap(b); logo.setVisibility(View.VISIBLE); title.setVisibility(live ? View.VISIBLE : View.GONE);
        });
    }


    // One line per step on the loading screen, like the page's: the words, a note, the seconds. Lines fade in once, after that only their text changes
    Line addLine(String text, long from) {
        TextView t = text(14, Color.WHITE, false);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(3), 0, dp(3));
        t.setSingleLine(true);
        t.setEllipsize(TextUtils.TruncateAt.END);
        Line l = new Line(t, text, from);
        stats.addView(t);
        statLines.add(l);
        if (statLines.size() > 4) { stats.removeView(statLines.remove(0).v); }
        return l;
    }


    void step(String text, String note) {
        if (!loading) return;
        long now = System.currentTimeMillis();
        for (Line x : statLines) if (x.until == 0) x.until = now;
        Line l = addLine(text, now);
        l.note = note == null ? "" : note;
        l.v.setAlpha(0f);
        l.v.setTranslationY(dp(6));
        l.v.animate().alpha(1f).translationY(0).setDuration(350).start();
        drawLines(true);
    }


    void note(String note) {
        if (!loading || statLines.isEmpty()) return;
        Line l = statLines.get(statLines.size() - 1);
        String n = note == null ? "" : note;
        if (n.equals(l.note)) return;
        l.note = n;
        drawLines(true);
    }


    // While the start is still on its way, what the engine says (direct play, converting, the speed) goes on the Starting line as a note, so the
    // words never jump to a different loading screen. Once the picture has been up a loading screen is a new one and gets its own lines
    void startStep(String text, String note) {
        if (!started && !live) note(note == null || note.isEmpty() ? text : text + "  ·  " + note);
        else step(text, note);
    }


    /** The page's lines (from the intent, or the page while a next episode is got ready), the step still going keeps counting */
    void setLines(JSONArray a) {
        if (a == null) return;
        stats.removeAllViews();
        statLines.clear();
        long now = System.currentTimeMillis();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null || o.optString("text").isEmpty()) continue;
            long secs = Math.round(o.optDouble("secs", 0) * 1000);
            Line l = addLine(o.optString("text"), now - secs);
            l.note = o.optString("note");
            if (o.optBoolean("done")) l.until = now;   // the seconds a finished step took stay as they were
            if (o.optBoolean("done")) l.from = now - secs;
        }
        drawLines(true);
    }


    String linesJson() {
        JSONArray a = new JSONArray();
        long now = System.currentTimeMillis();
        try {
            for (Line l : statLines) a.put(new JSONObject().put("text", l.text).put("note", l.note).put("secs", ((l.until > 0 ? l.until : now) - l.from) / 1000.0).put("done", l.until > 0));
        } catch (Exception ignored) { }
        return a.toString();
    }


    // Redraws the lines (the seconds move every half second). changed: the words changed, that goes in the log the sandbox tests read
    void drawLines(boolean changed) {
        long now = System.currentTimeMillis();
        StringBuilder words = new StringBuilder();
        for (Line l : statLines) {
            boolean cur = l.until == 0;
            double secs = ((cur ? now : l.until) - l.from) / 1000.0;
            SpannableStringBuilder b = new SpannableStringBuilder(l.text);
            b.setSpan(new ForegroundColorSpan(cur ? Color.WHITE : 0x8CFFFFFF), 0, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            if (!l.note.isEmpty()) {
                int at = b.length();
                b.append("  ·  ").append(l.note);
                b.setSpan(new ForegroundColorSpan(0x73FFFFFF), at, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            if (secs >= 0.1) {
                int at = b.length();
                b.append(String.format(Locale.ROOT, "   %.1f s", secs));
                b.setSpan(new ForegroundColorSpan(0x73FFFFFF), at, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            l.v.setText(b);
            words.append(words.length() > 0 ? " | " : "").append(l.text).append(l.note.isEmpty() ? "" : " · " + l.note);
        }
        String hint = loading && !live && !errorShown && now - pressAt > 15000 ? "Still working, this one is taking a while" : "";
        if (hintView != null && !hint.contentEquals(hintView.getText())) { hintView.setText(hint); changed = true; }
        if (changed) {
            String w = words + (hint.isEmpty() ? "" : " || " + hint);
            if (!w.equals(lastLogged)) { lastLogged = w; slog("loader " + w); }
        }
    }


    void loaded() {
        h.removeCallbacks(startStall);
        if (!loading) return;
        loading = false;
        if (!started && !live) {
            started = true;
            slog("first_frame");
            h.postDelayed(this::warmNext, 25000);
            // The page hears it (5.3 pages listen, older ones have no kinoNativeEvent and nothing happens)
            MainActivity m = MainActivity.current();
            if (m != null) m.nativeEvent("{\"type\":\"first_frame\",\"fid\":" + JSONObject.quote(fid) + ",\"secs\":" + (System.currentTimeMillis() - pressAt) / 1000.0 + "}");
        }
        if (hintView != null) hintView.setText("");
        loadLayer.animate().alpha(0f).setDuration(450).withEndAction(() -> {
            loadLayer.setVisibility(View.GONE);
            if (pulse != null) pulse.cancel();
            plBg.setImageBitmap(null);       // the blurred background isnt needed once its playing
        }).start();
    }


    void relaunchLoading(String why) {
        loading = true;
        loadLayer.setVisibility(View.VISIBLE);
        loadLayer.animate().alpha(1f).setDuration(200).start();
        if (pulse != null && !pulse.isRunning()) pulse.start();
        startStep(why, null);
    }


    /** What the last loading line says (its words, not the note) */
    String lastStepText() { return statLines.isEmpty() ? "" : statLines.get(statLines.size() - 1).text; }


    /** The one loading screen again (a next episode, another source, Try Again): the same artwork and logo, new lines, the seconds from now */
    void showLoader() {
        closeMenu();
        closeDialog();
        controls.setVisibility(View.GONE);
        upNext.setVisibility(View.GONE);
        skip.setVisibility(View.GONE);
        if (bufSpin != null) bufSpin.setVisibility(View.GONE);
        stats.removeAllViews();
        statLines.clear();
        loadLayer.animate().cancel();
        loadLayer.setAlpha(1f);
        JSONObject art = info.optJSONObject("art");
        String bg = art != null ? art.optString("background") : "";
        if (!bg.isEmpty() && !"null".equals(bg)) loadImage(img(bg, false, lowRam ? 640 : 960), b -> plBg.setImageBitmap(b));
        started = false;
        pressAt = System.currentTimeMillis();
        loading = true;
        loadLayer.setVisibility(View.VISIBLE);
        if (pulse != null && !pulse.isRunning()) pulse.start();
    }
}
