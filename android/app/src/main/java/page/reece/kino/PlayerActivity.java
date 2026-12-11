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
 * Kino's own player screen in the app. The video is played by an Engine (exoplayer normally, androids MediaPlayer as
 * a backup) and everything on top is drawn here to look like the web player: title or logo at the top, the timeline,
 * round buttons, menus for subtitles, audio, speed and which player to use, skip intro, up next and the loading
 * screen. VLC or any other video app can be picked from the Player menu too, it opens on its own and Kino saves
 * where it got to when it comes back
 */
public class PlayerActivity extends Activity implements Engine.Listener {
    static final String EXTRA = "info";
    private static final int EXTERNAL = 51;

    private JSONObject info;
    private String base, ua, fid;
    private Map<String, String> headers;
    private boolean tv, lowRam;
    private final Handler h = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;

    // playback state
    private Engine eng;
    private boolean liveTc, controlsHiding;
    private boolean hls, triedHls, ended, introSkipped, audioPicked, errorShown, leaving, loading = true;
    private double offset;        // where the server's converted stream starts in the film, seconds
    private String sid;           // the server's converting session
    private int hlsRetries;
    private float speed = 1f;
    private long lastInput = System.currentTimeMillis();

    // views
    private FrameLayout root, video, controls, loadLayer, menuWrap;
    private LinearLayout menu, stats, upNext, card;
    private TextView title, sub, tNow, tLeft, tTip, subText, toastView, unLeft, plName;
    private ImageView logo, plLogo, plBg;
    private Timeline line;
    private RoundButton bPlay, bBack, bFwd, bSubs, bAudio, bSpeed, bPlayer, bClose, bIntro, bSources, bLink;
    private ProgressBar bufSpin;   // the ring in the middle while a picture that was playing stops to load, like the web player has
    private final Runnable showSpin = () -> { if (bufSpin != null && !loading) bufSpin.setVisibility(View.VISIBLE); };
    private TextView skip;
    private View focusBeforeMenu;
    private ObjectAnimator pulse;
    private final List<Line> statLines = new ArrayList<>();
    // The loading screen is the page's one carried on (see onCreate): the same three steps, Finding, Getting the file ready, Starting, each with its
    // seconds, details as a note on the line. pressAt is when OK was pressed on the page, the seconds and the 15 second hint count from there
    private long pressAt;
    private TextView hintView;
    private boolean started;        // the picture has been up once, from then on a loading screen is a new one (a seek, a reconnect)
    private boolean pageKnowsStart;  // the page is 5.3 or newer: it shows a failed start itself, so a start that fails closes with the reason
    private long startDeadline;      // when the start budget the page handed over runs out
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
    private int upNextLeft = -1;
    private boolean upNextShown;

    // The server's play call (/api/play2) does the start: the sources, the one picked, its file got ready, the next source when one breaks and the next
    // episode. This screen asks for it by itself (the page only says what to play), shows its steps on the loading screen and starts what comes back.
    // The first start is applied in place, a next episode or another source starts this screen again with the new info (recreate): nextJson is what
    // it starts again with and madeFrom the one it was started again from (so a restore by android plays that, not the first episode again)
    private String nextJson, madeFrom, play2Id;
    private JSONObject launch, retrySpec;
    private boolean wantNext, resolving, chaining, launchMode;
    private volatile int play2Run;
    private int play2Shown;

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

    /** What is left of starting once the info is known: the loading screen's last step, then the engine */
    private void beginMedia() {
        resolving = false;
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

    // Tvs cut a bit off the edges of the picture (overscan), so controls stay at least 5% in from every side
    private int safeX() { return Math.max(dp(40), Math.round(getResources().getDisplayMetrics().widthPixels * (tv ? 0.05f : 0.03f))); }
    private int safeY() { return Math.max(dp(20), Math.round(getResources().getDisplayMetrics().heightPixels * (tv ? 0.05f : 0.02f))); }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private TextView text(float sp, int color, boolean bold) {
        TextView t = new TextView(this);
        // Read from the sofa: nothing on a TV is under 16sp
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, tv ? Math.max(16f, sp) : sp);
        t.setTextColor(color);
        t.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        if (!bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        t.setIncludeFontPadding(false);
        return t;
    }

    /**
     * The focus look of every button in the player, the same as the web player's :focus-visible (a 3 dp ring in the page's blue with a gap inside it): the ring
     * sits on the button's edge, a 2 dp gap, then the filled button. The fill changes too (white), so a focused button is unmistakable on primary and secondary
     * alike (a focused white primary pill used to look like an unfocused one). oval: the round icon buttons, else a rounded rectangle of this radius
     */
    static final int FOCUS_RING = 0xFF0A84FF;

    private android.graphics.drawable.Drawable focusRing(int fill, boolean oval, float radius) {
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

    private static GradientDrawable rounded(int color, float radius) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(radius);
        return g;
    }

    /** The round icon buttons. Focused on a tv they go white with a dark icon, like the web player's tv mode */
    class RoundButton extends ImageView {
        RoundButton(int icon, int sizeDp, String label) {
            super(PlayerActivity.this);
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

    /** White pill buttons for skip intro, up next and the dialogs */
    private TextView pill(String label, boolean primary) {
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

    private void buildUi() {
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

    private static FrameLayout.LayoutParams match() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    private void buildControls() {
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
        for (View v : new View[]{bIntro, bSubs, bAudio, bSpeed, bSources, bPlayer, bLink}) { right.addView(v); right.addView(space(6)); }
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
        refreshButtons();

        // Up from the buttons goes to the timeline, down from the timeline goes to play
        line.setNextFocusDownId(View.generateViewId());
        bPlay.setId(View.generateViewId());
        line.setId(View.generateViewId());
        line.setNextFocusDownId(bPlay.getId());
        for (View v : new View[]{bBack, bPlay, bFwd, bIntro, bSubs, bAudio, bSpeed, bSources, bPlayer, bLink}) v.setNextFocusUpId(line.getId());

        // A tap on the video shows or hides the controls on phones
        video.setOnClickListener(v -> { if (controls.getVisibility() == View.VISIBLE) hideControls(); else showControls(bPlay); });
        controls.setOnClickListener(v -> hideControls());
        video.setSoundEffectsEnabled(false);
        controls.setSoundEffectsEnabled(false);
    }

    private View space(int w) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(dp(w), 1));
        return v;
    }

    private void buildLoading() {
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

    // The logo of the title or channel, for the top left and the loading screen. Without one (or if it cant load) the name
    // stays. The token is so a slow logo from the channel you just left cant land on the one youre on now
    private int logoTok;

    private void showLogo(String url) {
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

    private String img(String u, boolean trim, int w) {
        return base + "/api/img?u=" + Uri.encode(u) + (trim ? "&trim=1" : "") + "&w=" + w;
    }

    interface Got { void on(Bitmap b); }

    private void loadImage(String url, Got cb) {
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

    // One line per step on the loading screen, like the page's: the words, a note, the seconds. Lines fade in once, after that only their text changes
    private Line addLine(String text, long from) {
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

    private void step(String text, String note) {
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

    private void note(String note) {
        if (!loading || statLines.isEmpty()) return;
        Line l = statLines.get(statLines.size() - 1);
        String n = note == null ? "" : note;
        if (n.equals(l.note)) return;
        l.note = n;
        drawLines(true);
    }

    // While the start is still on its way, what the engine says (direct play, converting, the speed) goes on the Starting line as a note, so the
    // words never jump to a different loading screen. Once the picture has been up a loading screen is a new one and gets its own lines
    private void startStep(String text, String note) {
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

    private String lastLogged = "";

    // Redraws the lines (the seconds move every half second). changed: the words changed, that goes in the log the sandbox tests read
    private void drawLines(boolean changed) {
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

    /** A line in the log for the sandbox's start tests: the time since OK was pressed, and what happened */
    private void slog(String what) {
        String line = String.format(Locale.ROOT, "t=%d %s", System.currentTimeMillis() - pressAt, what);
        Log.i(START_TAG, line);
        // The last 40 lines are kept for Report Error
        synchronized (recent) { recent.add(line); while (recent.size() > 40) recent.remove(0); }
    }
    private final java.util.ArrayList<String> recent = new java.util.ArrayList<>();

    /** Report Error in an error box: one report to the server (Server page, Error Reports) with what was playing, the message and the last steps */
    private void reportError(String stage, String message, TextView btn) {
        btn.setEnabled(false);
        final JSONArray ev = new JSONArray();
        synchronized (recent) { for (String l : recent) ev.put(l); }
        final String f = fid;
        final String ttl = title != null ? title.getText().toString() : "";
        new Thread(() -> {
            boolean ok = false;
            try {
                JSONObject b = new JSONObject().put("stage", stage).put("message", message).put("fid", f).put("title", ttl).put("app", BuildConfig.VERSION_NAME)
                        .put("events", ev).put("state", (eng != null ? eng.name() : ""));
                post("/api/error-report", b.toString());
                ok = true;
            } catch (Exception ignored) { }
            final boolean sent = ok;
            runOnUiThread(() -> { btn.setText(sent ? "Reported, thanks" : "Couldn't send, try again"); btn.setEnabled(!sent); });
        }).start();
    }

    // The start watch. It used to give up 20 seconds after the player asked (40 for the converted stream), while the server itself waits up to 25 s
    // for a debrid source's first answer and TorBox can take a minute: a start that was nearly there was thrown away. Now only a start that has gone
    // quiet counts as stuck: 35 seconds with no bytes coming in (any data, a bigger buffer, resets it), then it is an error like before (the
    // converted stream, the next source). And the whole start has the budget the page handed over (what is left of its two minutes, 90 s from a
    // page that doesnt send one), past that it ends with a reason, never a silent close
    private static final long QUIET_MS = 35000;
    private long stallStart, lastData, lastBuffered;
    private void armStartStall(long ms) {
        stallStart = System.currentTimeMillis();
        lastData = 0;
        lastBuffered = 0;
        // A loading screen after the picture was up (a seek, a reconnect, the converted stream) gets a fresh minute
        if (started) startDeadline = stallStart + 60000;
        h.removeCallbacks(startStall);
        h.postDelayed(startStall, 2000);
    }
    private final Runnable startStall = new Runnable() {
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

    /** The start failed for good before the picture was ever up: the player's own box with Try Again, Report Error and Back, never a silent close */
    private void startFailed(String why) {
        if (leaving) return;
        if (started || live || play2Id == null) { showError("This video won't play in the " + (eng != null && eng.name().equals("android") ? "Android" : "Kino") + " player (" + why + ")"); return; }
        slog("start_failed " + why);
        double at = eng != null ? pos() : info.optDouble("start", 0);
        releaseForResolve();
        showStartFailed("The player couldn't start it (" + why + ")", true, at);
    }

    private void loaded() {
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

    private void relaunchLoading(String why) {
        loading = true;
        loadLayer.setVisibility(View.VISIBLE);
        loadLayer.animate().alpha(1f).setDuration(200).start();
        if (pulse != null && !pulse.isRunning()) pulse.start();
        startStep(why, null);
    }

    private void buildUpNext() {
        upNext = new LinearLayout(this);
        upNext.setOrientation(LinearLayout.HORIZONTAL);
        upNext.setGravity(Gravity.CENTER_VERTICAL);
        upNext.setBackground(rounded(0xEB1C1C1E, dp(18)));
        upNext.setPadding(dp(14), dp(14), dp(14), dp(14));
        upNext.setVisibility(View.GONE);
        ImageView th = new ImageView(this);
        unThumb = th;
        th.setScaleType(ImageView.ScaleType.CENTER_CROP);
        th.setBackground(rounded(0xFF2C2C2E, dp(10)));
        th.setClipToOutline(true);
        upNext.addView(th, new LinearLayout.LayoutParams(dp(150), dp(84)));
        LinearLayout body = new LinearLayout(this);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(14), 0, 0, 0);
        unLeft = text(13, 0xB3FFFFFF, false);
        TextView nm = text(16, Color.WHITE, true);
        nm.setMaxLines(2);
        unName = nm;
        fillUpNext();
        body.addView(unLeft);
        body.addView(nm);
        LinearLayout acts = new LinearLayout(this);
        acts.setPadding(0, dp(10), 0, 0);
        TextView now = pill("Play Now", true), cancel = pill("Cancel", false);
        now.setOnClickListener(v -> { ended = true; wantNext = true; done(); });
        cancel.setOnClickListener(v -> { upNextLeft = -1; upNext.setVisibility(View.GONE); showControls(bPlay); });
        acts.addView(now);
        acts.addView(space(10));
        acts.addView(cancel);
        body.addView(acts);
        upNext.addView(body, new LinearLayout.LayoutParams(dp(250), ViewGroup.LayoutParams.WRAP_CONTENT));
        FrameLayout.LayoutParams ul = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        ul.setMargins(0, 0, safeX(), safeY() + dp(130));
        upNext.setTranslationY(dp(130));
        root.addView(upNext, ul);
    }

    private ImageView unThumb;
    private TextView unName;
    private int chOverride;   // Sound Output picked in the Audio menu for this video (2, 6 or 8), 0 follows the device

    /** The Up Next card's name and picture, from the next episode the info names (the info arrives after the screen is built) */
    private void fillUpNext() {
        JSONObject n = info == null ? null : info.optJSONObject("next");
        if (n == null || unName == null) return;
        String ep = n.isNull("season") ? "" : "S" + n.optInt("season") + ", E" + n.optInt("episode");
        unName.setText(ep + (n.optString("name").isEmpty() || n.isNull("name") ? "" : "  " + n.optString("name")));
        String thumb = n.optString("thumbnail");
        if (!thumb.isEmpty() && !"null".equals(thumb)) loadImage(img(thumb, false, 480), unThumb::setImageBitmap);
    }

    // ---------------------------------------------------------------- engines

    private Engine makeEngine(String which) {
        if (which.equals("android")) {
            // MediaPlayer sends its own User-Agent (stagefright) unless told otherwise. Kino's profile cookie is tied to the app's User-Agent,
            // so every request was turned down ("Pick a profile first") and MediaPlayer sat there buffering, then Reconnecting, for good
            Map<String, String> mh = new HashMap<>(headers);
            if (ua != null && !ua.isEmpty()) mh.put("User-Agent", ua);
            return new MediaEngine(this, mh, this);
        }
        return new ExoEngine(this, headers, ua, info.optString("audioLang"), info.optString("subLang"), info.optString("subSize", "m"), lowRam, this);
    }

    // Sound but no picture: the file's video is one this device can't decode (HEVC 10 bit, Dolby Vision 5, AV1 on an older TV...). Exoplayer then
    // plays the sound alone over black and says nothing, and some decoders take a video they can't really show and play the sound over one frozen
    // frame. Four seconds after it started playing with no frame drawn, Kino switches to a stream the server converts to plain H.264 (vt), once,
    // with one line on the loading screen. When it can't convert (an addon source on a server from before 5.4) the next source, or the reason
    private boolean gotFrame, vtTried;
    private String decision = "direct", decisionWhy = "";
    private long engineOpenAt, firstFrameAt;
    private static final String SWITCHING = "Switching to a compatible stream";
    private final Runnable noPicture = () -> {
        if (this.leaving || this.errorShown || this.live || this.loading || gotFrame || this.eng == null || !this.eng.playing()) return;
        noPictureNow("no picture after 4 s");
    };

    /** The server can convert this source: Library files, TorBox copies, and (5.4 pages and servers) an addon's own source */
    private boolean canConvert() {
        return !info.optBoolean("isStream") || info.optBoolean("torbox") || info.optBoolean("canConvert");
    }

    /** No picture is coming: converted stream with the video re-encoded (once), else the next source, else the reason */
    private void noPictureNow(String why) {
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
    private void hlsInExo(double at, boolean vt) {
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

    private void startEngine(String which, double at) {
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

    private static String rel(String p) {
        return p != null && p.startsWith("/") ? p : "/";
    }

    private void startDirect(double at) {
        hls = false;
        offset = 0;
        List<Engine.Sub> subs = new ArrayList<>();
        JSONArray js = info.optJSONArray("subs");
        for (int i = 0; js != null && i < js.length(); i++) {
            JSONObject s = js.optJSONObject(i);
            if (s != null) subs.add(new Engine.Sub(base + rel(s.optString("url")), s.optString("label"), s.optString("lang")));
        }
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

    // Asks the server for a converted stream from a point in the film, its ready once the first bit is made
    private int hlsSeq;
    private boolean hlsPending;
    private void startHls(double at) { startHls(at, vtTried); }

    // vt: the picture is converted whatever the server would pick (the copied one showed nothing). caps: what this device decodes (5.4), an older
    // server ignores both and goes by hevc like before
    private void startHls(double at, boolean vt) {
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

    private static boolean hasDecoder(String mime) {
        try {
            for (MediaCodecInfo c : new MediaCodecList(MediaCodecList.ALL_CODECS).getCodecInfos()) {
                if (c.isEncoder()) continue;
                for (String t : c.getSupportedTypes()) if (t.equalsIgnoreCase(mime)) return true;
            }
        } catch (Exception ignored) { }
        return false;
    }

    // ---- what the engine tells us

    // The engine can still send something after it was let go (moving on to the next episode, Back, closing), with eng already null that
    // crashed the whole app (onTracks asked a null engine for its audio tracks, seen on the Google TV emulator after Back on the next episode)
    private boolean gone() { return eng == null || leaving || isFinishing(); }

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

    private String serverVideo = "";

    /** What the last loading line says (its words, not the note) */
    private String lastStepText() { return statLines.isEmpty() ? "" : statLines.get(statLines.size() - 1).text; }

    /** What happened with this start, for the Player menu's Playback Info and the server's Playback Problems card */
    private JSONObject playInfo() {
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
    private void hev(String stage, String why) {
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
    private void plog(String kind, String why) {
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

    @Override
    public void onEnded() {
        if (gone()) return;
        if (hls && pos() < dur() - 30) return;
        ended = true;
        done();
    }

    /** An online source (not the library) and theres another one to try */
    private boolean sourceCanMoveOn() {
        return info.optBoolean("isStream") && info.optBoolean("moreSources");
    }

    /** This source broke: the server gets the next one ready (or says there is none) and the player carries on from here */
    private void sourceFailed(String msg) { sourceFailed(msg, pos()); }

    private void sourceFailed(String msg, double at) {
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

    // ---------------------------------------------------------------- position, controls

    private double pos() { return eng == null ? 0 : (hls ? offset : 0) + eng.pos() / 1000.0; }

    private double dur() {
        double d = info.optDouble("duration", 0);
        if (d > 0) return d;
        return eng == null ? 0 : eng.dur() / 1000.0;
    }

    private void seekTo(double t) {
        if (eng == null) return;
        lastSeekAt = System.currentTimeMillis();
        t = Math.max(0, Math.min(t, dur() > 0 ? dur() - 1 : t));
        if (!hls) { eng.seek((long) (t * 1000)); return; }
        double rel = t - offset;
        long have = eng.dur();
        if (rel >= 0 && have > 0 && rel * 1000 < have - 2000) eng.seek((long) (rel * 1000));
        else { relaunchLoading("Jumping to " + clock(t)); startHls(t); }
    }

    private void togglePlay() {
        if (eng.playing()) eng.pause(); else eng.play();
        bump();
    }

    private static String clock(double s) {
        long x = Math.max(0, (long) s), hh = x / 3600, mm = (x % 3600) / 60, ss = x % 60;
        return hh > 0 ? String.format(Locale.ROOT, "%d:%02d:%02d", hh, mm, ss) : String.format(Locale.ROOT, "%d:%02d", mm, ss);
    }

    private void showTip(long ms) {
        tTip.setText(clock(ms / 1000.0));
        tTip.setVisibility(View.VISIBLE);
        double d = dur();
        float frac = d > 0 ? (float) (ms / 1000.0 / d) : 0;
        float x = line.getLeft() + dp(9) + (line.getWidth() - dp(18)) * frac - tTip.getWidth() / 2f;
        tTip.setTranslationX(Math.max(0, x));
    }

    private final Runnable hideLater = this::hideControls;

    /** Keeps the controls up for another 4 seconds */
    private void bump() {
        h.removeCallbacks(hideLater);
        if (controls.getVisibility() == View.VISIBLE && eng != null && eng.playing()) h.postDelayed(hideLater, 4000);
    }

    private void showControls(View focus) {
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

    private void hideControls() {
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

    private boolean isInControls(View v) {
        for (View p = v; p != null; p = p.getParent() instanceof View ? (View) p.getParent() : null) if (p == controls) return true;
        return false;
    }

    private int drawTick;
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (eng != null) {
                double p = pos(), d = dur();
                if (!line.scrubbing()) line.set((long) (p * 1000), (long) (d * 1000), (long) (((hls ? offset * 1000 : 0)) + eng.buffered()));
                double shown = line.shown() / 1000.0;
                tNow.setText(clock(shown));
                tLeft.setText("-" + clock(Math.max(0, d - shown)));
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

    private void checkIntro(double p) {
        JSONObject intro = info.optJSONObject("intro");
        if (intro == null || loading) return;
        double s = intro.optDouble("start"), e = intro.optDouble("end");
        boolean in = p >= s - 1 && p < e - 2;
        if (in && info.optBoolean("autoSkip") && !introSkipped) { skipIntro(); toast("Intro skipped"); return; }
        if (in != (skip.getVisibility() == View.VISIBLE)) {
            skip.setVisibility(in ? View.VISIBLE : View.GONE);
            if (in && controls.getVisibility() != View.VISIBLE) skip.requestFocus();
        }
    }

    private void skipIntro() {
        JSONObject intro = info.optJSONObject("intro");
        if (intro == null) return;
        introSkipped = true;
        skip.setVisibility(View.GONE);
        seekTo(intro.optDouble("end"));
    }

    // Up next with a countdown like netflix, during the credits or the last 25 seconds
    private void checkUpNext(double p, double d) {
        if (info.optJSONObject("next") == null || d <= 0 || p < d * 0.5) return;
        double at = info.optDouble("credits", 0) > 0 ? info.optDouble("credits") : d - 25;
        if (!upNextShown && p >= at) {
            upNextShown = true;
            upNext.setVisibility(View.VISIBLE);
            upNext.setAlpha(0f);
            upNext.animate().alpha(1f).setDuration(300).start();
            upNextLeft = info.optBoolean("autoplay", true) ? 10 : -1;
            if (controls.getVisibility() != View.VISIBLE) upNext.post(() -> ((ViewGroup) ((ViewGroup) upNext.getChildAt(1)).getChildAt(2)).getChildAt(0).requestFocus());
            h.post(countdown);
        }
    }

    private final Runnable countdown = new Runnable() {
        @Override public void run() {
            if (upNext.getVisibility() != View.VISIBLE) return;
            if (upNextLeft < 0) { unLeft.setText("Next Episode"); return; }
            unLeft.setText("Next episode in " + upNextLeft);
            if (upNextLeft == 0) { ended = true; done(); return; }
            if (eng.playing()) upNextLeft--;
            h.postDelayed(this, 1000);
        }
    };

    // ---------------------------------------------------------------- menus

    private void openMenu(String which) {
        focusBeforeMenu = getCurrentFocus();
        menuWrap.removeAllViews();
        menu = new LinearLayout(this);
        menu.setOrientation(LinearLayout.VERTICAL);
        menu.setPadding(dp(6), dp(8), dp(6), dp(6));
        TextView head = text(12, 0x99FFFFFF, true);
        head.setLetterSpacing(0.06f);
        head.setPadding(dp(12), dp(4), dp(12), dp(8));
        menu.addView(head);
        View firstOn = null;
        switch (which) {
            case "subs": {
                head.setText("SUBTITLES");
                List<Engine.Track> ts = eng.text();
                boolean any = false;
                for (Engine.Track t : ts) any |= t.selected;
                firstOn = item("Off", !any, () -> eng.pickText(-1));
                // One line for the caption's name; what used to follow it in brackets (the addon it came from) is a quiet line under it, so a row never wraps
                for (Engine.Track t : ts) {
                    String name = t.label, extra = "";
                    java.util.regex.Matcher m = java.util.regex.Pattern.compile("^(.*\\S)\\s+\\(([^()]+)\\)$").matcher(t.label);
                    if (m.matches()) { name = m.group(1); extra = m.group(2); }
                    View v = item2(name, extra, t.selected, () -> eng.pickText(t.id));
                    if (t.selected) firstOn = v;
                }
                if (ts.isEmpty()) item("No subtitles in this video", false, null);
                break;
            }
            case "audio": {
                head.setText("AUDIO");
                // Sound Output first: Stereo, 5.1 or 7.1, as far as the track in use goes. Picking one makes the converted stream with it
                int maxCh = trackChannels();
                if (!live && (hls || canConvert()) && maxCh >= 3) {
                    TextView sh = text(12, 0x99FFFFFF, true);
                    sh.setLetterSpacing(0.06f);
                    sh.setText("SOUND OUTPUT");
                    sh.setPadding(dp(12), dp(4), dp(12), dp(4));
                    menu.addView(sh);
                    int cur = Math.min(chOverride > 0 ? chOverride : Caps.wantChannels(this), maxCh >= 8 ? 8 : 6);
                    int[] outs = maxCh >= 8 ? new int[]{2, 6, 8} : new int[]{2, 6};
                    for (int o : outs) {
                        final int pick = o;
                        View v = item(o == 2 ? "Stereo" : o == 6 ? "5.1 Surround" : "7.1 Surround", o == (cur >= 8 ? 8 : cur >= 6 ? 6 : 2), () -> { chOverride = pick; relaunchLoading("Switching the sound"); startHls(pos()); });
                        if (firstOn == null) firstOn = v;
                    }
                    TextView sh2 = text(12, 0x99FFFFFF, true);
                    sh2.setLetterSpacing(0.06f);
                    sh2.setText("TRACKS");
                    sh2.setPadding(dp(12), dp(10), dp(12), dp(4));
                    menu.addView(sh2);
                }
                for (Engine.Track t : eng.audio()) {
                    View v = item(t.label + (t.supported ? "" : " (not on this TV)"), t.selected, t.supported ? () -> eng.pickAudio(t.id) : null);
                    if (t.selected || firstOn == null) firstOn = v;
                }
                if (hls) item("Pick audio on the Kino web player when the TV converts", false, null);
                // Audio sync: resync on the spot, and for files that go through the server, shift the sound by hand
                item("Resync Now", false, () -> {
                    if (hls) { relaunchLoading("Resyncing"); startHls(pos()); } else seekTo(Math.max(0, pos() - 0.05));
                    toast("Audio resynced");
                });
                boolean canShift = !live && (!info.optBoolean("isStream") || info.optBoolean("torbox"));
                if (canShift) {
                    for (double d : new double[]{-0.5, -0.25, 0, 0.25, 0.5}) {
                        String l = d == 0 ? "Sound In Sync" : "Sound " + Math.abs(d) + "s " + (d < 0 ? "Earlier" : "Later");
                        item(l, audioDelay == d, () -> { audioDelay = d; relaunchLoading("Shifting the sound"); startHls(pos()); });
                    }
                }
                break;
            }
            case "speed": {
                head.setText("SPEED");
                for (float s : new float[]{0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f}) {
                    View v = item(s == 1f ? "Normal" : (s == (int) s ? String.valueOf((int) s) : String.valueOf(s)) + "×", s == speed, () -> { speed = s; eng.speed(s); });
                    if (s == speed) firstOn = v;
                }
                break;
            }
            case "sources": {
                head.setText("SOURCES");
                JSONArray srcs = info.optJSONArray("sources");
                boolean altHead = false;
                for (int i = 0; srcs != null && i < srcs.length(); i++) {
                    JSONObject x = srcs.optJSONObject(i);
                    if (x == null) continue;
                    if (x.optBoolean("alt") && !altHead) {
                        altHead = true;
                        TextView ah = text(12, 0x99FFFFFF, true);
                        ah.setText("GERMAN AND FRENCH, ONLY WHEN YOU PICK ONE");
                        ah.setPadding(dp(12), dp(10), dp(12), dp(4));
                        menu.addView(ah);
                    }
                    final String id = x.optString("id");
                    String lang = x.optString("lang");
                    String extra = join(" · ", "en".equals(lang) || lang.isEmpty() ? "" : ("de".equals(lang) ? "German" : "fr".equals(lang) ? "French" : lang), x.optString("quality"),
                            x.optString("sound").isEmpty() ? "" : "Sound " + x.optString("sound"), x.optString("addon"));
                    boolean on = id.equals(fid);
                    View v = item2(Play2Info.nice(x.optString("label")), extra, on, on ? null : () -> pickSource(id));
                    if (on || firstOn == null) firstOn = v;
                }
                if (srcs == null || srcs.length() == 0) item("No other sources for this video", false, null);
                break;
            }
            case "intro": {
                head.setText("MARK INTRO");
                item("Intro Starts Here", false, () -> markIntro("start"));
                item("Intro Ends Here", false, () -> markIntro("end"));
                JSONObject it = info.optJSONObject("intro");
                if (it != null && "marked".equals(it.optString("source"))) item("Clear Marked Intro", false, () -> markIntro("clear"));
                break;
            }
            case "player": {
                head.setText("PLAYER");
                String cur = eng.name();
                firstOn = item("Kino Player", cur.equals("exo"), () -> switchEngine("exo"));
                View a = item("Android Player", cur.equals("android"), () -> switchEngine("android"));
                if (cur.equals("android")) firstOn = a;
                // The page's own player, from the same place and the same source
                if (!live && !tv) item("Web Player", false, () -> done("Switched to the web player"));
                String vlc = vlcPackage();
                item(vlc != null ? "Open in VLC" : "Open in Another App", false, () -> openExternal(vlc));
                if (vlc != null) item("Open in Another App", false, () -> openExternal(null));
                if (!live) item("Playback Info", false, this::showPlayInfo);
                TextView hint = text(12, 0x80FFFFFF, false);
                hint.setText("Try another player if the picture or sound is wrong. Kino remembers your pick on this device.");
                hint.setPadding(dp(12), dp(8), dp(12), dp(4));
                hint.setLineSpacing(0, 1.2f);
                menu.addView(hint);
                break;
            }
        }
        ScrollView sc = new ScrollView(this);
        sc.setVerticalScrollBarEnabled(false);
        sc.setBackground(rounded(0xF52C2C2E, dp(16)));
        sc.setElevation(dp(12));
        sc.addView(menu);
        // One width for every menu (the spec's 320, never wider than the screen minus 32)
        int mw = Math.min(dp(320), getResources().getDisplayMetrics().widthPixels - dp(32));
        FrameLayout.LayoutParams ml = new FrameLayout.LayoutParams(mw, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        ml.setMargins(0, safeY() + dp(20), safeX(), safeY() + dp(78));
        menuWrap.addView(sc, ml);
        menuWrap.setVisibility(View.VISIBLE);
        sc.setAlpha(0f);
        sc.setTranslationY(dp(10));
        sc.animate().alpha(1f).translationY(0).setDuration(200).start();
        h.removeCallbacks(hideLater);
        View f = firstOn;
        if (f != null) f.post(f::requestFocus);
    }

    private View item(String label, boolean on, Runnable run) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), 0, dp(14), 0);
        row.setMinimumHeight(dp(50));
        ImageView ck = new ImageView(this);
        ck.setImageResource(R.drawable.ic_check);
        ck.setImageTintList(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{0xFF0A84FF, 0xFF0A84FF}));
        ck.setVisibility(on ? View.VISIBLE : View.INVISIBLE);
        row.addView(ck, new LinearLayout.LayoutParams(dp(18), dp(18)));
        TextView t = text(16, Color.WHITE, on);
        t.setText(label);
        t.setSingleLine(true);
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setPadding(dp(12), 0, 0, 0);
        t.setDuplicateParentStateEnabled(true);
        t.setTextColor(new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{Color.BLACK, run == null ? 0x80FFFFFF : Color.WHITE}));
        row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (run != null) {
            StateListDrawable bg = new StateListDrawable();
            bg.addState(new int[]{android.R.attr.state_focused}, focusRing(Color.WHITE, false, dp(10)));
            bg.addState(new int[]{android.R.attr.state_pressed}, rounded(0x33FFFFFF, dp(10)));
            bg.addState(new int[]{}, rounded(0x00000000, dp(10)));
            row.setBackground(bg);
            row.setFocusable(true);
            row.setClickable(true);
            row.setSoundEffectsEnabled(false);
            row.setOnClickListener(v -> { closeMenu(); run.run(); });
        }
        menu.addView(row);
        return row;
    }

    /** A menu row with the name on one line and a quiet second line under it (the source, the sound, the language): rows never wrap and never grow because of a chip */
    private View item2(String name, String extra, boolean on, Runnable run) {
        View row = item(name, on, run);
        if (extra == null || extra.isEmpty() || !(row instanceof LinearLayout)) return row;
        LinearLayout r = (LinearLayout) row;
        TextView t = (TextView) r.getChildAt(1);
        r.removeView(t);
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setPadding(dp(12), dp(6), 0, dp(6));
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

    private static String join(String sep, String... parts) {
        StringBuilder b = new StringBuilder();
        for (String p : parts) if (p != null && !p.isEmpty()) b.append(b.length() > 0 ? sep : "").append(p);
        return b.toString();
    }

    /** The channels of the audio track in use (what Sound Output can offer), 0 when the tracks are not known */
    private int trackChannels() {
        JSONArray tr = info.optJSONArray("tracks");
        if (tr == null || tr.length() == 0) return 0;
        int want = info.optInt("audioN", 0), best = 0;
        for (int i = 0; i < tr.length(); i++) {
            JSONObject t = tr.optJSONObject(i);
            if (t != null && t.optInt("n") == want) return t.optInt("channels");
            if (t != null) best = Math.max(best, t.optInt("channels"));
        }
        return best;
    }

    /** Which buttons the bar shows for this video: Mark Intro (the admin, a Library episode, not on a TV), Sources (an online source with others), the link for VLC (not on a TV) */
    private void refreshButtons() {
        if (live || bSources == null) return;
        bIntro.setVisibility(!tv && info.optBoolean("isAdmin") && info.has("season") && !info.optBoolean("isStream") ? View.VISIBLE : View.GONE);
        JSONArray srcs = info.optJSONArray("sources");
        bSources.setVisibility(info.optBoolean("isStream") && srcs != null && srcs.length() > 1 ? View.VISIBLE : View.GONE);
        bLink.setVisibility(tv || fid == null || fid.isEmpty() ? View.GONE : View.VISIBLE);
    }

    /** Another source picked from the Sources menu: the server gets it ready and it starts from the same place */
    private void pickSource(String id) {
        if (leaving || resolving || play2Id == null) return;
        double at = pos();
        if (!loading) postProgress(at, dur());
        retrySpec = currentSpec();
        final String old = play2Id;
        releaseForResolve();
        showLoader();
        hev("source_picked", id);
        try {
            retrySpec = new JSONObject().put("file", id);
            startPlay2("/api/play2", new JSONObject().put("file", id).put("from", at), true);
            new Thread(() -> { try { del("/api/play2/" + Uri.encode(old)); } catch (Exception ignored) { } }).start();
        } catch (Exception e) { showStartFailed(message(e), true, at); }
    }

    /** Copy link for VLC: a signed link (it works without Kino's login, from this network, for 6 hours) put on the clipboard */
    private void copyLink() {
        toast("Making a link…");
        new Thread(() -> {
            try {
                JSONObject r = new JSONObject(post("/api/extlink/" + Uri.encode(fid), "{}"));
                final String u = base + rel(r.getString("url"));
                runOnUiThread(() -> {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(android.content.ClipData.newPlainText("Kino link", u));
                    toast("Link copied, paste it into VLC. It works for 6 hours from this network");
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast(message(e)));
            }
        }).start();
    }

    private JSONObject introDraft = new JSONObject();

    /** The admin marks where a season's intro starts and ends (the same as the web player's Mark Intro), it works for the whole season */
    private void markIntro(String which) {
        final String tid = info.isNull("titleId") ? "" : info.optString("titleId"), season = String.valueOf(info.optInt("season"));
        new Thread(() -> {
            try {
                if ("clear".equals(which)) {
                    delete("/api/admin/intro/" + Uri.encode(tid) + "/" + season);
                    runOnUiThread(() -> { try { info.put("intro", JSONObject.NULL); } catch (Exception ignored) { } toast("Marked intro cleared"); });
                    return;
                }
                final double at = pos();
                introDraft.put(which, at);
                if ("start".equals(which)) { runOnUiThread(() -> toast("Intro start set at " + clock(at) + ". Now go to where it ends.")); return; }
                if (!introDraft.has("start")) { runOnUiThread(() -> toast("Set where the intro starts first")); return; }
                post("/api/admin/intro", new JSONObject().put("title_id", tid).put("season", info.optInt("season")).put("start", introDraft.optDouble("start")).put("end", at).toString());
                final JSONObject d = introDraft;
                runOnUiThread(() -> { try { info.put("intro", new JSONObject().put("start", d.optDouble("start")).put("end", at).put("source", "marked")); } catch (Exception ignored) { } toast("Intro saved for season " + info.optInt("season")); });
                introDraft = new JSONObject();
            } catch (Exception e) {
                runOnUiThread(() -> toast(message(e)));
            }
        }).start();
    }

    private void closeMenu() {
        if (menuWrap.getVisibility() != View.VISIBLE) return;
        menuWrap.setVisibility(View.GONE);
        menuWrap.removeAllViews();
        if (focusBeforeMenu != null) focusBeforeMenu.requestFocus();
        bump();
    }

    private void switchEngine(String which) { switchEngine(which, true); }

    // keep: remember the choice for the next film. The error screen's "Try ... Player" is only for this one
    private void switchEngine(String which, boolean keep) {
        if (which.equals(eng.name())) return;
        if (live && !which.equals("exo")) { toast("Live TV only plays in the Kino player"); return; }
        double at = pos();
        if (keep && !tv) prefs.edit().putString("engine", which).apply();
        stopSession();
        triedHls = false;
        // A picked player gets its own chance: when it shows no picture either, the converted stream again (in the Kino player)
        vtTried = false;
        hlsRetries = 0;
        relaunchLoading(which.equals("exo") ? "Switching to the Kino player" : "Switching to the Android player");
        startEngine(which, at);
    }

    private String vlcPackage() {
        for (String p : new String[]{"org.videolan.vlc", "org.videolan.vlc.betav7neon"}) {
            try { getPackageManager().getPackageInfo(p, 0); return p; } catch (PackageManager.NameNotFoundException ignored) { }
        }
        return null;
    }

    // VLC and other apps get a signed link (they cant send Kino's cookies), and the position to start from
    private void openExternal(String pkg) {
        double at = pos();
        eng.pause();
        save();
        toast("Opening " + (pkg != null ? "VLC" : "the other app") + "…");
        new Thread(() -> {
            try {
                JSONObject r = new JSONObject(post("/api/extlink/" + Uri.encode(fid), "{}"));
                Uri u = Uri.parse(base + rel(r.getString("url")));
                runOnUiThread(() -> {
                    Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, "video/*");
                    i.putExtra("title", info.optString("title") + (info.optString("sub").isEmpty() ? "" : "  " + info.optString("sub")));
                    i.putExtra("position", (long) (at * 1000));       // vlc and mx player both read this
                    i.putExtra("from_start", false);
                    i.putExtra("return_result", true);
                    if (pkg != null) i.setPackage(pkg);
                    try {
                        startActivityForResult(pkg != null ? i : Intent.createChooser(i, "Play with"), EXTERNAL);
                    } catch (ActivityNotFoundException e) {
                        toast("No other video player is installed. VLC is free in the app store");
                    }
                });
            } catch (Exception e) {
                runOnUiThread(() -> toast(message(e)));
            }
        }).start();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != EXTERNAL) return;
        // VLC and MX Player say where they stopped, Kino saves that and carries on from there
        long p = data != null ? data.getLongExtra("extra_position", data.getIntExtra("position", -1)) : -1;
        long d = data != null ? data.getLongExtra("extra_duration", data.getIntExtra("duration", -1)) : -1;
        if (p > 0) {
            double at = p / 1000.0, du = d > 0 ? d / 1000.0 : dur();
            postProgress(at, du);
            if (du > 0 && at / du > 0.93) { ended = true; done(); return; }
            seekTo(at);
        }
        toast("Back in Kino");
    }

    // ---------------------------------------------------------------- dialogs

    private LinearLayout dialog(String heading, String body) {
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

    private void buttons(LinearLayout c, TextView... bs) {
        for (int i = 0; i < bs.length; i++) {
            LinearLayout.LayoutParams l = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50));
            if (i > 0) l.topMargin = dp(8);
            c.addView(bs[i], l);
        }
        bs[0].post(bs[0]::requestFocus);
    }

    private void closeDialog() {
        if (card != null) { root.removeView(card); card = null; }
    }

    /** Player menu, Playback Info: what this file is, what Kino did with it and how the decoder is getting on, to read out or send */
    private void showPlayInfo() {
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

    // Are you still watching, pauses and asks after the profile's set time with nobody touching the remote
    // A 30 second clip in place of a whole film or episode, torbox sends one of those (a green screen) when a download
    // didnt really happen. Asks to try the next source, or just does it if the profile turned that on in Settings
    private boolean fakeAsked, backDown;
    // Live tv: no timeline, and the remote's up and down (or channel buttons) flick through the channels it was opened
    // from without leaving the player, the same player keeps going so switching is quick
    private boolean live;
    private double audioDelay;
    private JSONArray liveList;
    private int liveIdx;

    private int liveErrs;
    private long liveErrAt;
    private final Runnable liveStall = () -> { if (live && !leaving && eng != null && !errorShown && card == null) retuneLive(); };

    private void retuneLive() {
        h.removeCallbacks(liveStall);
        eng.open(base + "/api/live/" + fid + "/index.m3u8" + (liveTc ? "?tc=1" : "") + (Caps.wantChannels(this) > 2 ? (liveTc ? "&" : "?") + "ch=" + Caps.wantChannels(this) : ""), true, -1, new ArrayList<>());
    }

    private void switchChannel(int d) {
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
    // Buffering watch: when this source keeps stopping to load it offers the next one, or moves on by itself
    private long bufStart, lastSeekAt, stallAskedAt, playedAt;
    // Keep Waiting is final for this source: no more buffering card until another source plays or the player is opened again
    private boolean stallDismissed;
    private int sameRetries;
    private final java.util.ArrayDeque<long[]> stalls = new java.util.ArrayDeque<>();

    private void checkStall(double p) {
        long now = System.currentTimeMillis();
        if (!loading && p > 5 && playedAt == 0) playedAt = now;
        // A file with no other source (the Library, a TorBox copy) that has been stuck loading for 40 s: it never sat there for good without a
        // word. Try Again opens it again from here, the converted stream is offered when the server can make one, Back closes
        if (!loading && card == null && !errorShown && !live && !sourceCanMoveOn() && bufStart > 0 && now - bufStart > 40000 && now - stallAskedAt > 180000) {
            stallAskedAt = now;
            plog("stall_long", "stuck loading for 40 s");
            LinearLayout c = dialog("This keeps loading", "Nothing has come in for 40 seconds. The source or the line may be slow right now.");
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
        LinearLayout c = dialog("This source keeps buffering", "Another source might play smoother. Kino can switch and carry on from " + clock(pos()) + ".");
        TextView next = pill("Next Source", true), keep = pill("Keep Waiting", false);
        next.setOnClickListener(v -> { closeDialog(); moveOn("Switched sources", pos(), false); });
        keep.setOnClickListener(v -> { closeDialog(); stalls.clear(); stallDismissed = true; });
        buttons(c, next, keep);
    }

    private void checkFake(double d) {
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
        LinearLayout c = dialog("This copy is only " + (shortClip ? "30 seconds" : mins + (mins == 1 ? " minute" : " minutes")) + " long", "It's probably a placeholder, the download didn't really finish on TorBox."
                + (more ? "" : " There aren't any other sources to try right now."));
        TextView next = pill("Next Source", true), keep = pill(more ? "Keep Watching" : "OK", !more);
        next.setOnClickListener(v -> { closeDialog(); moveOn("Skipped the placeholder", 0, true); });
        keep.setOnClickListener(v -> { closeDialog(); eng.play(); });
        if (more) buttons(c, next, keep);
        else buttons(c, keep);
    }

    private void moveOn(String why, double at, boolean fake) { sourceFailed(why, at); }

    private void askStill() {
        eng.pause();
        LinearLayout c = dialog("Are you still watching?", info.optString("title") + (info.optString("sub").isEmpty() ? "" : "\n" + info.optString("sub")));
        TextView yes = pill("Continue Watching", true), no = pill("Stop", false);
        yes.setOnClickListener(v -> { closeDialog(); lastInput = System.currentTimeMillis(); eng.play(); });
        no.setOnClickListener(v -> { closeDialog(); done(); });
        buttons(c, yes, no);
        h.postDelayed(() -> { if (card == c) { closeDialog(); done(); } }, 600000);
    }

    private void showError(String msg) {
        slog("error_box " + msg);
        errorShown = true;
        loading = false;
        loadLayer.setVisibility(View.GONE);
        LinearLayout c = dialog("This won't play here", msg + ". Another player might manage it.");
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

    private final Runnable hideToast = () -> toastView.animate().alpha(0f).setDuration(250).withEndAction(() -> toastView.setVisibility(View.GONE)).start();

    private void toast(String t) {
        toastView.setText(t);
        toastView.setVisibility(View.VISIBLE);
        toastView.setAlpha(0f);
        toastView.animate().alpha(1f).setDuration(200).start();
        h.removeCallbacks(hideToast);
        h.postDelayed(hideToast, 2800);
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
                // The spec's order: an open menu closes first, then the bar goes (while it plays), then the player closes
                if (menuWrap.getVisibility() == View.VISIBLE) closeMenu();
                else if (card != null && !errorShown) { closeDialog(); if (eng != null) eng.play(); }
                else if (controls.getVisibility() == View.VISIBLE && !controlsHiding && eng != null && eng.playing() && !live && !loading) hideControls();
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

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        lastInput = System.currentTimeMillis();
        return super.dispatchTouchEvent(e);
    }

    // ---------------------------------------------------------------- saving and leaving

    private final Runnable saver = new Runnable() {
        @Override public void run() {
            if (eng != null && eng.playing()) save();
            h.postDelayed(this, 10000);
        }
    };

    private void save() {
        if (eng == null || loading || live) return;
        postProgress(pos(), dur());
    }

    private void postProgress(double p, double d) {
        if (d <= 0) return;
        String body = "{\"file_id\":" + JSONObject.quote(fid) + ",\"pos\":" + p + ",\"dur\":" + d + "}";
        new Thread(() -> { try { post("/api/progress", body); } catch (Exception ignored) { } }).start();
    }

    private void done() { done(null); }

    private void done(String error) {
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
        finish();
    }

    // ---------------------------------------------------------------- the server's play call

    private static JSONObject withFrom(JSONObject spec, double from) {
        try {
            JSONObject o = new JSONObject(spec != null ? spec.toString() : "{}");
            if (from > 0) o.put("from", from);
            return o;
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** What plays this video again: the spec the page opened the player with, or the file itself */
    private JSONObject currentSpec() {
        JSONObject sp = info.optJSONObject("play2");
        if (sp != null) return sp;
        try { return new JSONObject().put("file", fid); } catch (Exception e) { return new JSONObject(); }
    }

    // While the server gets it ready the seconds and the 15 second hint keep moving (the normal tick only runs with an engine)
    private final Runnable resolveTick = new Runnable() {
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
    private void startPlay2(final String path, final JSONObject body, final boolean recreateWhenReady) {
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

    private double retryFrom() { return eng != null ? pos() : info.optDouble("start", info.optDouble("from", 0)); }

    /** The server's steps on the loading screen, only forward, with its quiet line on the current one */
    private void showPlay2(JSONObject v) {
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

    private void onPlay2Ready(JSONObject ready, JSONArray extra, boolean recreateWhenReady) {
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
    private void applyInfo(JSONObject n) {
        info = n;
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

    private String shownArt = "";

    /** Stops what plays and what it started so the server can be asked for another source or episode (the screen stays, the loader goes up over it) */
    private void releaseForResolve() {
        leaving = true;
        h.removeCallbacksAndMessages(null);
        stopSession();
        if (eng != null) { eng.release(); eng = null; }
    }

    /** The one loading screen again (a next episode, another source, Try Again): the same artwork and logo, new lines, the seconds from now */
    private void showLoader() {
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

    /** One box for every way a start can fail: the reason, Try Again (when it can help), Report Error and Back. Never a silent close, never a second screen */
    private void showStartFailed(String why, boolean retry, double at) {
        resolving = false;
        leaving = false;
        errorShown = true;
        loading = true;
        loadLayer.setVisibility(View.VISIBLE);
        loadLayer.setAlpha(1f);
        if (hintView != null) hintView.setText("");
        slog("start_failed_box " + why);
        hev("start_failed", why);
        LinearLayout c = dialog("This didn't start", why);
        TextView again = pill("Try Again", true), report = pill("Report Error", false), back = pill("Back", false);
        report.setOnClickListener(v -> reportError("This didn't start", why, report));
        back.setOnClickListener(v -> { closeDialog(); done(); });
        again.setOnClickListener(v -> retryStart(at));
        if (retry) buttons(c, again, report, back); else buttons(c, report, back);
    }

    /** Try Again: the same thing asked for again from the same place, behind the loading screen */
    private void retryStart(double at) {
        closeDialog();
        errorShown = false;
        showLoader();
        startPlay2("/api/play2", withFrom(retrySpec != null ? retrySpec : currentSpec(), at), !launchMode);
    }

    /** Back while the server is getting something ready: the play is cancelled once and the player closes */
    private void cancelResolving() {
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
        finish();
    }

    /** The episode ended and the next one plays: this one stops, the loading screen comes up and the server (same play) gets the next episode ready */
    private boolean startChain() {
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
    private void warmNext() {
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
    private void markWatched(String f) {
        new Thread(() -> { try { post("/api/watched", new JSONObject().put("file_id", f).put("watched", true).toString()); } catch (Exception ignored) { } }).start();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        String j = nextJson != null ? nextJson : madeFrom;
        if (j != null) out.putString("kinoNext", j);
    }

    private void stopSession() { stopSession(sid); sid = null; }

    private void stopSession(String s) {
        if (s == null || s.isEmpty()) return;
        new Thread(() -> { try { post("/api/play/" + s + "/stop", "{}"); } catch (Exception ignored) { } }).start();
    }

    private void liveDown(String why, String playerSaid) {
        String body = why.isEmpty() ? "It might be off air right now, or the link stopped working." : why;
        if (playerSaid != null && !playerSaid.isEmpty()) body += "\n(" + playerSaid + ")";
        LinearLayout c = dialog("This channel isn't working", body);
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

    private String get(String path) throws Exception {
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

    private String getTimeout(String path, int ms) throws Exception {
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

    private void delete(String path) throws Exception {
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

    private void del(String path) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod("DELETE");
        c.setConnectTimeout(10000);
        c.setReadTimeout(10000);
        c.setRequestProperty("User-Agent", ua);
        for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        c.getResponseCode();
        c.disconnect();
    }

    private String post(String path, String json) throws Exception {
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

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toByteArray();
    }

    private static String message(Exception e) {
        String m = e.getMessage();
        return m == null || m.isEmpty() ? "Playback couldn't start" : m;
    }

    private void hideBars() {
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
