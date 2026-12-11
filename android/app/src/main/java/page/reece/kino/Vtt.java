package page.reece.kino;

import java.util.ArrayList;
import java.util.List;

/**
 * Subtitle files (WebVTT, which is what the server sends for every kind of subtitle) as cues, and which cue is on screen at a time. The same reading as the web
 * player's parseVtt: tags and {\an8} style marks are taken out, a cue with no words is dropped. The delay is applied by the caller (the time asked for is the
 * playing time minus the delay), so showing subtitles later or earlier works the same here as on the web. No Android in here, it is run by tests/test_android_pure.py
 */
final class Vtt {
    private Vtt() { }

    static final class Cue {
        final double start, end;
        final String text;

        Cue(double start, double end, String text) {
            this.start = start;
            this.end = end;
            this.text = text;
        }
    }

    /** 00:01:02.500, 01:02.500 or 1:02,500 in seconds */
    static double time(String s) {
        String[] p = s.trim().replace(',', '.').split(":");
        double v = 0;
        for (String x : p) v = v * 60 + Double.parseDouble(x.trim());
        return v;
    }

    static List<Cue> parse(String vtt) {
        List<Cue> out = new ArrayList<>();
        if (vtt == null) return out;
        for (String block : vtt.replace("\r", "").split("\n\n+")) {
            String[] lines = block.split("\n");
            int at = -1;
            for (int i = 0; i < lines.length; i++) if (lines[i].contains("-->")) { at = i; break; }
            if (at < 0) continue;
            try {
                String[] t = lines[at].split("-->");
                double s = time(t[0]);
                double e = time(t[1].trim().split("\\s+")[0]);
                StringBuilder text = new StringBuilder();
                for (int i = at + 1; i < lines.length; i++) text.append(i > at + 1 ? "\n" : "").append(lines[i]);
                String w = text.toString().replaceAll("<[^>]+>", "").replaceAll("\\{\\\\[^}]*\\}", "").trim();
                if (!w.isEmpty()) out.add(new Cue(s, e, w));
            } catch (RuntimeException ignored) {
                // a cue with a time that can't be read is left out, the rest still shows
            }
        }
        return out;
    }

    /** The words on screen at time t (seconds), several cues at once go under each other, "" when none */
    static String at(List<Cue> cues, double t) {
        if (cues == null || cues.isEmpty()) return "";
        StringBuilder b = new StringBuilder();
        for (Cue c : cues) {
            if (c.start <= t && c.end >= t) b.append(b.length() > 0 ? "\n" : "").append(c.text);
        }
        return b.toString();
    }

    /** The delay after a change: 0 resets, else it moves by d and is rounded to a tenth like the web player's */
    static double nextDelay(double current, double d) {
        return d == 0 ? 0 : Math.round((current + d) * 10) / 10.0;
    }

    /** "+0.5s", "-1.0s", "0.0s" */
    static String delayLabel(double d) {
        return (d > 0 ? "+" : "") + String.format(java.util.Locale.ROOT, "%.1f", d) + "s";
    }
}
