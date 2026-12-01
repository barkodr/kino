"""Turns a COPY of android/ into the sandbox debug app. Never run it on the real android/ folder: build_apk.sh copies it to a temp
folder first, so nothing here can ever ship in a release.

What changes in the copy:
- applicationId page.reece.kino.sandbox and the label "Kino Sandbox", so it installs next to the real Kino and is easy to tell apart
- KINO_URL is http://127.0.0.1:<port>/ (the emulator reaches the Mac's sandbox through `adb reverse`)
- plain http is allowed (usesCleartextTraffic) and isKino accepts http and that port, both only for this host
- WebView debugging is on, so Playwright can attach over CDP (android/cdp.py)
"""
import re
import sys
from pathlib import Path


def sub(path, old, new, count=1):
    s = path.read_text()
    if old not in s:
        raise SystemExit(f"patch_sandbox: couldn't find {old!r} in {path}, the Android code changed and this patch needs updating")
    path.write_text(s.replace(old, new, count))


def main(root, port):
    root = Path(root)
    if (root / ".git").exists() or root.resolve() == (Path(__file__).resolve().parents[3] / "android"):
        raise SystemExit("patch_sandbox: refusing to patch the real android/ folder, give it a copy")
    gradle = root / "app" / "build.gradle"
    s = gradle.read_text()
    s, n = re.subn(r'applicationId "page\.reece\.kino"', 'applicationId "page.reece.kino.sandbox"', s)
    if not n:
        raise SystemExit("patch_sandbox: applicationId not found")
    s, n = re.subn(r'buildConfigField "String", "KINO_URL", "\\"https://kino\.reece\.page/\\""',
                   f'buildConfigField "String", "KINO_URL", "\\\\"http://127.0.0.1:{port}/\\\\""', s)
    if not n:
        raise SystemExit("patch_sandbox: KINO_URL buildConfigField not found")
    gradle.write_text(s)

    man = root / "app" / "src" / "main" / "AndroidManifest.xml"
    sub(man, 'android:usesCleartextTraffic="false"', 'android:usesCleartextTraffic="true"')
    sub(man, 'android:label="Kino"', 'android:label="Kino Sandbox"')

    act = root / "app" / "src" / "main" / "java" / "page" / "reece" / "kino" / "MainActivity.java"
    sub(act, 'return u != null && "https".equals(u.getScheme()) && home.getHost() != null && home.getHost().equalsIgnoreCase(u.getHost())\n'
             '                && u.getUserInfo() == null && u.getPort() == -1 && !u.toString().contains("\\\\");',
        'return u != null && home.getScheme().equals(u.getScheme()) && home.getHost() != null && home.getHost().equalsIgnoreCase(u.getHost())\n'
        '                && u.getUserInfo() == null && u.getPort() == home.getPort() && !u.toString().contains("\\\\");')
    sub(act, "        super.onCreate(state);\n", "        super.onCreate(state);\n        WebView.setWebContentsDebuggingEnabled(true);  // sandbox build only\n")
    print(f"patched {root} for http://127.0.0.1:{port}/")


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 8282)
