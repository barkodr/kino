package page.reece.kino;

import java.util.List;

/** Checks of the Android player's pure classes (Vtt, SubLook, ErrorLimiter), run by tests/test_android_pure.py with plain javac and java */
public class SelfTest {
    static int failed = 0;

    static void eq(Object got, Object want, String what) {
        if (!String.valueOf(got).equals(String.valueOf(want))) { failed++; System.out.println("FAIL " + what + ": got " + got + ", want " + want); }
    }

    public static void main(String[] a) {
        // WebVTT as the server sends it: header, ids, tags, style marks, a cue with no words, a comma time, an hour time, two cues at once
        String vtt = "WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:04.000 align:middle\r\nHello <i>there</i>\r\n\r\n2\r\n00:00:03,500 --> 00:00:06.000\r\n{\\an8}Second\r\nline\r\n\r\n3\r\n00:00:07.000 --> 00:00:08.000\r\n<b></b>\r\n\r\n4\r\n01:00:00.000 --> 01:00:02.500\r\nLate one\r\n\r\nNOTE a comment\r\n";
        List<Vtt.Cue> c = Vtt.parse(vtt);
        eq(c.size(), 3, "cues kept (the empty one is dropped)");
        eq(c.get(0).text, "Hello there", "tags taken out");
        eq(c.get(1).text, "Second\nline", "style mark taken out, two lines kept");
        eq(c.get(1).start, 3.5, "comma time");
        eq(c.get(2).start, 3600.0, "hour time");
        eq(Vtt.at(c, 0.5), "", "nothing before the first cue");
        eq(Vtt.at(c, 2.0), "Hello there", "first cue");
        eq(Vtt.at(c, 3.7), "Hello there\nSecond\nline", "two cues at once go under each other");
        eq(Vtt.at(c, 5.0), "Second\nline", "second cue");
        // the delay: the player asks for (playing time - delay), later (+) shows it later, earlier (-) shows it sooner
        eq(Vtt.at(c, 1.0 - 0.5), "", "later by 0.5: not yet at 1.0");
        eq(Vtt.at(c, 1.5 - 0.5), "Hello there", "later by 0.5: there at 1.5");
        eq(Vtt.at(c, 0.6 + 0.5), "Hello there", "earlier by 0.5: there at 0.6");
        eq(Vtt.at(null, 1), "", "no cues");
        eq(Vtt.parse(null).size(), 0, "no text");
        eq(Vtt.nextDelay(0, 0.5), 0.5, "delay +0.5");
        eq(Vtt.nextDelay(0.5, -0.5), 0.0, "delay back to 0");
        eq(Vtt.nextDelay(1.3, 0), 0.0, "delay reset");
        eq(Vtt.nextDelay(0.1, 0.2), 0.3, "delay rounds to a tenth");
        eq(Vtt.delayLabel(0.5), "+0.5s", "label plus");
        eq(Vtt.delayLabel(-1), "-1.0s", "label minus");
        eq(Vtt.delayLabel(0), "0.0s", "label zero");

        // the looks, same choices and order as the web's SUB_OPTS
        eq(SubLook.next("size", "m", 1), "l", "size next");
        eq(SubLook.next("size", "xl", 1), "s", "size wraps");
        eq(SubLook.next("size", "s", -1), "xl", "size back wraps");
        eq(SubLook.next("color", "white", 1), "yellow", "colour next");
        eq(SubLook.next("bg", "none", 1), "box", "background wraps");
        eq(SubLook.next("pos", "low", 1), "high", "position next");
        eq(SubLook.name("pos", "high"), "Higher", "position name");
        eq(SubLook.name("size", "xl"), "Extra Large", "size name");
        eq(SubLook.name("size", "nonsense"), "Medium", "unknown size is medium");
        eq(SubLook.defaultOf("size"), "m", "default size");
        eq(SubLook.defaultOf("bg"), "box", "default background");
        eq(Integer.toHexString(SubLook.color("yellow")), "ffffd60a", "yellow");
        eq(Integer.toHexString(SubLook.color(null)), "ffffffff", "white by default");
        eq(SubLook.sizeDp("m", 960), 24.96f, "medium on a 960 dp screen");
        eq(SubLook.sizeDp("m", 2000), 34.0f, "medium is capped");
        eq(SubLook.sizeDp("s", 300), 15.0f, "small has a floor");
        eq(SubLook.KEYS.length + " " + SubLook.LABELS.length, "4 4", "four looks");

        // automatic reports: the same error once a minute, thirty at most
        ErrorLimiter l = new ErrorLimiter();
        eq(l.allow("native", "boom", 1000), true, "first error is sent");
        eq(l.allow("native", "boom", 30000), false, "the same error within a minute is not");
        eq(l.allow("native", "other", 30000), true, "another error is");
        eq(l.allow("native", "boom", 62000), true, "the same error after a minute is");
        ErrorLimiter m = new ErrorLimiter();
        int sent = 0;
        for (int i = 0; i < 40; i++) if (m.allow("native", "e" + i, 1000 + i)) sent++;
        eq(sent, ErrorLimiter.MAX, "at most thirty");

        System.out.println(failed == 0 ? "ALL OK" : failed + " FAILED");
        System.exit(failed == 0 ? 0 : 1);
    }
}
