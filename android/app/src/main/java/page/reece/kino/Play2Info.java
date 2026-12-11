package page.reece.kino;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * What the player needs to start a video, made from what the server's play call (/api/play2) says is ready. The page used to work this out and hand it
 * over (nativePlay in app.js); now the player asks the server by itself, so this is the same work done here: the url to open, the title lines, the audio
 * track to start on (by language, surround first on a screen that asked for it), the subtitle files, and the flags the player's start logic goes by.
 */
final class Play2Info {
    private Play2Info() { }

    private static final Map<String, String[]> LANG = new HashMap<>();
    private static final Set<String> SMALL = new HashSet<>(Arrays.asList("a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "vs"));
    private static final List<String> SAFE_CODECS = Arrays.asList("h264", "hevc", "av1", "vp9", "mpeg4", "mpeg2video", "vp8");

    static {
        String[][] l = {{"English", "en", "eng"}, {"German", "de", "ger", "deu"}, {"French", "fr", "fre", "fra"}, {"Spanish", "es", "spa"}, {"Italian", "it", "ita"},
                {"Dutch", "nl", "dut", "nld"}, {"Polish", "pl", "pol"}, {"Portuguese", "pt", "por"}, {"Russian", "ru", "rus"}, {"Japanese", "ja", "jpn"},
                {"Korean", "ko", "kor"}, {"Chinese", "zh", "chi", "zho"}, {"Swedish", "sv", "swe"}, {"Danish", "da", "dan"}, {"Norwegian", "no", "nor"},
                {"Finnish", "fi", "fin"}, {"Turkish", "tr", "tur"}, {"Arabic", "ar", "ara"}, {"Hindi", "hi", "hin"}};
        for (String[] r : l) LANG.put(r[0], Arrays.copyOfRange(r, 1, r.length));
    }

    /** English to en and so on, exoplayer matches tracks by these codes */
    static String langCode(String l) {
        if (l == null || l.isEmpty() || "null".equals(l)) return "";
        String[] c = LANG.get(l);
        if (c == null) c = LANG.get(l.split(" ")[0]);
        if (c != null) return c[0];
        return l.length() <= 3 ? l.toLowerCase(Locale.ROOT) : "";
    }

    /** A title that comes in capitals (some addons) is written like a title */
    static String nice(String t) {
        if (t == null || t.isEmpty() || !t.equals(t.toUpperCase(Locale.ROOT)) || !Pattern.compile("[A-Z]{3}").matcher(t).find()) return t == null ? "" : t;
        StringBuilder b = new StringBuilder();
        String[] w = t.toLowerCase(Locale.ROOT).split(" ");
        for (int i = 0; i < w.length; i++) {
            if (i > 0) b.append(' ');
            b.append(i > 0 && SMALL.contains(w[i]) || w[i].isEmpty() ? w[i] : Character.toUpperCase(w[i].charAt(0)) + w[i].substring(1));
        }
        return b.toString();
    }

    static String epLabel(int s, int e) { return "S" + s + ", E" + e; }

    /** The audio track to start on: the profile's language first (the surround one on a screen that asked for it, never a commentary track) */
    static int pickAudio(JSONObject info, String want, int wantCh) {
        JSONArray a = info.optJSONArray("audio");
        int def = info.optInt("default_audio", 0);
        if (a == null || a.length() < 2) return def;
        if (want == null || want.isEmpty()) {
            JSONObject d = byN(a, def);
            JSONArray same = new JSONArray();
            for (int i = 0; i < a.length(); i++) if (d != null && a.optJSONObject(i).optString("lang").equals(d.optString("lang"))) same.put(a.optJSONObject(i));
            int sp = surround(same, wantCh);
            return sp >= 0 ? sp : def;
        }
        String[] codes = LANG.containsKey(want) ? LANG.get(want) : new String[0];
        JSONArray hits = new JSONArray();
        for (int i = 0; i < a.length(); i++) if (has(a.optJSONObject(i), want, codes)) hits.put(a.optJSONObject(i));
        int sp = hits.length() > 0 ? surround(hits, wantCh) : -1;
        if (sp >= 0) return sp;
        for (int i = 0; i < hits.length(); i++) if (!isCommentary(hits.optJSONObject(i))) return hits.optJSONObject(i).optInt("n");
        return hits.length() > 0 ? hits.optJSONObject(0).optInt("n") : def;
    }

    private static boolean has(JSONObject x, String want, String[] codes) {
        String l = x.optString("lang").toLowerCase(Locale.ROOT), lab = x.optString("label").toLowerCase(Locale.ROOT), w = want.toLowerCase(Locale.ROOT);
        if (l.equals(w) || Arrays.asList(codes).contains(l)) return true;
        if (lab.contains(w)) return true;
        for (String c : codes) if (Pattern.compile("(^|[^a-z])" + c + "([^a-z]|$)").matcher(lab).find()) return true;
        return false;
    }

    private static boolean isCommentary(JSONObject x) { return x.optString("label").toLowerCase(Locale.ROOT).contains("comment"); }

    private static JSONObject byN(JSONArray a, int n) {
        for (int i = 0; i < a.length(); i++) if (a.optJSONObject(i).optInt("n") == n) return a.optJSONObject(i);
        return null;
    }

    /** The track with the most channels (3 or more) among the ones given, only when the screen asked for 5.1 or 7.1 */
    private static int surround(JSONArray pool, int wantCh) {
        if (wantCh < 6) return -1;
        JSONObject best = null;
        for (int i = 0; i < pool.length(); i++) {
            JSONObject x = pool.optJSONObject(i);
            if (isCommentary(x)) continue;
            if (best == null || x.optInt("channels") > best.optInt("channels")) best = x;
        }
        return best != null && best.optInt("channels") >= 3 ? best.optInt("n") : -1;
    }

    /** A picture this device cant show without the server's help: forces the converted stream from the start */
    static boolean forceHls(JSONObject v) {
        if (v == null || v.isNull("codec") || v.optString("codec").isEmpty()) return false;
        String c = v.optString("codec");
        if (!SAFE_CODECS.contains(c)) return true;
        if (c.equals("h264") && (v.optInt("bits") > 8 || Pattern.compile("\\b10\\b").matcher(v.optString("profile")).find())) return true;
        return v.optBoolean("dovi") && v.optInt("dv_profile") == 5;
    }

    /**
     * The start info the player runs on. ready is the server's `ready` (fid, from, info, sources, next), launch what the page sent when it opened the player
     * (the title and pictures the loading screen already shows, the spec to play), extraSubs the addons' subtitles (looked up by the caller, they can be slow)
     */
    static JSONObject build(JSONObject ready, JSONObject launch, int wantCh, JSONArray extraSubs, String play2Id) throws JSONException {
        JSONObject info = ready.getJSONObject("info");
        String fid = ready.getString("fid");
        JSONObject prefs = info.optJSONObject("prefs") != null ? info.optJSONObject("prefs") : new JSONObject();
        boolean stream = info.optBoolean("stream");
        JSONObject n = info.optJSONObject("next");
        JSONArray sources = ready.optJSONArray("sources") != null ? ready.optJSONArray("sources") : new JSONArray();
        int others = 0;
        for (int i = 0; i < sources.length(); i++) if (!fid.equals(sources.optJSONObject(i).optString("id"))) others++;

        // Title lines: the show's name, and under it the episode
        String title = launch != null && !launch.optString("title").isEmpty() ? launch.optString("title") : info.optString("show", "").isEmpty() ? info.optString("name") : info.optString("show");
        String sub = "";
        if (!info.isNull("season") && !info.isNull("episode")) {
            sub = epLabel(info.optInt("season"), info.optInt("episode"));
            String en = nice(info.optString("ep_name", ""));
            if (!en.isEmpty() && !"null".equals(en)) sub += "  " + en;
        }

        JSONObject art = new JSONObject();
        JSONObject la = launch != null ? launch.optJSONObject("art") : null, ia = info.optJSONObject("art");
        art.put("background", firstUrl(la, ia, "background")).put("logo", firstUrl(la, ia, "logo"));

        int audioN = pickAudio(info, prefs.optString("audio_lang", "English"), wantCh);
        int def = info.optInt("default_audio", 0);
        // All the subtitles of the video, the list the web player's menu shows: the file's own and the embedded ones (the server's info), then the addons' (the
        // ones in the profile's language first)
        JSONArray subs = new JSONArray();
        JSONArray is = info.optJSONArray("subs");
        for (int i = 0; is != null && i < is.length(); i++) {
            JSONObject s = is.optJSONObject(i);
            if (s == null) continue;
            subs.put(new JSONObject().put("id", s.optString("id")).put("label", s.optString("label")).put("lang", s.optString("lang")).put("kind", s.optString("kind"))
                    .put("ready", s.optBoolean("ready")).put("forced", s.optBoolean("forced")).put("source", s.isNull("source") ? "" : s.optString("source")));
        }
        String want = langCode(prefs.optString("sub_lang", ""));
        for (int pass = 0; pass < 2; pass++) {
            for (int i = 0; extraSubs != null && i < extraSubs.length() && i < 12; i++) {
                JSONObject s = extraSubs.optJSONObject(i);
                if (s == null) continue;
                boolean mine = !want.isEmpty() && langCode(s.optString("lang")).equals(want);
                if (mine != (pass == 0)) continue;
                subs.put(new JSONObject().put("id", s.optString("id")).put("label", s.optString("label")).put("lang", s.optString("lang")).put("kind", "addon")
                        .put("ready", true).put("forced", false).put("source", s.optString("source")));
            }
        }

        JSONObject video = info.optJSONObject("video") != null ? info.optJSONObject("video") : new JSONObject();
        String url = !stream ? "/api/stream/" + fid + "/direct" : (info.isNull("src") || info.optString("src").isEmpty() ? "/api/rstream/" + fid : info.optString("src"));
        // Where to start: the server's answer (the caller's own point, or where the sources say it got to), else the file's resume point
        double from = ready.optDouble("from", 0);
        if (from <= 0) from = info.optDouble("resume", 0);

        JSONObject o = new JSONObject();
        o.put("isStream", stream).put("torbox", stream && (info.isNull("src") || info.optString("src").isEmpty())).put("moreSources", stream && others > 0)
                .put("canConvert", info.optBoolean("convert")).put("art", art).put("video", video).put("credits", info.optDouble("credits", 0))
                .put("autoplay", prefs.optBoolean("autoplay", true)).put("loadStats", prefs.optBoolean("load_stats", true)).put("subSize", prefs.optString("sub_size", "m"))
                .put("titleId", info.isNull("title_id") ? JSONObject.NULL : info.opt("title_id")).put("ua", launch != null ? launch.optString("ua") : "")
                .put("fid", fid).put("url", url).put("title", title).put("sub", sub).put("inPlace", false)
                .put("start", from).put("duration", info.optDouble("duration", 0)).put("audioN", audioN).put("audioChosen", audioN != def)
                .put("audioLang", langCode(prefs.optString("audio_lang", "English"))).put("subLang", langCode(prefs.optString("sub_lang", ""))).put("subtitles", subs)
                .put("checkFake", stream && ("movie".equals(info.optString("kind")) || "series".equals(info.optString("kind")))).put("expect", info.optDouble("expect", 0))
                .put("autoNextSource", prefs.optBoolean("auto_next_source", false)).put("intro", info.isNull("intro") ? JSONObject.NULL : info.opt("intro"))
                .put("autoSkip", prefs.optBoolean("skip_intro", false)).put("stillMins", prefs.optInt("still_watching", 0)).put("dovi", video.optBoolean("dovi"))
                .put("autoErrors", prefs.optBoolean("auto_error_reports", true)).put("forceHls", forceHls(video)).put("play2Id", play2Id).put("isAdmin", info.optBoolean("is_admin"));
        if (n != null) {
            o.put("next", new JSONObject().put("id", n.isNull("id") ? JSONObject.NULL : n.opt("id")).put("video_id", n.isNull("video_id") ? JSONObject.NULL : n.opt("video_id"))
                    .put("name", n.isNull("name") ? JSONObject.NULL : nice(n.optString("name"))).put("season", n.isNull("season") ? JSONObject.NULL : n.opt("season"))
                    .put("episode", n.isNull("episode") ? JSONObject.NULL : n.opt("episode")).put("thumbnail", n.isNull("thumbnail") ? JSONObject.NULL : n.opt("thumbnail")));
        }
        // The sources, for the Sources menu: what the title page's list shows, the playing one marked
        JSONArray src = new JSONArray();
        for (int i = 0; i < sources.length() && i < 40; i++) {
            JSONObject s = sources.optJSONObject(i);
            src.put(new JSONObject().put("id", s.optString("id")).put("label", s.optString("label")).put("quality", s.optString("quality")).put("addon", s.optString("addon"))
                    .put("sound", s.optString("sound")).put("bytes", s.optLong("bytes")).put("lang", s.isNull("lang") ? "" : s.optString("lang")).put("alt", s.optBoolean("alt")).put("health", s.optString("health")));
        }
        o.put("sources", src);
        // The tracks (channels, for the Sound Output choices) and the episode (for the admin's Mark Intro)
        JSONArray tr = new JSONArray();
        JSONArray ta = info.optJSONArray("audio");
        for (int i = 0; ta != null && i < ta.length(); i++) {
            JSONObject a = ta.optJSONObject(i);
            tr.put(new JSONObject().put("n", a.optInt("n")).put("channels", a.optInt("channels")).put("label", a.optString("label")));
        }
        o.put("tracks", tr);
        if (!info.isNull("season")) o.put("season", info.optInt("season"));
        if (!info.isNull("episode")) o.put("episode", info.optInt("episode"));
        if (launch != null && launch.optJSONObject("play2") != null) o.put("play2", launch.optJSONObject("play2"));
        return o;
    }

    private static String firstUrl(JSONObject a, JSONObject b, String key) {
        for (JSONObject x : new JSONObject[]{a, b}) {
            if (x == null || x.isNull(key)) continue;
            String v = x.optString(key);
            if (!v.isEmpty() && !"null".equals(v)) return v;
        }
        return "";
    }
}
