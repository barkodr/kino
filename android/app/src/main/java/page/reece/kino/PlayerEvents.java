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
 * Kino's player screen, one layer of it: what the engine tells the player: buffering, playing, errors, tracks, and moving on to another source.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerEvents extends PlayerEngine {
    // ---- done by the layers above
    abstract void releaseForResolve();
    abstract void done();
    abstract void done(String error);
    abstract JSONObject currentSpec();
    abstract void startPlay2(final String path, final JSONObject body, final boolean recreateWhenReady);
    abstract void retuneLive();



    /** The start failed for good before the picture was ever up: the player's own box with Try Again, Report Error and Back, never a silent close */
    void startFailed(String why) {
        if (leaving) return;
        if (started || live || play2Id == null) { showError("This video won't play in the " + (eng != null && eng.name().equals("android") ? "Android" : "Kino") + " player (" + why + ")"); return; }
        slog("start_failed " + why);
        double at = eng != null ? pos() : info.optDouble("start", 0);
        releaseForResolve();
        showStartFailed("The player couldn't start it (" + why + ")", true, at);
    }


    // ---- what the engine tells us

    // The engine can still send something after it was let go (moving on to the next episode, Back, closing), with eng already null that
    // crashed the whole app (onTracks asked a null engine for its audio tracks, seen on the Google TV emulator after Back on the next episode)
    boolean gone() { return eng == null || leaving || isFinishing(); }


    @Override
    public void onBuffering(boolean b) {
        if (gone()) return;
        // A stall once it is playing shows the ring after half a second (a short one is not worth a flash)
        h.removeCallbacks(showSpin);
        if (b && !loading) h.postDelayed(showSpin, 500);
        else if (bufSpin != null) bufSpin.setVisibility(View.GONE);
        // A live channel stuck loading for 20 seconds gets tuned in again by its self, it nearly allways just needs that
        if (live) {
            h.removeCallbacks(liveStall);
            if (b) h.postDelayed(liveStall, 20000);
        }
        if (b && loading && started) note("buffering");
        long now = System.currentTimeMillis();
        if (b && bufStart == 0) bufStart = now;
        else if (!b && bufStart > 0) {
            // Stalls after a seek dont count, jumping somewhere always has to load a bit
            if (!loading && now - lastSeekAt > 10000 && now - bufStart >= 1200) stalls.add(new long[]{now, now - bufStart});
            bufStart = 0;
        }
    }


    @Override
    public void onPlaying(boolean p) {
        if (gone()) return;
        bPlay.setImageResource(p ? R.drawable.ic_pause : R.drawable.ic_play);
        bPlay.setContentDescription(p ? "Pause" : "Play");
        if (p) {
            hlsRetries = 0; loaded(); bump(); h.removeCallbacks(showSpin); if (bufSpin != null) bufSpin.setVisibility(View.GONE);
            if (!gotFrame && !live) { h.removeCallbacks(noPicture); h.postDelayed(noPicture, 4000); }
        }
        else { save(); showControls(null); }
    }


    @Override
    public void onEnded() {
        if (gone()) return;
        if (hls && pos() < dur() - 30) return;
        ended = true;
        done();
    }


    /** An online source (not the library) and theres another one to try */
    boolean sourceCanMoveOn() {
        return info.optBoolean("isStream") && info.optBoolean("moreSources");
    }


    /** This source broke: the server gets the next one ready (or says there is none) and the player carries on from here */
    void sourceFailed(String msg) { sourceFailed(msg, pos()); }


    void sourceFailed(String msg, double at) {
        if (leaving || resolving) return;
        if (play2Id == null || live) { showError("This video won't play in the " + (eng != null && eng.name().equals("android") ? "Android" : "Kino") + " player (" + msg + ")"); return; }
        slog("source_failed " + msg);
        hev("source_failed", msg);
        if (!loading && at > 0) postProgress(at, dur());
        retrySpec = currentSpec();
        releaseForResolve();
        showLoader();
        try {
            startPlay2("/api/play2/" + play2Id + "/source-failed", new JSONObject().put("fid", fid).put("pos", at).put("why", msg), true);
        } catch (Exception e) { showStartFailed(message(e), true, at); }
    }


    @Override
    public void onError(String msg, boolean codec) {
        if (gone()) return;
        // The file being replaced by a converted stream that is on its way can still report an error, that is not news
        if (hlsPending && !live) return;
        if (live) {
            // Most errors on a live channel are blips (the player fell behind the window after a stall or a pause, one peice
            // didnt load) so it quietly tunes in again a few times first, only when it keeps happening does the channel get
            // called broken, before it said so on the first one and marked the channel bad for everyone
            long now = System.currentTimeMillis();
            if (now - liveErrAt > 60000) liveErrs = 0;
            liveErrAt = now;
            if (++liveErrs <= 4) {
                h.removeCallbacks(liveStall);
                final String again = fid;
                h.postDelayed(() -> { if (live && !leaving && eng != null && !errorShown && again.equals(fid)) retuneLive(); }, 600L * liveErrs);
                return;
            }
            liveErrs = 0;
            // A channel thats down: try the next one or go back, nothing else to switch to
            errorShown = true;
            loading = false;
            loadLayer.setVisibility(View.GONE);
            // The Kino player gave up, so the page's own player (the one a computer uses) takes the channel over by itself, like a film
            // that won't play does. The server is asked what went wrong first so the page can say
            final String failed = fid, playerSaid = msg;
            new Thread(() -> {
                String why = "";
                try { why = new JSONObject(get("/api/live/" + failed + "/why")).optString("why"); } catch (Exception ignored) { }
                final String text = (why.isEmpty() ? "" : why + " ") + "(" + playerSaid + ")";
                runOnUiThread(() -> { if (!leaving && errorShown) done(text); });
            }).start();
            return;
        }
        double at = pos();
        boolean exo = eng.name().equals("exo");
        // Direct links from addons that fail are nearly always a broken source, not the player, so the next one gets tried.
        // TorBox copies go through Kino, those get the converted stream first in case its the format
        // A source that was playing fine and then errors (nearly always right after a seek) gets another go from the same
        // spot before anything else, it used to jump straight to the next source and say this one was broken
        // A decoder that can't take the file (or a container it can't read) fails the same way every time: opening it again from the same spot only
        // gave "Reconnecting" and another long buffering (the Android player did that twice before its error). It goes to the converted picture
        if (codec && !vtTried && canConvert()) { plog("decode_error", msg); noPictureNow(msg); return; }
        if (playedAt > 0 && sameRetries < 2 && !codec) {
            sameRetries++;
            relaunchLoading("Reconnecting");
            if (hls) startHls(at); else startEngine(eng.name(), at);
            return;
        }
        if (sourceCanMoveOn() && (!info.optBoolean("torbox") || triedHls)) { sourceFailed(msg); return; }
        // Direct play didnt work, the converted stream nearly always does
        if (exo && !hls && !triedHls && canConvert()) { relaunchLoading("This TV can't play the file as it is"); startHls(at); return; }
        // The converted stream stops on the server after a while paused, it just gets started again from where it was
        if (exo && hls && hlsRetries++ < 2) { relaunchLoading("Reconnecting"); startHls(at); return; }
        if (!started && !live) { startFailed(msg); return; }
        showError("This video won't play in the " + (exo ? "Kino" : "Android") + " player (" + msg + ")");
    }


    @Override
    public void onTracks() {
        if (gone()) return;
        // A channel whose sound this TV cant play (ac3 or eac3 on a lot of sticks) plays the picture with no sound. The server repackages it with
        // aac sound, once. (A film is converted in a different way, that doesnt work for a channel and used to end in the error box)
        if (live) {
            if (eng instanceof ExoEngine && !liveTc && ((ExoEngine) eng).noPlayableAudio()) {
                liveTc = true;
                relaunchLoading("Fixing the sound for this channel");
                retuneLive();
            }
            return;
        }
        // The file has a picture this device has no decoder for: exoplayer would play the sound alone over black. Straight to the converted picture
        // (or the next source), no waiting for the no picture check
        if (eng instanceof ExoEngine && !vtTried && !gotFrame) {
            String vp = ((ExoEngine) eng).videoProblem();
            if (vp != null) { noPictureNow(vp); return; }
        }
        boolean canConvert = canConvert();
        if (eng instanceof ExoEngine && !hls && !triedHls && ((ExoEngine) eng).noPlayableAudio() && !canConvert && sourceCanMoveOn()) {
            sourceFailed("no sound this TV can play");
            return;
        }
        if (eng instanceof ExoEngine && !hls && !triedHls && canConvert && ((ExoEngine) eng).noPlayableAudio()) {
            relaunchLoading("This TV can't play the sound in this file");
            startHls(pos());
            return;
        }
        if (audioPicked || hls) return;
        audioPicked = true;
        // The page already worked out which audio track to use (by language tag or by name), that one is picked here
        int want = info.optInt("audioN", -1);
        if (want >= 0 && info.optBoolean("audioChosen")) {
            List<Engine.Track> a = eng.audio();
            if (want < a.size() && a.get(want).supported) eng.pickAudio(a.get(want).id);
        }
        for (Engine.Track t : eng.audio()) if (t.selected) { note(t.label); break; }
    }


    @Override
    public void onBandwidth(long bps) {
        if (bps > 0) lastData = System.currentTimeMillis();
        if (loading && bps > 0) {
            // What is really going on: the speed, and how much is ready to play (it starts at 2.5 s ready)
            double ready = eng == null ? 0 : Math.max(0, eng.buffered() - eng.pos()) / 1000.0;
            String mode = hls ? ("transcode".equals(decision) ? "Converted  ·  " : "") : "Direct play  ·  ";
            note((started ? "" : mode) + String.format(Locale.ROOT, "%.1f Mbps", bps / 1e6) + (ready >= 0.5 ? String.format(Locale.ROOT, "  ·  %.0f s ready", ready) : ""));
        }
    }


    @Override
    public void onText(String t) {
        if (t == null || t.trim().isEmpty()) subText.setVisibility(View.GONE);
        else { subText.setText(t.trim()); subText.setVisibility(View.VISIBLE); }
    }


    void moveOn(String why, double at, boolean fake) { sourceFailed(why, at); }
}
