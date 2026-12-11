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

/** Updating the app itself: downloads the newer app from the server (only the real /app download, no redirects), checks it is a newer Kino signed with the
 *  same key, and hands it to androids installer. The page shows the progress (window.kinoUpdate) */
final class AppUpdater {
    private final MainActivity a;

    AppUpdater(MainActivity a) { this.a = a; }

    String pending;
    private final java.util.concurrent.atomic.AtomicBoolean updating = new java.util.concurrent.atomic.AtomicBoolean(false);

    void start(String path) {
        // Android only lets an app install updates once its been allowed to, the first time that setting gets opened
        if (Build.VERSION.SDK_INT >= 26 && !a.getPackageManager().canRequestPackageInstalls()) {
            pending = path;
            a.js("window.kinoUpdate && window.kinoUpdate({state:'permission'})");
            try {
                a.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + a.getPackageName())));
            } catch (ActivityNotFoundException e) {
                a.js("window.kinoUpdate && window.kinoUpdate({state:'error', message:'This device has no setting for installing apps'})");
            }
            return;
        }
        pending = null;
        // Two downloads at once would write the same file
        if (!updating.compareAndSet(false, true)) return;
        String url = Uri.parse(a.HOME).buildUpon().path(path).build().toString();
        String ua = a.web.getSettings().getUserAgentString();
        new Thread(() -> {
            try {
                java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                // No redirects, the cookie would go along to wherever it pointed
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("User-Agent", ua);
                String cookie = CookieManager.getInstance().getCookie(url);
                if (cookie != null) c.setRequestProperty("Cookie", cookie);
                c.setConnectTimeout(20000);
                c.setReadTimeout(60000);
                if (c.getResponseCode() != 200) throw new Exception("The server said " + c.getResponseCode());
                long total = c.getContentLengthLong(), got = 0;
                java.io.File dir = new java.io.File(a.getCacheDir(), "updates");
                dir.mkdirs();
                java.io.File apk = new java.io.File(dir, "kino.apk");
                java.io.File part = new java.io.File(dir, "kino.apk.part");
                int last = -1;
                try (java.io.InputStream in = c.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        got += n;
                        int pct = total > 0 ? (int) (got * 100 / total) : -1;
                        if (pct != last) { last = pct; a.js("window.kinoUpdate && window.kinoUpdate({state:'downloading', progress:" + pct + "})"); }
                    }
                }
                if (total > 0 && got != total) throw new Exception("The download got cut off, try again");
                // Android would refuse a wrong one anyway, but say so here instead of a vague installer error
                String bad = check(part);
                if (bad != null) { part.delete(); throw new Exception(bad); }
                if (!part.renameTo(apk)) throw new Exception("Couldn't save the update");
                a.runOnUiThread(() -> {
                    Uri uri = UpdateProvider.uri(a);
                    Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    a.js("window.kinoUpdate && window.kinoUpdate({state:'installing'})");
                    try { a.startActivity(i); }
                    catch (ActivityNotFoundException e) { a.js("window.kinoUpdate && window.kinoUpdate({state:'error', message:'No installer on this device'})"); }
                });
            } catch (Exception e) {
                String m = e.getMessage() == null ? "Download failed" : e.getMessage();
                a.js("window.kinoUpdate && window.kinoUpdate({state:'error', message:" + JSONObject.quote(m) + "})");
            } finally {
                updating.set(false);
            }
        }).start();
    }

    /** Looks inside the downloaded apk, returns what is wrong with it or null when it is a newer Kino with the same signing key */
    private String check(java.io.File f) {
        PackageManager pm = a.getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        android.content.pm.PackageInfo got = pm.getPackageArchiveInfo(f.getPath(), flags);
        if (got == null) return "That isn't a valid app file";
        if (!a.getPackageName().equals(got.packageName)) return "That isn't the Kino app";
        long code = Build.VERSION.SDK_INT >= 28 ? got.getLongVersionCode() : got.versionCode;
        if (code <= BuildConfig.VERSION_CODE) return "That isn't a newer version";
        try {
            android.content.pm.PackageInfo mine = pm.getPackageInfo(a.getPackageName(), flags);
            android.content.pm.Signature[] a, b;
            if (Build.VERSION.SDK_INT >= 28) {
                if (got.signingInfo == null || mine.signingInfo == null) return "Couldn't check who signed the update";
                a = got.signingInfo.getApkContentsSigners();
                b = mine.signingInfo.getApkContentsSigners();
            } else {
                a = got.signatures;
                b = mine.signatures;
            }
            if (a == null || b == null || a.length == 0 || !java.util.Arrays.equals(a, b)) return "The update isn't signed with the same key as this app";
        } catch (Exception e) {
            return "Couldn't check who signed the update";
        }
        return null;
    }
}
