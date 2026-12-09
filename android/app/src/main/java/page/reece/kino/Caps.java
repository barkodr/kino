package page.reece.kino;

import android.content.Context;
import android.hardware.display.DisplayManager;
import android.media.MediaCodecInfo;
import android.media.MediaCodecList;
import android.os.Build;
import android.view.Display;

import org.json.JSONObject;

/**
 * What this device's video decoders can really do, for the server and the page to decide between playing a file as it is and converting it.
 * For each codec (and its 10 bit profile) the biggest picture height it decodes at 24 frames a second, 0 for none. A decoder that only exists
 * in software counts for 1080p at most (a TV's CPU can't keep up with more). Also whether there is a Dolby Vision decoder and whether the
 * screen shows HDR10. Worked out once per run, the list doesn't change while the app is open.
 *
 * Keys match the server's parse_caps: avc, avc10, hevc, hevc10, av1, av110, vp9, vp910, mpeg2, dv, hdr.
 */
final class Caps {
    private static String cached;

    private Caps() { }

    /**
     * How many audio channels this device wants from the server: 2 (stereo, the default), 6 (5.1) or 8 (7.1). Settings, Playback has Surround Sound per
     * device (auto, off, 5.1, 7.1, kept in the app's preferences by the page). Auto asks the audio output what it can do, 6 or more means surround
     */
    static int wantChannels(Context c) {
        String s = c.getSharedPreferences("kino", Context.MODE_PRIVATE).getString("surround", "auto");
        if ("off".equals(s)) return 2;
        if ("6".equals(s)) return 6;
        if ("8".equals(s)) return 8;
        try {
            int n = androidx.media3.exoplayer.audio.AudioCapabilities.getCapabilities(c).getMaxChannelCount();
            return n >= 8 ? 8 : n >= 6 ? 6 : 2;
        } catch (Throwable ignored) {
            return 2;
        }
    }

    static synchronized String json(Context c) {
        if (cached != null) return cached;
        JSONObject o = new JSONObject();
        try {
            o.put("v", 1).put("src", "android");
            o.put("avc", height("video/avc", -1, c));
            o.put("avc10", height("video/avc", MediaCodecInfo.CodecProfileLevel.AVCProfileHigh10, c));
            o.put("hevc", height("video/hevc", -1, c));
            o.put("hevc10", height("video/hevc", MediaCodecInfo.CodecProfileLevel.HEVCProfileMain10, c));
            o.put("vp9", height("video/x-vnd.on2.vp9", -1, c));
            o.put("vp910", height("video/x-vnd.on2.vp9", MediaCodecInfo.CodecProfileLevel.VP9Profile2, c));
            if (Build.VERSION.SDK_INT >= 29) {
                o.put("av1", height("video/av01", -1, c));
                o.put("av110", height("video/av01", MediaCodecInfo.CodecProfileLevel.AV1ProfileMain10, c));
            } else {
                o.put("av1", height("video/av01", -1, c));
                o.put("av110", 0);
            }
            o.put("mpeg2", height("video/mpeg2", -1, c));
            o.put("dv", height("video/dolby-vision", -1, c) > 0 ? 1 : 0);
            o.put("hdr", hdrScreen(c) ? 1 : 0);
        } catch (Exception ignored) { }
        cached = o.toString();
        return cached;
    }

    /** The tallest picture a decoder for mime (and profile, -1 for any) decodes at 24 fps: 2160, 1080, 720, 480 or 0 */
    static int height(String mime, int profile, Context c) {
        int best = 0;
        try {
            for (MediaCodecInfo ci : new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()) {
                if (ci.isEncoder()) continue;
                boolean has = false;
                for (String t : ci.getSupportedTypes()) if (t.equalsIgnoreCase(mime)) has = true;
                if (!has) continue;
                MediaCodecInfo.CodecCapabilities cc;
                try { cc = ci.getCapabilitiesForType(mime); } catch (Exception e) { continue; }
                if (profile >= 0) {
                    boolean p = false;
                    for (MediaCodecInfo.CodecProfileLevel pl : cc.profileLevels) if (pl.profile == profile) p = true;
                    if (!p) continue;
                }
                int h = 0;
                MediaCodecInfo.VideoCapabilities vc = cc.getVideoCapabilities();
                if (vc == null) {
                    h = 1080;  // Dolby Vision decoders often have none, they are always the TV's own hardware
                } else {
                    int[][] sizes = {{3840, 2160}, {1920, 1080}, {1280, 720}, {720, 480}};
                    for (int[] s : sizes) {
                        try { if (vc.areSizeAndRateSupported(s[0], s[1], 24)) { h = s[1]; break; } } catch (Exception ignored) { }
                    }
                }
                if (software(ci)) h = Math.min(h, 1080);
                best = Math.max(best, h);
            }
        } catch (Exception ignored) { }
        return best;
    }

    private static boolean software(MediaCodecInfo ci) {
        if (Build.VERSION.SDK_INT >= 29) return ci.isSoftwareOnly();
        String n = ci.getName().toLowerCase(java.util.Locale.ROOT);
        return n.startsWith("omx.google.") || n.startsWith("c2.android.");
    }

    private static boolean hdrScreen(Context c) {
        try {
            DisplayManager dm = (DisplayManager) c.getSystemService(Context.DISPLAY_SERVICE);
            Display d = dm == null ? null : dm.getDisplay(Display.DEFAULT_DISPLAY);
            if (d == null || Build.VERSION.SDK_INT < 24) return false;
            Display.HdrCapabilities hc = d.getHdrCapabilities();
            if (hc == null) return false;
            for (int t : hc.getSupportedHdrTypes()) if (t == Display.HdrCapabilities.HDR_TYPE_HDR10 || t == Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION) return true;
        } catch (Exception ignored) { }
        return false;
    }

    /** What the server and the debug box show about this device's decoders, as one line: "hevc 2160, hevc10 2160, av1 0, dv no, hdr yes" */
    static String line(Context c) {
        try {
            JSONObject o = new JSONObject(json(c));
            StringBuilder b = new StringBuilder();
            for (String k : new String[]{"avc", "avc10", "hevc", "hevc10", "av1", "av110", "vp9", "vp910", "mpeg2"}) b.append(k).append(' ').append(o.optInt(k)).append(", ");
            b.append("dv ").append(o.optInt("dv") > 0 ? "yes" : "no").append(", hdr ").append(o.optInt("hdr") > 0 ? "yes" : "no");
            return b.toString();
        } catch (Exception e) { return ""; }
    }

    /** Can this device show this video (the page's probe of it) as it is? Same rules as the server's video_playable. Unknown video: true */
    static boolean playable(JSONObject v, Context c) {
        if (v == null || v.isNull("codec") || v.optString("codec").isEmpty()) return true;
        try {
            JSONObject o = new JSONObject(json(c));
            String codec = v.optString("codec");
            String key = codec.equals("h264") ? "avc" : codec.equals("hevc") ? "hevc" : codec.equals("av1") ? "av1" : codec.equals("vp9") ? "vp9" : codec.equals("mpeg2video") ? "mpeg2" : null;
            if (key == null) return codec.equals("mpeg4") || codec.equals("vp8");  // what exoplayer always had a decoder for
            int bits = v.optInt("bits", 0);
            if (bits == 0) bits = v.optString("profile").matches(".*\\b10\\b.*") ? 10 : 8;
            if (v.optBoolean("dovi") && o.optInt("dv") == 0) {
                if (v.optInt("dv_profile") == 5) return false;
                bits = Math.max(bits, 10);
            }
            int have = o.optInt(bits > 8 ? key + "10" : key);
            int h = v.optInt("height", 0);
            return have > 0 && (h == 0 || h <= have + 16);
        } catch (Exception e) { return true; }
    }
}
