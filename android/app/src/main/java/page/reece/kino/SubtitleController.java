package page.reece.kino;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * The subtitles of the player, the same as the web player's: the list is the server's (the file's own, the embedded ones and the addons'), whichever one is
 * picked is loaded from the server as WebVTT and drawn here for both engines, so the delay (later or earlier, per file, kept on this device) and the looks
 * (size, colour, background, how high, from the profile and saved back to it) work the same everywhere. The words go on the player's own text view
 */
final class SubtitleController {
    /** What the controller needs from the player */
    interface Host {
        String fid();

        double posSeconds();

        void toast(String text);

        void log(String line);

        /** One answer of the server: code and text (no exception for 202 and 4xx) */
        PlayerState.Resp fetch(String path) throws Exception;

        /** Saves profile settings (PUT /api/profile with {prefs: ...}) */
        void saveProfilePrefs(JSONObject prefs);

        void runOnUi(Runnable r);

        /** The menu (if open) and the bar redraw themselves */
        void changed();

        float density();

        int screenWidthPx();

        int screenHeightPx();
    }

    private final Host h;
    private final TextView view;
    private final SharedPreferences store;
    private JSONArray subs = new JSONArray();
    private String subId;
    private volatile List<Vtt.Cue> cues;
    private double delay;
    private final String[] look = new String[4];
    private String shown = "";
    private int loadToken;
    private long saveAt;

    SubtitleController(Host h, TextView view, SharedPreferences store) {
        this.h = h;
        this.view = view;
        this.store = store;
    }

    /** A new video: its subtitles, the profile's looks and language, this file's delay. The subtitles of the profile's language start by themselves */
    void start(JSONArray list, JSONObject prefs, String subLang) {
        subs = list == null ? new JSONArray() : list;
        cues = null;
        subId = null;
        shown = "";
        loadToken++;
        look[0] = prefs.optString("sub_size", SubLook.defaultOf("size"));
        look[1] = prefs.optString("sub_color", SubLook.defaultOf("color"));
        look[2] = prefs.optString("sub_bg", SubLook.defaultOf("bg"));
        look[3] = prefs.optString("sub_pos", SubLook.defaultOf("pos"));
        delay = store.getFloat("subDelay:" + h.fid(), 0f);
        applyLook();
        view.setVisibility(View.GONE);
        if (!subLang.isEmpty()) {
            for (int i = 0; i < subs.length(); i++) {
                JSONObject s = subs.optJSONObject(i);
                if (s == null || s.optBoolean("forced")) continue;
                String lang = s.optString("lang"), label = s.optString("label");
                if (lang.equalsIgnoreCase(subLang) || lang.toLowerCase().startsWith(subLang.toLowerCase()) || label.toLowerCase().startsWith(subLang.toLowerCase())) {
                    select(s.optString("id"), true);
                    break;
                }
            }
        }
    }

    JSONArray list() { return subs; }

    /** More subtitles that came in after the start (the addons' take a while): added to the end of the list */
    void add(JSONArray more) {
        for (int i = 0; more != null && i < more.length(); i++) subs.put(more.opt(i));
        h.changed();
    }

    String selected() { return subId; }

    double delay() { return delay; }

    String lookValue(String key) {
        for (int i = 0; i < SubLook.KEYS.length; i++) if (SubLook.KEYS[i].equals(key)) return look[i];
        return "";
    }

    /** Turns the subtitles off (id null) or on with this one. quiet: no "Subtitles on" toast (the profile's language picked by itself) */
    void select(String id, boolean quiet) {
        subId = id;
        cues = null;
        shown = "";
        view.setVisibility(View.GONE);
        final int token = ++loadToken;
        h.changed();
        if (id == null) { h.log("subs off"); return; }
        final String fid = h.fid();
        new Thread(() -> {
            for (int i = 0; i < 120 && token == loadToken; i++) {
                try {
                    PlayerState.Resp r = h.fetch("/api/subs/" + fid + "/" + id);
                    if (token != loadToken) return;
                    if (r.code == 202) {
                        if (i == 0) h.runOnUi(() -> h.toast("Preparing subtitles. For big files this can take a few minutes."));
                        Thread.sleep(5000);
                        continue;
                    }
                    if (r.code >= 400) { h.runOnUi(() -> h.toast("Those subtitles couldn't be loaded")); return; }
                    final List<Vtt.Cue> parsed = Vtt.parse(r.body);
                    h.runOnUi(() -> {
                        if (token != loadToken) return;
                        cues = parsed;
                        h.log("subs on " + id + " cues " + parsed.size());
                        if (!quiet) h.toast("Subtitles on");
                        tick();
                    });
                    return;
                } catch (Exception e) {
                    h.runOnUi(() -> h.toast("Those subtitles couldn't be loaded"));
                    return;
                }
            }
        }).start();
    }

    /** Called every quarter second: the words that belong at this time (playing time minus the delay) */
    void tick() {
        List<Vtt.Cue> c = cues;
        String now = c == null ? "" : Vtt.at(c, h.posSeconds() - delay);
        if (now.equals(shown)) return;
        shown = now;
        if (now.isEmpty()) view.setVisibility(View.GONE);
        else { view.setText(now); view.setVisibility(View.VISIBLE); }
        h.log("subs text " + (now.isEmpty() ? "-" : now.replace('\n', ' ')));
    }

    /** Shows the subtitles later (+) or earlier (-) by d seconds, 0 puts it back. Kept for this file on this device */
    void changeDelay(double d) {
        delay = Vtt.nextDelay(delay, d);
        if (delay == 0) store.edit().remove("subDelay:" + h.fid()).apply();
        else store.edit().putFloat("subDelay:" + h.fid(), (float) delay).apply();
        shown = "\u0000";   // drawn again whatever it said
        tick();
        h.log("subs delay " + Vtt.delayLabel(delay));
        h.changed();
    }

    /** The next value of one look (size, colour, background, position), drawn now and saved to the profile a moment after the last change */
    void cycleLook(String key) {
        for (int i = 0; i < SubLook.KEYS.length; i++) {
            if (SubLook.KEYS[i].equals(key)) look[i] = SubLook.next(key, look[i], 1);
        }
        applyLook();
        h.log("subs look " + key + " " + lookValue(key));
        final long at = saveAt = System.currentTimeMillis();
        view.postDelayed(() -> {
            if (at != saveAt) return;
            try {
                h.saveProfilePrefs(new JSONObject().put("sub_size", look[0]).put("sub_color", look[1]).put("sub_bg", look[2]).put("sub_pos", look[3]));
            } catch (Exception ignored) { }
        }, 600);
        h.changed();
    }

    /** Size, colour, background and height on the text view, like the web player's CSS for the same four choices */
    private void applyLook() {
        float widthDp = h.screenWidthPx() / h.density();
        view.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, SubLook.sizeDp(look[0], widthDp));
        view.setTextColor(SubLook.color(look[1]));
        if ("box".equals(look[2])) {
            GradientDrawable g = new GradientDrawable();
            g.setColor(0x8C000000);
            g.setCornerRadius(6 * h.density());
            view.setBackground(g);
            view.setShadowLayer(2 * h.density(), 0, h.density(), 0xCC000000);
        } else {
            view.setBackground(null);
            // shadow: a strong dark halo, none: just a light shadow
            float r = ("shadow".equals(look[2]) ? 5 : 2) * h.density();
            view.setShadowLayer(r, 0, h.density(), "shadow".equals(look[2]) ? 0xFF000000 : 0xCC000000);
        }
        if (view.getLayoutParams() instanceof FrameLayout.LayoutParams) {
            FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) view.getLayoutParams();
            int low = (int) (48 * h.density());
            p.bottomMargin = "high".equals(look[3]) ? low + (int) (h.screenHeightPx() * 0.16f) : low;
            view.setLayoutParams(p);
        }
        view.setPadding((int) (10 * h.density()), (int) (3 * h.density()), (int) (10 * h.density()), (int) (3 * h.density()));
    }
}
