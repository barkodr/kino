"""Makes the small test videos with ffmpeg. ffmpeg's testsrc has a running seconds counter burned in, so a screenshot shows how far
playback got. The local ffmpeg has no drawtext, so the label is a Pillow picture laid over the top"""
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

VIDEOS = {
    # name: (seconds, label)
    # 25 minutes on purpose. Kino's player flags copies that look fake: 27 to 33 s or 100 to 140 s long, or under 35% of the runtime the
    # details give (44 min episodes, 62 min films in the fake world). A shorter test file is treated as a placeholder and never plays on
    "episode.mp4": (1500, "KINO SANDBOX  test video"),
    # What Torrentio style addons redirect to while a file is not ready yet (Kino spots these by their address)
    "downloading_v2.mp4": (4, "PLACEHOLDER  downloading"),
}


def font(size):
    for p in ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Helvetica.ttc",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            continue
    return ImageFont.load_default()


def label_png(text, path, w=640, h=48):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 170))
    d = ImageDraw.Draw(im)
    d.text((14, 10), text, fill=(255, 255, 255, 255), font=font(24))
    im.save(path)


def make_video(out, secs, label, tmp):
    png = Path(tmp) / (Path(out).stem + "-label.png")
    label_png(label, png)
    cmd = ["ffmpeg", "-v", "error", "-y",
           "-f", "lavfi", "-i", f"testsrc=size=640x360:rate=15:duration={secs}",
           "-f", "lavfi", "-i", f"sine=frequency=440:sample_rate=48000:duration={secs}",
           "-i", str(png),
           "-filter_complex", "[0:v][2:v]overlay=0:H-h[v]", "-map", "[v]", "-map", "1:a",
           "-c:v", "libx264", "-preset", "veryfast", "-profile:v", "main", "-pix_fmt", "yuv420p", "-g", "30", "-crf", "30",
           "-maxrate", "250k", "-bufsize", "500k", "-c:a", "aac", "-b:a", "32k", "-ac", "1", "-movflags", "+faststart", str(out)]
    subprocess.run(cmd, check=True)
    png.unlink(missing_ok=True)


def ensure_videos(folder):
    """Makes every test video in folder (skips ones already there). Returns folder"""
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg isn't installed, the sandbox needs it to make test videos")
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for name, (secs, label) in VIDEOS.items():
        out = folder / name
        if not out.exists() or out.stat().st_size == 0:
            make_video(out, secs, label, folder)
    return folder


if __name__ == "__main__":
    import sys
    print(ensure_videos(sys.argv[1] if len(sys.argv) > 1 else "videos"))
