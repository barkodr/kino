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
 * Kino's player screen, one layer of it: the player's state: every field, the constants and the small view classes.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerState extends Activity implements Engine.Listener {
    // ---- done by the layers above
    abstract android.graphics.drawable.Drawable focusRing(int fill, boolean oval, float radius);
    abstract int dp(float v);
    abstract public void onError(String msg, boolean codec);
    abstract void startFailed(String why);
    abstract void slog(String what);
    abstract void noPictureNow(String why);
    abstract void loaded();
    abstract void plog(String kind, String why);
    abstract boolean gone();
    abstract void retuneLive();

    static final String EXTRA = "info";

    static final int EXTERNAL = 51;


    JSONObject info;

    String base, ua, fid;

    Map<String, String> headers;

    boolean tv, lowRam;

    final Handler h = new Handler(Looper.getMainLooper());

    SharedPreferences prefs;


    // playback state
    Engine eng;

    boolean liveTc, controlsHiding;

    boolean hls, triedHls, ended, introSkipped, audioPicked, errorShown, leaving, loading = true;

    double offset;
        // where the server's converted stream starts in the film, seconds
    String sid;
           // the server's converting session
    int hlsRetries;

    float speed = 1f;

    long lastInput = System.currentTimeMillis();


    // views
    FrameLayout root, video, controls, loadLayer, menuWrap;

    LinearLayout menu, stats, upNext, card;

    /** One answer of the server (the code, the text), for calls where 202 and 4xx are answers and not failures */
    static final class Resp {
        final int code;
        final String body;

        Resp(int code, String body) {
            this.code = code;
            this.body = body;
        }
    }

    String openMenuName;                           // which menu is open ("subs", "audio"...), null when none
    String refocusTag;                             // the row a menu puts the focus back on after it redraws itself (the delay buttons, a look)
    RoundButton bPip, bMute;                       // picture in picture and mute (phones and tablets)
    VolumeControl volume;                          // the media volume slider and mute, on phones and tablets
    boolean inPip;                                 // the player is in the small picture in picture window
    SubtitleController subs;                       // the subtitles of this video (list, delay, looks, drawing)
    final ErrorLimiter reports = new ErrorLimiter();   // which automatic error reports are sent
    boolean autoErrors = true;                     // the profile's Send Error Reports Automatically
    TextView title, sub, tNow, tLeft, tTip, subText, toastView, unLeft, plName;

    ImageView logo, plLogo, plBg;

    Timeline line;

    RoundButton bPlay, bBack, bFwd, bSubs, bAudio, bSpeed, bPlayer, bClose, bIntro, bSources, bLink;

    ProgressBar bufSpin;

    TextView skip;

    View focusBeforeMenu;

    ObjectAnimator pulse;

    final List<Line> statLines = new ArrayList<>();

    // The loading screen is the page's one carried on (see onCreate): the same three steps, Finding, Getting the file ready, Starting, each with its
    // seconds, details as a note on the line. pressAt is when OK was pressed on the page, the seconds and the 15 second hint count from there
    long pressAt;

    TextView hintView;

    boolean started;
        // the picture has been up once, from then on a loading screen is a new one (a seek, a reconnect)
    boolean pageKnowsStart;
  // the page is 5.3 or newer: it shows a failed start itself, so a start that fails closes with the reason
    long startDeadline;
      // when the start budget the page handed over runs out
    static final String START_TAG = "KinoStart";

    static final String STARTING = "Starting";

    // A next episode (or the next source) keeps its loading screen lines across recreate(), the new screen opens with them
    static String carryLines;

    static long carryPressAt;


    /** One line of the loading screen */
    final class Line {
        final TextView v;
        String text, note = "";
        long from, until;   // until is 0 while it is the step still going
        Line(TextView v, String text, long from) { this.v = v; this.text = text; this.from = from; }
    }

    int upNextLeft = -1;

    boolean upNextShown;


    // The server's play call (/api/play2) does the start: the sources, the one picked, its file got ready, the next source when one breaks and the next
    // episode. This screen asks for it by itself (the page only says what to play), shows its steps on the loading screen and starts what comes back.
    // The first start is applied in place, a next episode or another source starts this screen again with the new info (recreate): nextJson is what
    // it starts again with and madeFrom the one it was started again from (so a restore by android plays that, not the first episode again)
    String nextJson, madeFrom, play2Id;

    JSONObject launch, retrySpec;

    boolean wantNext, resolving, chaining, launchMode;

    volatile int play2Run;

    int play2Shown;


    /**
     * The focus look of every button in the player, the same as the web player's :focus-visible (a 3 dp ring in the page's blue with a gap inside it): the ring
     * sits on the button's edge, a 2 dp gap, then the filled button. The fill changes too (white), so a focused button is unmistakable on primary and secondary
     * alike (a focused white primary pill used to look like an unfocused one). oval: the round icon buttons, else a rounded rectangle of this radius
     */
    static final int FOCUS_RING = 0xFF0A84FF;


    static GradientDrawable rounded(int color, float radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radius);
        return g;
    }


    /** The round icon buttons. Focused on a tv they go white with a dark icon, like the web player's tv mode */
    class RoundButton extends ImageView {
        private String badge;
        private final android.graphics.Paint badgePaint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);

        /** A short text in the corner (null clears it): the playback rate on the speed button */
        void setBadge(String text) {
            badge = text;
            invalidate();
        }

        @Override
        protected void onDraw(android.graphics.Canvas c) {
            super.onDraw(c);
            if (badge == null || badge.isEmpty()) return;
            float r = getWidth() * 0.2f;
            badgePaint.setColor(FOCUS_RING);
            c.drawCircle(getWidth() - r - dp(1), r + dp(1), r + dp(2), badgePaint);
            badgePaint.setColor(Color.WHITE);
            badgePaint.setTextAlign(android.graphics.Paint.Align.CENTER);
            badgePaint.setTextSize(r * 1.1f);
            badgePaint.setFakeBoldText(true);
            c.drawText(badge, getWidth() - r - dp(1), r + dp(1) + r * 0.38f, badgePaint);
        }

        RoundButton(int icon, int sizeDp, String label) {
            super(PlayerState.this);
            setImageResource(icon);
            setScaleType(ScaleType.CENTER_INSIDE);
            int pad = dp(sizeDp * 0.24f);
            setPadding(pad, pad, pad, pad);
            StateListDrawable bg = new StateListDrawable();
            android.graphics.drawable.Drawable on = focusRing(Color.WHITE, true, 0);
            GradientDrawable press = new GradientDrawable(); press.setShape(GradientDrawable.OVAL); press.setColor(0x66FFFFFF);
            GradientDrawable off = new GradientDrawable(); off.setShape(GradientDrawable.OVAL); off.setColor(0x00000000);
            bg.addState(new int[]{android.R.attr.state_focused}, on);
            bg.addState(new int[]{android.R.attr.state_pressed}, press);
            bg.addState(new int[]{}, off);
            setBackground(bg);
            setImageTintList(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{Color.BLACK, Color.WHITE}));
            setFocusable(true);
            setClickable(true);
            setSoundEffectsEnabled(false);  // Kino plays its own sounds (or none), not Android's click on every press
            setContentDescription(label);
            setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp)));
            // Focus shows as the white circle, no growing: a grown button got cut off by the row it sits in
        }
    }


    static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }


    // The logo of the title or channel, for the top left and the loading screen. Without one (or if it cant load) the name
    // stays. The token is so a slow logo from the channel you just left cant land on the one youre on now
    int logoTok;


    interface Got { void on(Bitmap b); }


    String lastLogged = "";

    final java.util.ArrayList<String> recent = new java.util.ArrayList<>();


    // The start watch. It used to give up 20 seconds after the player asked (40 for the converted stream), while the server itself waits up to 25 s
    // for a debrid source's first answer and TorBox can take a minute: a start that was nearly there was thrown away. Now only a start that has gone
    // quiet counts as stuck: 35 seconds with no bytes coming in (any data, a bigger buffer, resets it), then it is an error like before (the
    // converted stream, the next source). And the whole start has the budget the page handed over (what is left of its two minutes, 90 s from a
    // page that doesnt send one), past that it ends with a reason, never a silent close
    static final long QUIET_MS = 35000;

    long stallStart, lastData, lastBuffered;

    final Runnable startStall = new Runnable() {
        @Override public void run() {
            if (leaving || errorShown || live || !loading || eng == null) return;
            long now = System.currentTimeMillis();
            long b = eng.buffered();
            if (b > lastBuffered) { lastBuffered = b; lastData = now; }
            if (now > startDeadline) { slog("budget over"); startFailed("it took too long to start"); return; }
            if (now - Math.max(stallStart, lastData) > QUIET_MS) { slog("quiet for 35 s"); onError("it took too long to start", false); return; }
            h.postDelayed(this, 2000);
        }
    };


    ImageView unThumb;

    TextView unName;

    int chOverride;


    // Sound but no picture: the file's video is one this device can't decode (HEVC 10 bit, Dolby Vision 5, AV1 on an older TV...). Exoplayer then
    // plays the sound alone over black and says nothing, and some decoders take a video they can't really show and play the sound over one frozen
    // frame. Four seconds after it started playing with no frame drawn, Kino switches to a stream the server converts to plain H.264 (vt), once,
    // with one line on the loading screen. When it can't convert (an addon source on a server from before 5.4) the next source, or the reason
    boolean gotFrame, vtTried;

    String decision = "direct", decisionWhy = "";

    long engineOpenAt, firstFrameAt;

    static final String SWITCHING = "Switching to a compatible stream";

    final Runnable noPicture = () -> {
        if (this.leaving || this.errorShown || this.live || this.loading || gotFrame || this.eng == null || !this.eng.playing()) return;
        noPictureNow("no picture after 4 s");
    };


    static String rel(String p) {
        return p != null && p.startsWith("/") ? p : "/";
    }


    // Asks the server for a converted stream from a point in the film, its ready once the first bit is made
    int hlsSeq;

    boolean hlsPending;


    static boolean hasDecoder(String mime) {
        try {
            for (MediaCodecInfo c : new MediaCodecList(MediaCodecList.ALL_CODECS).getCodecInfos()) {
                if (c.isEncoder()) continue;
                for (String t : c.getSupportedTypes()) if (t.equalsIgnoreCase(mime)) return true;
            }
        } catch (Exception ignored) { }
        return false;
    }


    @Override public void onFirstFrame() {
        if (gone()) return;
        boolean first = !gotFrame;
        gotFrame = true;
        h.removeCallbacks(noPicture);
        loaded();
        if (first && !live) {
            firstFrameAt = System.currentTimeMillis();
            h.postDelayed(() -> plog("play_info", null), 1500);  // a moment later, so the decoder and dropped frames are known
        }
    }


    String serverVideo = "";


    static String clock(double s) {
        long x = Math.max(0, (long) s), hh = x / 3600, mm = (x % 3600) / 60, ss = x % 60;
        return hh > 0 ? String.format(Locale.ROOT, "%d:%02d:%02d", hh, mm, ss) : String.format(Locale.ROOT, "%d:%02d", mm, ss);
    }


    int drawTick;


    static String join(String sep, String... parts) {
        StringBuilder b = new StringBuilder();
        for (String p : parts) if (p != null && !p.isEmpty()) b.append(b.length() > 0 ? sep : "").append(p);
        return b.toString();
    }


    JSONObject introDraft = new JSONObject();


    // Are you still watching, pauses and asks after the profile's set time with nobody touching the remote
    // A 30 second clip in place of a whole film or episode, torbox sends one of those (a green screen) when a download
    // didnt really happen. Asks to try the next source, or just does it if the profile turned that on in Settings
    boolean fakeAsked, backDown;

    // Live tv: no timeline, and the remote's up and down (or channel buttons) flick through the channels it was opened
    // from without leaving the player, the same player keeps going so switching is quick
    boolean live;

    double audioDelay;

    JSONArray liveList;

    int liveIdx;


    int liveErrs;

    long liveErrAt;

    final Runnable liveStall = () -> { if (live && !leaving && eng != null && !errorShown && card == null) retuneLive(); };

    // Buffering watch: when this source keeps stopping to load it offers the next one, or moves on by itself
    long bufStart, lastSeekAt, stallAskedAt, playedAt;

    // Keep Waiting is final for this source: no more buffering card until another source plays or the player is opened again
    boolean stallDismissed;

    int sameRetries;

    final java.util.ArrayDeque<long[]> stalls = new java.util.ArrayDeque<>();


    // ---------------------------------------------------------------- the server's play call

    static JSONObject withFrom(JSONObject spec, double from) {
        try {
            JSONObject o = new JSONObject(spec != null ? spec.toString() : "{}");
            if (from > 0) o.put("from", from);
            return o;
        } catch (Exception e) {
            return new JSONObject();
        }
    }


    String shownArt = "";


    static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toByteArray();
    }


    static String message(Exception e) {
        String m = e.getMessage();
        return m == null || m.isEmpty() ? "Playback couldn't start" : m;
    }
}
