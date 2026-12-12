package page.reece.kino;

import android.app.Activity;
import android.app.DownloadManager;
import android.app.PictureInPictureParams;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.speech.RecognizerIntent;
import android.util.Rational;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.RenderProcessGoneDetail;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;

/**
 * Kino for android. Its the kino website in a full screen webview with the bits a browser cant do:
 * proper full screen video, picture in picture, the back button, tv remotes, voice search and downloads.
 * Everything else (profiles, the player, sign in, allowed devices) is the same web app as in the browser.
 */
public class MainActivity extends Activity {

    static final int VOICE_REQUEST = 7;

    static final int PLAYER_REQUEST = 43;
    volatile long playerOpened;
    volatile boolean playerUp;
    String parkedUrl;
    // The picture of the page taken as the player opens (low memory TVs only), shown while the page loads again after it was let go
    private android.widget.ImageView snapView;
    private android.graphics.Bitmap snap;
    volatile boolean restoring;     // the page is loading again after the player closed: Back waits for it
    private boolean pendingBack;
    volatile String pendingResult, lastCrash, javaCrash;
    boolean clearHistoryNext;
    long playerClosed;

    // The one that is open, so the player can hand it the end of an episode without closing first (see PlayerActivity.startChain)
    // When Back was last pressed on the player's wait for the next episode, see playNative
    private static java.lang.ref.WeakReference<MainActivity> open = new java.lang.ref.WeakReference<>(null);
    static MainActivity current() {
        MainActivity m = open.get();
        return m == null || m.isFinishing() || m.isDestroyed() ? null : m;
    }

    private boolean lowMemory() {
        android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
        am.getMemoryInfo(mi);
        return am.isLowRamDevice() || mi.totalMem < 2_200_000_000L;
    }

    // Android says memory is getting tight, the page drops pictures it isnt showing right away
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (web != null && level >= TRIM_MEMORY_RUNNING_LOW) js("window.kinoTrim && window.kinoTrim(" + level + ")");
    }
    static final String HOME = BuildConfig.KINO_URL;

    final AppUpdater updater = new AppUpdater(this);
    private FrameLayout root;
    WebView web;
    private View fullView;
    private WebChromeClient.CustomViewCallback fullCallback;
    boolean isTv;
    volatile boolean playing;
    boolean loadFailed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        open = new java.lang.ref.WeakReference<>(this);
        CrashLog.install(this);
        takeJavaCrash();
        isTv = detectTv();

        Window w = getWindow();
        w.setStatusBarColor(Color.BLACK);
        w.setNavigationBarColor(Color.BLACK);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        snapView = new android.widget.ImageView(this);
        snapView.setScaleType(android.widget.ImageView.ScaleType.FIT_XY);
        snapView.setVisibility(View.GONE);
        root.addView(snapView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        // Keeps the page out from under the status and navigation bars, newer android draws edge to edge by default
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (fullView == null && !isTv) {
                int top, bottom, left, right;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    top = i.top; bottom = i.bottom; left = i.left; right = i.right;
                } else {
                    top = insets.getSystemWindowInsetTop(); bottom = insets.getSystemWindowInsetBottom();
                    left = insets.getSystemWindowInsetLeft(); right = insets.getSystemWindowInsetRight();
                }
                web.setPadding(0, 0, 0, 0);
                FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) web.getLayoutParams();
                lp.setMargins(left, top, right, bottom);
                web.setLayoutParams(lp);
            }
            return insets;
        });

        setupWebView();
        if (isTv) hideSystemBars();

        String start = HOME;
        Uri data = getIntent() != null ? getIntent().getData() : null;
        if (data != null && isKinoLink(data)) start = data.toString();
        String parked = state != null ? state.getString("parked") : null;
        if (parked != null && parked.startsWith(HOME)) web.loadUrl(parked);
        else if (state != null) web.restoreState(state);
        else web.loadUrl(start);
    }

    // A crash the last run left behind: kept for the page to report, and if it came within 30 seconds of the player opening (or is in the player or
    // its libraries) the Kino Player is switched off on this device, so the next Play uses the web player instead of closing the app again
    private void takeJavaCrash() {
        android.content.SharedPreferences sp = getSharedPreferences("kino", MODE_PRIVATE);
        String c = sp.getString("javaCrash", null);
        if (c == null) return;
        sp.edit().remove("javaCrash").apply();
        try {
            JSONObject j = new JSONObject(c);
            if (System.currentTimeMillis() - j.optLong("t") > 86400000L) return;
            javaCrash = c;
            String s = j.optString("stack");
            long gap = j.optLong("t") - sp.getLong("playerAt", 0);
            boolean soon = gap >= 0 && gap < 30000;
            if (soon || s.contains("PlayerActivity") || s.contains("androidx.media3")) sp.edit().putBoolean("playerBroken", true).apply();
        } catch (Exception ignored) { }
    }

    private boolean detectTv() {
        UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        PackageManager pm = getPackageManager();
        return (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION)
                || pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
                || pm.hasSystemFeature("amazon.hardware.fire_tv");
    }

    private boolean isKino(Uri u) {
        Uri home = Uri.parse(HOME);
        return u != null && "https".equals(u.getScheme()) && home.getHost() != null && home.getHost().equalsIgnoreCase(u.getHost())
                && u.getUserInfo() == null && u.getPort() == -1 && !u.toString().contains("\\");
    }

    // For links other apps send in. Android and chromium read some odd urls differently (a backslash before an @ for one), so
    // these are checked as plain text, it has to start with the real address
    private boolean isKinoLink(Uri u) {
        if (u == null) return false;
        String s = u.toString();
        return (s.equals(HOME.substring(0, HOME.length() - 1)) || s.startsWith(HOME)) && !s.contains("\\") && isKino(u);
    }

    private void setupWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // The web app looks for these to switch on tv navigation and the native extras
        s.setUserAgentString(s.getUserAgentString() + " KinoAndroid/" + BuildConfig.VERSION_NAME + (isTv ? " KinoTV" : ""));

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new KinoBridge(this), "KinoAndroid");
        if (Build.VERSION.SDK_INT >= 26) web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (isKino(u)) return false;
                // Only a real tap on the page can leave the app, not a script or a frame inside an embed
                if (!req.isForMainFrame() || !req.hasGesture()) return true;
                // And only to normal web links, no intent: or file: or market: tricks
                String sc = u.getScheme();
                if (!"https".equals(sc) && !"http".equals(sc)) return true;
                // Anything that isnt kino (like the imdb or addon links) opens in the normal browser
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush();
                // The blank page from while the player was open shouldnt be something back can go to
                if (clearHistoryNext && url != null && !url.startsWith("about:")) { clearHistoryNext = false; view.clearHistory(); }
            }

            // The page crashed, or android killed it to free memory (old fire tv sticks do this on big pages). Without
            // this the whole app closes, now it swaps in a fresh webview and opens the same page again
            @Override
            @android.annotation.TargetApi(26)
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                String url = view.getUrl();
                // Kept so the page can tell the server what happened once its back, to find which pages are too heavy
                try {
                    android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                    android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    lastCrash = new JSONObject().put("url", url).put("crashed", detail.didCrash())
                            .put("free_mb", mi.availMem / 1048576).put("total_mb", mi.totalMem / 1048576)
                            .put("device", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE).toString();
                } catch (Exception ignored) { }
                recreateWeb(url != null && isKino(Uri.parse(url)) ? url : HOME);
                Toast.makeText(MainActivity.this, detail.didCrash() ? "Kino had a problem and reloaded" : "Kino reloaded to free up memory", Toast.LENGTH_SHORT).show();
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) {
                    loadFailed = true;
                    showOffline();
                }
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // The player asks for full screen, the webview hands over a view to show on top of everything
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullView != null) { callback.onCustomViewHidden(); return; }
                fullView = view;
                fullCallback = callback;
                root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                hideSystemBars();
            }

            @Override
            public void onHideCustomView() {
                if (fullView == null) return;
                root.removeView(fullView);
                fullView = null;
                if (fullCallback != null) fullCallback.onCustomViewHidden();
                fullCallback = null;
                if (!isTv) showSystemBars();
            }
        });

        web.setDownloadListener((url, userAgent, disposition, mime, length) -> download(url, userAgent, disposition, mime));
    }

    private void recreateWeb(String url) {
        WebView old = web;
        ViewGroup.LayoutParams lp = old.getLayoutParams();
        root.removeView(old);
        old.destroy();
        if (fullView != null) { root.removeView(fullView); fullView = null; fullCallback = null; }
        // The page that said it was playing is gone, so the screen is allowed to sleep again
        playing = false;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        root.addView(web, 0, lp);
        setupWebView();
        web.loadUrl(url);
        web.requestFocus();
    }

    private void showOffline() {
        String html = "<html><head><meta name='viewport' content='width=device-width, initial-scale=1'><style>"
                + "body{margin:0;height:100vh;display:grid;place-items:center;background:#000;color:#fff;font-family:sans-serif;text-align:center}"
                + "h1{font-size:22px;margin:0 0 8px}p{color:#999;margin:0 0 24px;padding:0 24px}"
                + "button{font-size:17px;font-weight:600;padding:12px 28px;border-radius:12px;border:0;background:#fff;color:#000;margin:6px}"
                + "button.two{background:#2c2c2e;color:#fff}"
                + "button:focus{outline:3px solid #0a84ff;outline-offset:3px}</style></head><body><div>"
                + "<h1>Kino can't be reached</h1><p>Check your internet connection, then try again. Films you downloaded still play.</p>"
                + "<button autofocus onclick='KinoAndroid.retry()'>Try Again</button>"
                + (isTv ? "" : "<button class='two' onclick='KinoAndroid.openDownloads()'>Open Downloads</button>") + "</div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    // Downloads go through androids download manager with the kino cookies so they work for allowed devices
    private void download(String url, String ua, String disposition, String mime) {
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String name = URLUtil.guessFileName(url, disposition, mime);
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null) r.addRequestHeader("Cookie", ck);
            r.addRequestHeader("User-Agent", ua);
            r.setTitle(name);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            dm.enqueue(r);
            Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Couldn't start the download", Toast.LENGTH_SHORT).show();
        }
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                getWindow().getDecorView();  // the window's controls only exist once its decor view does (see PlayerActivity.hideBars)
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

    private void showSystemBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    void js(String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    // Back first asks the page (closes a popup, the player or the profile menu), then goes back a page, then leaves
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // The page is still loading again after the player: this Back is for the page and waits for it (it used to walk the WebView's history, back to the
        // blank page, so the player needed a second Back)
        if (restoring) { pendingBack = true; return; }
        if (fullView != null) {
            web.evaluateJavascript("document.fullscreenElement && document.exitFullscreen()", null);
            return;
        }
        if (loadFailed) { super.onBackPressed(); return; }
        // A back that was really for the player that just closed is ignored, otherwise the title page went back to Home
        if (System.currentTimeMillis() - playerClosed < 700) return;
        web.evaluateJavascript("window.kinoBack ? window.kinoBack() : false", result -> {
            if ("true".equals(result)) return;
            if (web.canGoBack()) web.goBack();
            else if (isTv) finish();
            else moveTaskToBack(true);
        });
    }

    // Play, pause and skip buttons on tv remotes and headphones
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (e.getAction() == KeyEvent.ACTION_DOWN) {
            String cmd = null;
            switch (e.getKeyCode()) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                case KeyEvent.KEYCODE_HEADSETHOOK: cmd = "playpause"; break;
                case KeyEvent.KEYCODE_MEDIA_PLAY: cmd = "play"; break;
                case KeyEvent.KEYCODE_MEDIA_PAUSE: cmd = "pause"; break;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                case KeyEvent.KEYCODE_MEDIA_SKIP_FORWARD:
                case KeyEvent.KEYCODE_MEDIA_NEXT: cmd = "forward"; break;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                case KeyEvent.KEYCODE_MEDIA_SKIP_BACKWARD:
                case KeyEvent.KEYCODE_MEDIA_PREVIOUS: cmd = "back"; break;
                case KeyEvent.KEYCODE_MEDIA_STOP: cmd = "stop"; break;
                case KeyEvent.KEYCODE_SEARCH: js("location.hash = '#/search'"); return true;
            }
            if (cmd != null) { js("window.kinoMedia && window.kinoMedia('" + cmd + "')"); return true; }
        }
        return super.dispatchKeyEvent(e);
    }

    // Leaving the app while something plays shrinks it to picture in picture on phones and tablets
    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (playing && !isTv && Build.VERSION.SDK_INT >= 26 && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
            try {
                enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(new Rational(16, 9)).build());
            } catch (IllegalStateException ignored) { }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPip, newConfig);
        js("window.kinoPip && window.kinoPip(" + inPip + ")");
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PLAYER_REQUEST) {
            playerClosed = System.currentTimeMillis();
            playerUp = false;
            // The page was let go while the player was open: it loads again now. Until it is ready the screen shows it as it was and Back waits
            if (parkedUrl != null) {
                restoring = true;
                if (snap != null) { snapView.setImageBitmap(snap); snapView.setVisibility(View.VISIBLE); }
                web.postDelayed(this::pageReady, 12000);   // never longer than this, whatever the page does
            }
            // Tells the page where the player got to, so it can refresh progress or start the next episode
            String r = data != null ? data.getStringExtra("result") : null;
            playerResult(r);
            return;
        }
        if (request != VOICE_REQUEST) return;
        String text = "";
        if (result == RESULT_OK && data != null) {
            ArrayList<String> got = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (got != null && !got.isEmpty()) text = got.get(0);
        }
        js("window.kinoVoice && window.kinoVoice(" + JSONObject.quote(text) + ")");
    }

    private void playerResult(String r) {
        if (parkedUrl != null) {
            // The page was let go while playing, it opens again and picks the result up itself
            pendingResult = r;
            clearHistoryNext = true;
            web.loadUrl(parkedUrl);
            parkedUrl = null;
            return;
        }
        js("window.kinoNativeDone && window.kinoNativeDone(" + (r != null ? r : "null") + ")");
    }

    /** A picture of the page as it is now, for after the player (taken only where the page is let go, half size), then go on with what was asked */
    void snapshotThen(Runnable go) {
        snap = null;
        if (Build.VERSION.SDK_INT < 26 || !lowMemory() || web.getWidth() <= 0 || web.getHeight() <= 0) { go.run(); return; }
        try {
            final android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(Math.max(1, root.getWidth() / 2), Math.max(1, root.getHeight() / 2), android.graphics.Bitmap.Config.ARGB_8888);
            android.view.PixelCopy.request(getWindow(), b, result -> { snap = result == android.view.PixelCopy.SUCCESS ? b : null; go.run(); }, new android.os.Handler(android.os.Looper.getMainLooper()));
        } catch (RuntimeException e) {
            go.run();
        }
    }

    /** The page is back and has drawn what it should (the page says so, or 12 seconds went by): the picture goes, and a Back that was pressed meanwhile happens now */
    void pageReady() {
        if (!restoring) return;
        restoring = false;
        snapView.setVisibility(View.GONE);
        snapView.setImageBitmap(null);
        snap = null;
        if (pendingBack) { pendingBack = false; onBackPressed(); }
    }

    /** Something the player tells the page (5.3): the first picture is up. A page without kinoNativeEvent ignores it */
    void nativeEvent(String json) { js("window.kinoNativeEvent && window.kinoNativeEvent(" + json + ")"); }

    /** Lets the page go while the player is open on a low memory tv, it comes back after */
    void parkSoon() {
        // Only while the player is still open: a player closed within those 1.5 s (Back on its loading screen, a source that failed at once) used
        // to have the page let go after it had closed, and the TV was left on a black page with nothing to bring it back
        if (lowMemory()) web.postDelayed(() -> {
            if (!isFinishing() && parkedUrl == null && playerUp) {
                parkedUrl = web.getUrl();
                web.loadUrl("about:blank");
            }
        }, 1500);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Uri data = intent.getData();
        if (data != null && isKinoLink(data)) web.loadUrl(data.toString());
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        // While the page is let go for the player its url is about:blank, so keep the real one or coming back would be a black screen
        if (parkedUrl != null) out.putString("parked", parkedUrl);
        else web.saveState(out);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
        if (!isInPip()) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (isTv) hideSystemBars();
        if (updater.pending != null && Build.VERSION.SDK_INT >= 26) {
            if (getPackageManager().canRequestPackageInstalls()) updater.start(updater.pending);
            else { updater.pending = null; js("window.kinoUpdate && window.kinoUpdate({state:'denied'})"); }
        }
    }

    @Override
    protected void onDestroy() {
        root.removeAllViews();
        web.destroy();
        super.onDestroy();
    }

    private boolean isInPip() {
        return Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
    }
}
