package page.reece.kino;

import java.util.HashMap;
import java.util.Map;

/**
 * Which automatic error reports the player sends: the same error (the same stage and words) is sent at most once a minute and at most 30 are sent from one
 * player screen, the same limits as the page's autoReport. No Android in here, it is run by tests/test_android_pure.py
 */
final class ErrorLimiter {
    static final long SAME_MS = 60000;
    static final int MAX = 30;
    private final Map<String, Long> seen = new HashMap<>();
    private int sent;

    /** True when this error should be sent now (and counts as sent) */
    synchronized boolean allow(String kind, String message, long nowMs) {
        String m = message == null ? "" : message;
        if (m.length() > 300) m = m.substring(0, 300);
        String key = kind + m;
        Long at = seen.get(key);
        if (sent >= MAX || (at != null && nowMs - at < SAME_MS)) return false;
        seen.put(key, nowMs);
        sent++;
        return true;
    }
}
