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
import android.widget.SeekBar;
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
 * Kino's player screen, one layer of it: the control bar, timeline, Up Next, Skip Intro and the position/save ticks.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerControls extends PlayerLoader {
    // ---- done by the layers above
    abstract void skipIntro();
    abstract void buildUpNext();
    abstract void closeMenu();
    abstract void done();
    abstract void done(String error);
    abstract void copyLink();
    abstract void openMenu(String which);
    abstract void switchChannel(int d);
    abstract void startHls(double at);
    abstract void startHls(double at, boolean vt);
    abstract void checkStall(double p);
    abstract void checkFake(double d);
    abstract void checkIntro(double p);
    abstract void checkUpNext(double p, double d);
    abstract void askStill();

   // the ring in the middle while a picture that was playing stops to load, like the web player has
    final Runnable showSpin = () -> { if (bufSpin != null && !loading) bufSpin.setVisibility(View.VISIBLE); };


    void buildUi() {
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        video = new FrameLayout(this);
        root.addView(video, match());

        // Subtitles for the backup player, exoplayer draws its own
        subText = text(22, Color.WHITE, true);
        subText.setGravity(Gravity.CENTER);
        subText.setShadowLayer(dp(2), 0, dp(1), 0xCC000000);
        subText.setBackground(rounded(0x8C000000, dp(6)));
        subText.setPadding(dp(10), dp(3), dp(10), dp(3));
        subText.setVisibility(View.GONE);
        FrameLayout.LayoutParams stl = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        stl.bottomMargin = dp(48);
        root.addView(subText, stl);

        buildControls();
        buildLoading();

        // Skip intro, bottom right
        skip = pill("Skip Intro", true);
        skip.setVisibility(View.GONE);
        skip.setOnClickListener(v -> skipIntro());
        FrameLayout.LayoutParams sl = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        sl.setMargins(0, 0, safeX(), safeY() + dp(130));
        root.addView(skip, sl);
        skip.setTranslationY(dp(130));  // the controls start hidden, so it sits at the bottom corner and only rides up above them when they show

        buildUpNext();

        // Menus open above the buttons on the right
        menuWrap = new FrameLayout(this);
        menuWrap.setVisibility(View.GONE);
        menuWrap.setOnClickListener(v -> closeMenu());
        menuWrap.setSoundEffectsEnabled(false);
        root.addView(menuWrap, match());

        toastView = text(15, Color.WHITE, true);
        toastView.setBackground(rounded(0xE61C1C1E, dp(22)));
        toastView.setPadding(dp(18), dp(10), dp(18), dp(10));
        toastView.setVisibility(View.GONE);
        FrameLayout.LayoutParams tl = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        tl.topMargin = dp(28);
        root.addView(toastView, tl);

        setContentView(root);
    }


    void buildControls() {
        controls = new FrameLayout(this);
        controls.setAlpha(0f);
        controls.setVisibility(View.GONE);
        root.addView(controls, match());

        // Top: logo or title, and the episode underneath, on a fade
        LinearLayout top = new LinearLayout(this);
        top.setOrientation(LinearLayout.HORIZONTAL);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(safeX(), safeY() + dp(4), safeX(), dp(60));
        top.setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{0xB3000000, 0x00000000}));
        if (!tv) {
            bClose = new RoundButton(R.drawable.ic_close, 44, "Close");
            bClose.setBackground(rounded(0x993C3C40, dp(22)));
            bClose.setOnClickListener(v -> done());
            top.addView(bClose);
            View gap = new View(this);
            top.addView(gap, new LinearLayout.LayoutParams(dp(16), 1));
        }
        // Live tv: the channel logo sits to the left of its name and what is on now (like the web player), the name stays centred
        // with the logo when nothing is known about what is on. A film or episode shows its logo instead of the name, stacked
        LinearLayout names = new LinearLayout(this);
        names.setOrientation(live ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        if (live) names.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout col = names;
        logo = new ImageView(this);
        logo.setAdjustViewBounds(true);
        logo.setMaxHeight(dp(live ? 48 : 64));
        logo.setMaxWidth(dp(live ? 130 : 300));
        logo.setScaleType(live ? ImageView.ScaleType.FIT_CENTER : ImageView.ScaleType.FIT_START);
        logo.setVisibility(View.GONE);
        LinearLayout.LayoutParams lgp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        if (live) lgp.rightMargin = dp(14);
        names.addView(logo, lgp);
        if (live) {
            col = new LinearLayout(this);
            col.setOrientation(LinearLayout.VERTICAL);
            col.setGravity(Gravity.CENTER_VERTICAL);
            names.addView(col, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        }
        title = text(22, Color.WHITE, true);
        title.setText(info.optString("title"));
        title.setMaxLines(1);
        title.setEllipsize(TextUtils.TruncateAt.END);
        col.addView(title);
        sub = text(15, 0xB3FFFFFF, false);
        sub.setText(info.optString("sub"));
        sub.setPadding(0, dp(live ? 2 : 6), 0, 0);
        sub.setMaxLines(1);
        sub.setEllipsize(TextUtils.TruncateAt.END);
        sub.setVisibility(info.optString("sub").isEmpty() ? View.GONE : View.VISIBLE);
        col.addView(sub);
        top.addView(names, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (live) {
            // Same red chip as the Live one on a favourites card, on the right of the top bar
            TextView chip = text(12, Color.WHITE, true);
            chip.setText("LIVE");
            chip.setLetterSpacing(0.06f);
            chip.setBackground(rounded(0xFFE5383B, dp(6)));
            chip.setPadding(dp(10), dp(5), dp(10), dp(5));
            top.addView(chip, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        }
        controls.addView(top, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP));

        // Bottom: timeline with the times, then the buttons
        LinearLayout bottom = new LinearLayout(this);
        bottom.setOrientation(LinearLayout.VERTICAL);
        bottom.setPadding(safeX(), dp(70), safeX(), safeY());
        bottom.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, new int[]{0xC7000000, 0x59000000, 0x00000000}));

        FrameLayout tipRow = new FrameLayout(this);
        tTip = text(13, Color.WHITE, true);
        tTip.setBackground(rounded(0xE61E1E20, dp(6)));
        tTip.setPadding(dp(8), dp(4), dp(8), dp(4));
        tTip.setVisibility(View.INVISIBLE);
        tipRow.addView(tTip, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        bottom.addView(tipRow);

        LinearLayout tlRow = new LinearLayout(this);
        tlRow.setGravity(Gravity.CENTER_VERTICAL);
        tNow = text(tv ? 19 : 13, 0xB8FFFFFF, false);
        tNow.setMinWidth(dp(tv ? 76 : 52));
        tLeft = text(tv ? 19 : 13, 0xB8FFFFFF, false);
        tLeft.setMinWidth(dp(tv ? 76 : 52));
        tLeft.setGravity(Gravity.END);
        line = new Timeline(this);
        line.setCallback(new Timeline.Callback() {
            @Override public void onPreview(long ms) { showTip(ms); bump(); }
            @Override public void onSeek(long ms) { tTip.setVisibility(View.INVISIBLE); seekTo(ms / 1000.0); }
        });
        tlRow.addView(tNow);
        tlRow.addView(line, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        tlRow.addView(tLeft);
        bottom.addView(tlRow);

        FrameLayout row = new FrameLayout(this);
        LinearLayout mid = new LinearLayout(this);
        mid.setGravity(Gravity.CENTER);
        bBack = new RoundButton(R.drawable.ic_back10, 48, "Back 10 seconds");
        bPlay = new RoundButton(R.drawable.ic_pause, 62, "Pause");
        bFwd = new RoundButton(R.drawable.ic_fwd10, 48, "Forward 10 seconds");
        mid.addView(bBack);
        mid.addView(space(14));
        mid.addView(bPlay);
        mid.addView(space(14));
        mid.addView(bFwd);
        row.addView(mid, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        LinearLayout right = new LinearLayout(this);
        right.setGravity(Gravity.CENTER_VERTICAL);
        bIntro = new RoundButton(R.drawable.ic_flag, 46, "Mark Intro");
        bSubs = new RoundButton(R.drawable.ic_cc, 46, "Subtitles");
        bAudio = new RoundButton(R.drawable.ic_audio, 46, "Audio");
        bSpeed = new RoundButton(R.drawable.ic_speed, 46, "Playback Speed");
        bSources = new RoundButton(R.drawable.ic_sources, 46, "Sources");
        bPlayer = new RoundButton(R.drawable.ic_player, 46, "Player");
        bLink = new RoundButton(R.drawable.ic_link, 46, "Copy link for VLC");
        bPip = new RoundButton(R.drawable.ic_pip, 46, "Picture in Picture");
        for (View v : new View[]{bIntro, bSubs, bAudio, bSpeed, bSources, bPlayer, bLink, bPip}) { right.addView(v); right.addView(space(6)); }
        // Mute and the volume slider, left, on phones and tablets (a TV has the remote's volume keys)
        if (!tv && !live) {
            LinearLayout left = new LinearLayout(this);
            left.setGravity(Gravity.CENTER_VERTICAL);
            bMute = new RoundButton(R.drawable.ic_vol, 46, "Mute");
            SeekBar vol = new SeekBar(this);
            left.addView(bMute);
            left.addView(vol, VolumeControl.sliderParams(dp(110)));
            volume = new VolumeControl(this, vol, muted -> {
                bMute.setImageResource(muted ? R.drawable.ic_mute : R.drawable.ic_vol);
                VolumeControl.describe(bMute, muted);
            });
            bMute.setOnClickListener(v -> { volume.toggleMute(); bump(); });
            vol.setOnTouchListener((v, e) -> { bump(); return false; });
            row.addView(left, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.START | Gravity.CENTER_VERTICAL));
        }
        row.addView(right, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.CENTER_VERTICAL));
        LinearLayout.LayoutParams rl = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rl.topMargin = dp(8);
        bottom.addView(row, rl);
        controls.addView(bottom, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        bPlay.setOnClickListener(v -> togglePlay());
        bBack.setOnClickListener(v -> { if (live) switchChannel(-1); else seekTo(Math.max(0, pos() - 10)); bump(); });
        bFwd.setOnClickListener(v -> { if (live) switchChannel(1); else seekTo(pos() + 10); bump(); });
        if (live) {
            // The same controls as the web player has for live: previous and next channel, play and pause. No subtitles or audio tracks (the
            // server sends one stream with neither), no speed, and the player menu is not for live (it only plays in the Kino player)
            bSubs.setVisibility(View.GONE);
            bAudio.setVisibility(View.GONE);
            bSpeed.setVisibility(View.GONE);
            bPlayer.setVisibility(View.GONE);
            bIntro.setVisibility(View.GONE);
            bSources.setVisibility(View.GONE);
            bLink.setVisibility(View.GONE);
            bPip.setVisibility(View.GONE);
            tlRow.setVisibility(View.GONE);
            bBack.setImageResource(R.drawable.ic_chev_l);
            bBack.setContentDescription("Previous channel");
            bFwd.setImageResource(R.drawable.ic_chev_r);
            bFwd.setContentDescription("Next channel");
        }
        bSubs.setOnClickListener(v -> openMenu("subs"));
        bAudio.setOnClickListener(v -> openMenu("audio"));
        bSpeed.setOnClickListener(v -> openMenu("speed"));
        bPlayer.setOnClickListener(v -> openMenu("player"));
        bSources.setOnClickListener(v -> openMenu("sources"));
        bIntro.setOnClickListener(v -> openMenu("intro"));
        bLink.setOnClickListener(v -> copyLink());
        bPip.setOnClickListener(v -> enterPip());
        refreshButtons();

        // Up from the buttons goes to the timeline, down from the timeline goes to play
        line.setNextFocusDownId(View.generateViewId());
        bPlay.setId(View.generateViewId());
        line.setId(View.generateViewId());
        line.setNextFocusDownId(bPlay.getId());
        for (View v : new View[]{bBack, bPlay, bFwd, bIntro, bSubs, bAudio, bSpeed, bSources, bPlayer, bLink, bPip}) v.setNextFocusUpId(line.getId());

        // A tap on the video shows or hides the controls on phones
        video.setOnClickListener(v -> { if (controls.getVisibility() == View.VISIBLE) hideControls(); else showControls(bPlay); });
        controls.setOnClickListener(v -> hideControls());
        video.setSoundEffectsEnabled(false);
        controls.setSoundEffectsEnabled(false);
    }


    // ---------------------------------------------------------------- position, controls

    /** Picture in picture is for phones and tablets that have it (not a TV, not a live channel that is not playing) */
    boolean canPip() {
        return !tv && android.os.Build.VERSION.SDK_INT >= 26 && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    /** The video in a small window over the other apps, like the web player's button */
    void enterPip() {
        if (!canPip()) return;
        hideControls();
        try {
            enterPictureInPictureMode(new android.app.PictureInPictureParams.Builder().setAspectRatio(new android.util.Rational(16, 9)).build());
        } catch (IllegalStateException e) {
            toast("Picture in picture isn't available right now");
        }
    }

    double pos() { return eng == null ? 0 : (hls ? offset : 0) + eng.pos() / 1000.0; }


    double dur() {
        double d = info.optDouble("duration", 0);
        if (d > 0) return d;
        return eng == null ? 0 : eng.dur() / 1000.0;
    }


    void seekTo(double t) {
        if (eng == null) return;
        lastSeekAt = System.currentTimeMillis();
        t = Math.max(0, Math.min(t, dur() > 0 ? dur() - 1 : t));
        if (!hls) { eng.seek((long) (t * 1000)); return; }
        double rel = t - offset;
        long have = eng.dur();
        if (rel >= 0 && have > 0 && rel * 1000 < have - 2000) eng.seek((long) (rel * 1000));
        else { relaunchLoading("Jumping to " + clock(t)); startHls(t); }
    }


    void togglePlay() {
        if (eng.playing()) eng.pause(); else eng.play();
        bump();
    }


    void showTip(long ms) {
        tTip.setText(clock(ms / 1000.0));
        tTip.setVisibility(View.VISIBLE);
        double d = dur();
        float frac = d > 0 ? (float) (ms / 1000.0 / d) : 0;
        float x = line.getLeft() + dp(9) + (line.getWidth() - dp(18)) * frac - tTip.getWidth() / 2f;
        tTip.setTranslationX(Math.max(0, x));
    }


    final Runnable hideLater = this::hideControls;


    /** Keeps the controls up for another 4 seconds */
    void bump() {
        h.removeCallbacks(hideLater);
        if (controls.getVisibility() == View.VISIBLE && eng != null && eng.playing()) h.postDelayed(hideLater, 4000);
    }


    void showControls(View focus) {
        // Still fading out counts as hidden. hideControls() used to leave the focus on the first button of the row (root.requestFocus() hands it to
        // the first thing that can take it, the left channel arrow on live), and since that button is in the controls the focus was never moved to Play
        boolean was = controls.getVisibility() != View.VISIBLE || controlsHiding;
        controlsHiding = false;
        if (was) {
            controls.animate().cancel();
            controls.setVisibility(View.VISIBLE);
            controls.animate().alpha(1f).setDuration(220).start();
            eng.subsRaised(true);
            subText.animate().translationY(-dp(130)).setDuration(220).start();
            skip.animate().translationY(0).setDuration(220).start();
            upNext.animate().translationY(0).setDuration(220).start();
        }
        // Controls that come up on their own (a pause, a stall) put the remote on Play, not on whichever button is first in the row
        if (focus == null) focus = bPlay;
        if (was || getCurrentFocus() == null || !isInControls(getCurrentFocus())) focus.requestFocus();
        bump();
    }


    void hideControls() {
        if (menuWrap.getVisibility() == View.VISIBLE || line.scrubbing() || errorShown) return;
        if (eng != null && !eng.playing()) return;
        controlsHiding = true;
        controls.animate().alpha(0f).setDuration(260).withEndAction(() -> { controlsHiding = false; controls.setVisibility(View.GONE); }).start();
        eng.subsRaised(false);
        subText.animate().translationY(0).setDuration(260).start();
        // Skip Intro and Up Next drop back to the bottom corner when the controls go, like the web player does
        skip.animate().translationY(dp(130)).setDuration(260).start();
        upNext.animate().translationY(dp(130)).setDuration(260).start();
        if (skip.getVisibility() == View.VISIBLE) skip.requestFocus();
        else if (upNext.getVisibility() == View.VISIBLE) upNext.getChildAt(1).requestFocus();
        else root.requestFocus();
    }


    boolean isInControls(View v) {
        for (View p = v; p != null; p = p.getParent() instanceof View ? (View) p.getParent() : null) if (p == controls) return true;
        return false;
    }

    final Runnable tick = new Runnable() {
        @Override public void run() {
            if (eng != null) {
                double p = pos(), d = dur();
                if (!line.scrubbing()) line.set((long) (p * 1000), (long) (d * 1000), (long) (((hls ? offset * 1000 : 0)) + eng.buffered()));
                double shown = line.shown() / 1000.0;
                tNow.setText(clock(shown));
                tLeft.setText("-" + clock(Math.max(0, d - shown)));
                if (subs != null) subs.tick();
                checkIntro(p);
                checkUpNext(p, d);
                checkFake(d);
                checkStall(p);
                if (loading && !live && ++drawTick % 2 == 0) drawLines(false);
                int mins = info.optInt("stillMins", 0);
                if (mins > 0 && card == null && eng.playing() && System.currentTimeMillis() - lastInput > mins * 60000L) askStill();
            }
            h.postDelayed(this, 250);
        }
    };


    /** Which buttons the bar shows for this video: Mark Intro (the admin, a Library episode, not on a TV), Sources (an online source with others), the link for VLC (not on a TV) */
    void refreshButtons() {
        if (live || bSources == null) return;
        bIntro.setVisibility(!tv && info.optBoolean("isAdmin") && info.has("season") && !info.optBoolean("isStream") ? View.VISIBLE : View.GONE);
        JSONArray srcs = info.optJSONArray("sources");
        bSources.setVisibility(info.optBoolean("isStream") && srcs != null && srcs.length() > 1 ? View.VISIBLE : View.GONE);
        bLink.setVisibility(tv || fid == null || fid.isEmpty() ? View.GONE : View.VISIBLE);
        bPip.setVisibility(canPip() ? View.VISIBLE : View.GONE);
    }


    // ---------------------------------------------------------------- saving and leaving

    final Runnable saver = new Runnable() {
        @Override public void run() {
            if (eng != null && eng.playing()) save();
            h.postDelayed(this, 10000);
        }
    };


    void save() {
        if (eng == null || loading || live) return;
        postProgress(pos(), dur());
    }


    void postProgress(double p, double d) {
        if (d <= 0) return;
        String body = "{\"file_id\":" + JSONObject.quote(fid) + ",\"pos\":" + p + ",\"dur\":" + d + "}";
        new Thread(() -> { try { post("/api/progress", body); } catch (Exception ignored) { } }).start();
    }
}
