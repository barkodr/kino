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

/** What the web page can call as window.KinoAndroid: the app's version, the player and its choices, what this device decodes, playing a video in the
 *  app's player, the player's last result, voice search, keeping the screen on while something plays, the offline page */
final class KinoBridge {
    private final MainActivity a;

    KinoBridge(MainActivity a) { this.a = a; }


        @JavascriptInterface public boolean isTv() { return a.isTv; }
        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }
        // The player picked in Settings: "exo" (Kino player) or "android" (the device's own), the web player is chosen on the page itself
        @JavascriptInterface public String player() { return a.getSharedPreferences("kino", Context.MODE_PRIVATE).getString("engine", "exo"); }
        @JavascriptInterface public void setPlayer(String v) { if ("exo".equals(v) || "android".equals(v)) a.getSharedPreferences("kino", Context.MODE_PRIVATE).edit().putString("engine", v).apply(); }
        @JavascriptInterface public int versionCode() { return BuildConfig.VERSION_CODE; }
        // What this device's video decoders can do (5.4), see Caps. The page sends it to the server, which converts what this device can't show
        @JavascriptInterface public String videoCaps() { return Caps.json(a); }
        // Surround sound (5.5): the page's Settings, Playback choice (auto, off, 6 for 5.1, 8 for 7.1) is kept here for the app's player, which asks the server itself
        @JavascriptInterface public void setSurround(String v) { if ("auto".equals(v) || "off".equals(v) || "6".equals(v) || "8".equals(v)) a.getSharedPreferences("kino", Context.MODE_PRIVATE).edit().putString("surround", v).apply(); }
        @JavascriptInterface public int audioChannels() { return Caps.wantChannels(a); }

        // Downloads the newer app from the server and opens androids installer for it
        @JavascriptInterface
        public void installUpdate(String path) {
            // Only the real app download, a page (or an embed frame) cant point it anywhere else
            if (!"/app".equals(path)) return;
            a.runOnUiThread(() -> a.updater.start(path));
        }

        // Plays a video in the native player (exoplayer) instead of the web one, the page hands over everything it needs
        @JavascriptInterface
        public void playNative(String json) {
            a.runOnUiThread(() -> {
                boolean inPlace = false;
                try { inPlace = new JSONObject(json).optBoolean("inPlace"); } catch (Exception ignored) { }
                // Pressing play twice quickly would open two players. Only while one is really open: a source that failed straight away and the page
                // moving on to the next one within 2.5 s used to be dropped here, and the page sat on its loading screen for good
                if (a.playerUp && System.currentTimeMillis() - a.playerOpened < 2500) return;
                a.playerOpened = System.currentTimeMillis();
                a.playerUp = true;
                final Intent i = new Intent(a, PlayerActivity.class).putExtra(PlayerActivity.EXTRA, json);
                // When the player was opened, so a crash soon after can be put down to it
                a.getSharedPreferences("kino", Context.MODE_PRIVATE).edit().putLong("playerAt", System.currentTimeMillis()).commit();
                // On low memory tvs a picture of the page is taken first: it is what shows when the player closes and the page loads again
                a.snapshotThen(() -> {
                    a.startActivityForResult(i, a.PLAYER_REQUEST);
                    // On low memory tvs the page behind the player is let go while the video plays, it's the biggest
                    // thing in memory and android kills it (or the player) when both are there. It comes back after
                    a.parkSoon();
                });
            });
        }

        // The page says it has loaded again after the player and drawn what it should (the picture of the page that covers it can go)
        @JavascriptInterface
        public void pageReady() {
            a.runOnUiThread(a::pageReady);
        }

        // Whether the app's player is open right now (5.3). The page checks after handing a video over, a handover that never opened is not waited on
        @JavascriptInterface
        public boolean playerOpen() { return a.playerUp; }

        // What crashed the app last time, once (the page tells the server), and whether the player crashed on this device: then videos use the web player
        @JavascriptInterface
        public String javaCrash() {
            String c = a.javaCrash;
            a.javaCrash = null;
            return c;
        }

        @JavascriptInterface
        public boolean playerBroken() {
            return a.getSharedPreferences("kino", Context.MODE_PRIVATE).getBoolean("playerBroken", false);
        }

        @JavascriptInterface
        public void resetPlayer() {
            a.getSharedPreferences("kino", Context.MODE_PRIVATE).edit().putBoolean("playerBroken", false).apply();
        }

        @JavascriptInterface
        public String lastCrash() {
            String c = a.lastCrash;
            a.lastCrash = null;
            return c;
        }

        // The page asks for the player's result after it was reloaded, see playNative
        @JavascriptInterface
        public String takeResult() {
            String r = a.pendingResult;
            a.pendingResult = null;
            return r;
        }

        @JavascriptInterface
        public boolean hasVoice() {
            return new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).resolveActivity(a.getPackageManager()) != null;
        }

        @JavascriptInterface
        public void startVoice() {
            a.runOnUiThread(() -> {
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Search Kino");
                try { a.startActivityForResult(i, a.VOICE_REQUEST); }
                catch (ActivityNotFoundException e) { Toast.makeText(a, "Voice search isn't available on this device", Toast.LENGTH_SHORT).show(); }
            });
        }

        // The player says when something is playing so the screen stays on and picture in picture knows when to kick in
        @JavascriptInterface
        public void setPlaying(boolean on) {
            a.playing = on;
            a.runOnUiThread(() -> {
                if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        // Straight to the downloads page, which Kino's service worker keeps ready for when there is no connection
        @JavascriptInterface
        public void openDownloads() {
            a.runOnUiThread(() -> { a.loadFailed = false; a.web.loadUrl(a.HOME + "#/downloads"); });
        }

        @JavascriptInterface
        public void retry() {
            a.runOnUiThread(() -> { a.loadFailed = false; a.web.loadUrl(a.HOME); });
        }
}
