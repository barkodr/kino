package page.reece.kino;

import android.content.Context;
import android.media.AudioManager;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.ImageView;

/**
 * The web player's mute button and volume slider for phones and tablets (a TV has the remote's own volume keys): the device's media volume through
 * AudioManager, so it is the volume the volume keys change too. Muting remembers the volume it had and puts it back
 */
final class VolumeControl {
    /** Draws the button's icon, set by the player (its round button class lives with the player's drawing helpers) */
    interface Icon {
        void set(boolean muted);
    }

    private final AudioManager am;
    private final SeekBar slider;
    private final Icon icon;
    private int before;     // the volume before it was muted
    private boolean sync;

    VolumeControl(Context c, SeekBar slider, Icon icon) {
        this.am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        this.slider = slider;
        this.icon = icon;
        slider.setMax(am == null ? 1 : Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)));
        slider.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) {
                if (!fromUser || sync || am == null) return;
                am.setStreamVolume(AudioManager.STREAM_MUSIC, p, 0);
                VolumeControl.this.icon.set(p == 0);
            }

            @Override public void onStartTrackingTouch(SeekBar s) { }

            @Override public void onStopTrackingTouch(SeekBar s) { }
        });
        refresh();
    }

    int volume() { return am == null ? 0 : am.getStreamVolume(AudioManager.STREAM_MUSIC); }

    boolean muted() { return volume() == 0; }

    /** Mute, or back to the volume it had (a quarter of the way up when it was never above zero) */
    void toggleMute() {
        if (am == null) return;
        int v = volume();
        if (v > 0) {
            before = v;
            am.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0);
        } else {
            am.setStreamVolume(AudioManager.STREAM_MUSIC, before > 0 ? before : Math.max(1, slider.getMax() / 4), 0);
        }
        refresh();
    }

    /** The slider and the icon follow the device's volume (the volume keys change it too) */
    void refresh() {
        sync = true;
        slider.setProgress(volume());
        sync = false;
        icon.set(muted());
    }

    /** A volume change by a key while the bar is up: a step up or down, the slider follows */
    void step(int dir) {
        if (am == null) return;
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, dir > 0 ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER, 0);
        refresh();
    }

    static void show(View... vs) {
        for (View v : vs) v.setVisibility(View.VISIBLE);
    }

    static void hide(View... vs) {
        for (View v : vs) v.setVisibility(View.GONE);
    }

    /** Whether the icon view is the mute one (used by tests through the content description) */
    static void describe(ImageView b, boolean muted) {
        b.setContentDescription(muted ? "Unmute" : "Mute");
    }

    static LinearLayout.LayoutParams sliderParams(int widthPx) {
        return new LinearLayout.LayoutParams(widthPx, LinearLayout.LayoutParams.WRAP_CONTENT);
    }
}
