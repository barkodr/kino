package page.reece.kino;

/**
 * The looks of subtitles, the same choices and values as the web player's SUB_OPTS and its CSS: size, colour, background and how high. They come from the
 * profile's settings (sub_size, sub_color, sub_bg, sub_pos) and the subtitle menu changes them while watching (and saves them back to the profile).
 * No Android in here, it is run by tests/test_android_pure.py
 */
final class SubLook {
    private SubLook() { }

    static final String[] KEYS = {"size", "color", "bg", "pos"};
    static final String[] LABELS = {"Size", "Colour", "Background", "Position"};
    // value, name, in the order the web menu cycles them
    private static final String[][] SIZE = {{"s", "Small"}, {"m", "Medium"}, {"l", "Large"}, {"xl", "Extra Large"}};
    private static final String[][] COLOR = {{"white", "White"}, {"yellow", "Yellow"}, {"cyan", "Cyan"}, {"green", "Green"}};
    private static final String[][] BG = {{"box", "Box"}, {"shadow", "Shadow"}, {"none", "None"}};
    private static final String[][] POS = {{"low", "Low"}, {"high", "Higher"}};

    private static String[][] opts(String key) {
        switch (key) {
            case "size": return SIZE;
            case "color": return COLOR;
            case "bg": return BG;
            default: return POS;
        }
    }

    static String defaultOf(String key) {
        return opts(key)[key.equals("size") ? 1 : 0][0];
    }

    /** The next (dir 1) or previous value after cur, round the list like the web menu */
    static String next(String key, String cur, int dir) {
        String[][] o = opts(key);
        int i = 0;
        for (int k = 0; k < o.length; k++) if (o[k][0].equals(cur)) i = k;
        return o[(i + dir + o.length) % o.length][0];
    }

    static String name(String key, String cur) {
        String[][] o = opts(key);
        for (String[] x : o) if (x[0].equals(cur)) return x[1];
        return o[key.equals("size") ? 1 : 0][1];
    }

    /** The text colour for a colour value (the web CSS colours) */
    static int color(String v) {
        switch (v == null ? "" : v) {
            case "yellow": return 0xFFFFD60A;
            case "cyan": return 0xFF64D2FF;
            case "green": return 0xFF32D74B;
            default: return 0xFFFFFFFF;
        }
    }

    /** Text size in dp for a screen width in dp: the web's clamp(min, vw * factor, max) for each size */
    static float sizeDp(String size, float widthDp) {
        float min, f, max;
        switch (size == null ? "m" : size) {
            case "s": min = 15; f = 2.0f; max = 26; break;
            case "l": min = 22; f = 3.4f; max = 44; break;
            case "xl": min = 26; f = 4.2f; max = 56; break;
            default: min = 18; f = 2.6f; max = 34; break;
        }
        return Math.max(min, Math.min(max, widthDp * f / 100f));
    }
}
