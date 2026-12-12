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
 * Kino's player screen, one layer of it: the activity itself: lifecycle, keys and wiring.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
public class PlayerActivity extends PlayerSession {


    // ---------------------------------------------------------------- setup

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        CrashLog.install(this);
        madeFrom = state != null ? state.getString("kinoNext") : null;
        try {
            info = new JSONObject(madeFrom != null ? madeFrom : getIntent().getStringExtra(EXTRA));
        } catch (Exception e) {
            finish();
            return;
        }
        // Always the real server, whatever the page sent. A base from the page could point at someone elses server and the
        // kino cookie would be sent there with every request
        base = BuildConfig.KINO_URL.replaceAll("/+$", "");
        ua = info.optString("ua");
        // Opened by the page with only what to play (a spec for /api/play2) and what the loading screen shows: the start happens here, behind the loader
        launchMode = info.optJSONObject("play2") != null && !info.has("fid");
        if (launchMode) launch = info;
        autoErrors = info.optBoolean("autoErrors", true);
        fid = info.optString("fid");
        play2Id = info.optString("play2Id", "").isEmpty() ? null : info.optString("play2Id");
        if (!launchMode && !fid.matches("[\\w.:-]{1,120}")) { finish(); return; }
        live = info.optBoolean("live");
        liveList = info.optJSONArray("channels");
        liveIdx = info.optInt("index", 0);
        tv = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK) || getPackageManager().hasSystemFeature("amazon.hardware.fire_tv");
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(mi);
        lowRam = am.isLowRamDevice() || mi.totalMem < 2_200_000_000L;
        prefs = getSharedPreferences("kino", MODE_PRIVATE);

        headers = new HashMap<>();
        String cookie = CookieManager.getInstance().getCookie(base);
        if (cookie != null) headers.put("Cookie", cookie);
        headers.put("X-Kino", "1");

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideBars();
        long now = System.currentTimeMillis();
        JSONObject ld = info.optJSONObject("loader");
        pageKnowsStart = true;
        pressAt = ld != null ? now - Math.max(0, ld.optLong("elapsed", 0)) : now;
        if (ld == null && carryLines != null && info.optBoolean("inPlace")) {
            try { ld = new JSONObject().put("lines", new JSONArray(carryLines)); pressAt = carryPressAt; } catch (Exception ignored) { }
        }
        carryLines = null;
        long budget = info.optLong("startBudget", 120000);
        startDeadline = now + Math.max(30000, budget);
        buildUi();
        if (!live && ld != null) setLines(ld.optJSONArray("lines"));
        if (launchMode) {
            // Player first: the loading screen is up now and the server is asked what to play. Back from here cancels it (one call)
            slog("launch");
            retrySpec = launch.optJSONObject("play2");
            startPlay2("/api/play2", withFrom(retrySpec, launch.optDouble("from", 0)), false);
            return;
        }
        beginMedia();
    }


    // ---------------------------------------------------------------- keys

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        lastInput = System.currentTimeMillis();
        int k = e.getKeyCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
        if (k == KeyEvent.KEYCODE_BACK) {
            // Acts when the button comes back up, not when its pressed. Closing on the press left the release going to
            // the page behind, which took that as a second back and left the title page for Home
            if (down) { if (e.getRepeatCount() == 0) backDown = true; return true; }
            if (backDown && !e.isCanceled()) {
                backDown = false;
                // The spec's table: an open menu closes first, otherwise the player closes straight away (the bar does not hide first, one Back leaves)
                if (menuWrap.getVisibility() == View.VISIBLE) closeMenu();
                else if (card != null && !errorShown) { closeDialog(); if (eng != null) eng.play(); }
                else done();
            }
            return true;
        }
        if (eng == null || card != null) return super.dispatchKeyEvent(e);
        if (loading && !started && !live && menuWrap.getVisibility() != View.VISIBLE) {
            switch (k) {
                case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER:
                case KeyEvent.KEYCODE_DPAD_UP: case KeyEvent.KEYCODE_DPAD_DOWN: case KeyEvent.KEYCODE_DPAD_LEFT: case KeyEvent.KEYCODE_DPAD_RIGHT:
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_MEDIA_PAUSE: case KeyEvent.KEYCODE_MEDIA_PLAY: case KeyEvent.KEYCODE_HEADSETHOOK:
                    return true;
            }
        }
        if (down) {
            switch (k) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                case KeyEvent.KEYCODE_HEADSETHOOK: togglePlay(); showControls(bPlay); return true;
                case KeyEvent.KEYCODE_MEDIA_PLAY: eng.play(); return true;
                case KeyEvent.KEYCODE_MEDIA_PAUSE: eng.pause(); return true;
                case KeyEvent.KEYCODE_CHANNEL_UP:
                case KeyEvent.KEYCODE_PAGE_UP: if (live) { switchChannel(-1); return true; } break;
                case KeyEvent.KEYCODE_CHANNEL_DOWN:
                case KeyEvent.KEYCODE_PAGE_DOWN: if (live) { switchChannel(1); return true; } break;
                case KeyEvent.KEYCODE_MEDIA_NEXT: if (live) { switchChannel(1); return true; } break;
                case KeyEvent.KEYCODE_MEDIA_PREVIOUS: if (live) { switchChannel(-1); return true; } break;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                case KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD: if (live) return true; seekTo(pos() + 10); showControls(line); return true;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                case KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD: if (live) return true; seekTo(Math.max(0, pos() - 10)); showControls(line); return true;
                case KeyEvent.KEYCODE_MEDIA_STOP: done(); return true;
            }
        }
        // Controls that are fading out already count as gone: Select in that quarter second went to whichever button the focus was on (Back, the menu,
        // Close) instead of Play and Pause, and could close the player. Select with the controls gone is always Play and Pause
        boolean shown = controls.getVisibility() == View.VISIBLE && !controlsHiding;
        boolean onPopup = (skip.getVisibility() == View.VISIBLE && skip.isFocused()) || (upNext.getVisibility() == View.VISIBLE && upNext.hasFocus());
        if (!shown && !onPopup && menuWrap.getVisibility() != View.VISIBLE) {
            // Controls hidden: left and right jump with the timeline focused, ok pauses, anything else brings them up
            // Live tv has no timeline to seek on, left and right flick to the previous and next channel and thats the only
            // thing that does (up and down used to as well and left and right tried to focus the hiden timeline which
            // is why the remote acted wierd)
            if (down && live && (k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT)) {
                if (e.getRepeatCount() == 0) switchChannel(k == KeyEvent.KEYCODE_DPAD_LEFT ? -1 : 1);
                return true;
            }
            if (down && (k == KeyEvent.KEYCODE_DPAD_LEFT || k == KeyEvent.KEYCODE_DPAD_RIGHT)) {
                showControls(line);
                line.requestFocus();
                line.onKeyDown(k, e);
                return true;
            }
            if (down && (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER || k == KeyEvent.KEYCODE_NUMPAD_ENTER)) { if (e.getRepeatCount() == 0) { togglePlay(); showControls(bPlay); } return true; }
            if (down && (k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN)) { showControls(bPlay); return true; }
            if (!down && (k == KeyEvent.KEYCODE_DPAD_CENTER || k == KeyEvent.KEYCODE_ENTER || k == KeyEvent.KEYCODE_NUMPAD_ENTER || k == KeyEvent.KEYCODE_DPAD_UP || k == KeyEvent.KEYCODE_DPAD_DOWN)) return true;
        }
        if (shown) bump();
        return super.dispatchKeyEvent(e);
    }


    /** Leaving the app while a video plays shrinks it to picture in picture on phones and tablets (not a TV) */
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (eng != null && eng.playing() && !loading && !errorShown && card == null && !leaving) enterPip();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean in, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(in, cfg);
        inPip = in;
        if (in) {
            // Nothing but the picture in the small window
            closeMenu();
            controls.setVisibility(View.GONE);
            upNext.setVisibility(View.GONE);
            skip.setVisibility(View.GONE);
        }
        slog("pip " + in);
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        lastInput = System.currentTimeMillis();
        return super.dispatchTouchEvent(e);
    }


    @Override
    protected void onResume() {
        super.onResume();
        hideBars();
    }


    @Override
    protected void onStop() {
        super.onStop();
        // Leaving the app pauses it, coming back carries on. Not when VLC is in front, that one is playing it
        if (eng != null && !isFinishing()) { save(); eng.pause(); }
        h.removeCallbacks(tick);
        h.removeCallbacks(saver);
    }


    @Override
    protected void onStart() {
        super.onStart();
        if (eng != null) {
            h.removeCallbacks(tick);
            h.removeCallbacks(saver);
            h.post(tick);
            h.postDelayed(saver, 10000);
        }
    }


    @Override
    protected void onDestroy() {
        play2Run++;
        h.removeCallbacksAndMessages(null);
        stopSession();
        if (eng != null) { eng.release(); eng = null; }
        super.onDestroy();
    }
}
