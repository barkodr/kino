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
 * Kino's player screen, one layer of it: Up Next and Skip Intro: the cards at the end and at the start of an episode.
 * The player is a chain of layers (PlayerState, PlayerUi, PlayerLoader, PlayerControls, PlayerUpNext, PlayerDialogs, PlayerMenus, PlayerEngine, PlayerEvents,
 * PlayerWatch, PlayerSession, PlayerActivity), each one adds one concern on the one below it. A layer calls what a layer above it does through the
 * abstract methods at its top.
 */
abstract class PlayerUpNext extends PlayerControls {
    // ---- done by the layers above
    abstract void done();
    abstract void done(String error);



    void buildUpNext() {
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
   // Sound Output picked in the Audio menu for this video (2, 6 or 8), 0 follows the device

    /** The Up Next card's name and picture, from the next episode the info names (the info arrives after the screen is built) */
    void fillUpNext() {
        JSONObject n = info == null ? null : info.optJSONObject("next");
        if (n == null || unName == null) return;
        String ep = n.isNull("season") ? "" : "S" + n.optInt("season") + ", E" + n.optInt("episode");
        unName.setText(ep + (n.optString("name").isEmpty() || n.isNull("name") ? "" : "  " + n.optString("name")));
        String thumb = n.optString("thumbnail");
        if (!thumb.isEmpty() && !"null".equals(thumb)) loadImage(img(thumb, false, 480), unThumb::setImageBitmap);
    }


    void checkIntro(double p) {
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


    void skipIntro() {
        JSONObject intro = info.optJSONObject("intro");
        if (intro == null) return;
        introSkipped = true;
        skip.setVisibility(View.GONE);
        seekTo(intro.optDouble("end"));
    }


    // Up next with a countdown like netflix, during the credits or the last 25 seconds
    void checkUpNext(double p, double d) {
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


    final Runnable countdown = new Runnable() {
        @Override public void run() {
            if (upNext.getVisibility() != View.VISIBLE) return;
            if (upNextLeft < 0) { unLeft.setText("Next Episode"); return; }
            unLeft.setText("Next episode in " + upNextLeft);
            if (upNextLeft == 0) { ended = true; done(); return; }
            if (eng.playing()) upNextLeft--;
            h.postDelayed(this, 1000);
        }
    };
}
