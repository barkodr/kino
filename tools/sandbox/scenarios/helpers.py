"""Small steps the scenarios share"""
import pytest


def known_bug(reason):
    """A scenario that reproduces a reported bug: xfail, not strict. Red today is expected, XPASS means it now behaves as wanted"""
    # Only a failed check counts as the bug. A crash in the harness (any other error) still fails the run
    return pytest.mark.xfail(reason="KNOWN BUG: " + reason, strict=False, raises=AssertionError)


# What the seeded Continue Watching row holds, in order (see seed.py)
CW = ["Night Shift", "Harbor Lights", "Paper Harbor", "Coastline", "The Long Watch", "Northern Static", "Static Bloom", "Evergreen Street"]

# Overlays that count as "a loader" for the one-loader rule. The player itself, toasts and page skeletons don't
LOADERS = ("loading-screen", "player-spinner", "player-message", "up-next", "still-watching", "sheet")


def to_cw_card(s, n=0):
    """Home, then the remote down to the Continue Watching row and right to card n. Gives back the focused card"""
    s.home()
    dismiss_wrapped(s)
    for _ in range(4):
        if (s.focused().get("shelf") or "").startswith("Continue Watching"):
            break
        s.remote.press("Down")
    for _ in range(n):
        s.remote.press("Right")
    f = s.focused()
    assert (f.get("shelf") or "").startswith("Continue Watching"), f"focus never reached Continue Watching: {s.summarize({'key': None, 'focus': f})}"
    return f


def dismiss_wrapped(s):
    """The monthly Kino Wrapped offer pops up over Home once (on the 1st of a month in the sandbox's clock) and takes the remote: put it away"""
    try:
        s.js("""async () => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Not Now'); if (b) b.click();
            const j = await (await fetch('/api/wrapped', {headers: {'X-Kino': '1'}, credentials: 'same-origin'})).json();
            if (j && j.popup) await fetch('/api/wrapped/seen', {method: 'POST', headers: {'X-Kino': '1', 'Content-Type': 'application/json'},
              credentials: 'same-origin', body: JSON.stringify({period: j.popup.period, action: 'dismiss'})}); return true; }""")
    except Exception:  # noqa: BLE001
        pass


def loader_story(s, since):
    """What came up between since and now: the loader names in order, how often the loading screen appeared, and the distinct lines it
    showed (each loading screen line is a step, a new set of words is a new loader to the viewer)"""
    ev = [x for x in s.loaders() if x["t"] >= since and x["name"] in LOADERS]
    shown_names = []
    appear = 0
    was = False
    texts = []
    for x in ev:
        if x["shown"] and x["name"] not in shown_names:
            shown_names.append(x["name"])
        if x["name"] == "loading-screen":
            if x["shown"] and not was:
                appear += 1
            was = x["shown"]
            if x["shown"] and x["text"] and x["text"] not in texts:
                texts.append(x["text"])
    return {"names": shown_names, "loading_screen_appearances": appear, "loading_screen_texts": texts}


def to_row_card(s, title_start, n=0):
    """From where Home starts, the remote down to the first row whose title starts with title_start, then right to card n"""
    for _ in range(8):
        if (s.focused().get("shelf") or "").startswith(title_start):
            break
        s.remote.press("Down")
    for _ in range(n):
        s.remote.press("Right")
    f = s.focused()
    assert (f.get("shelf") or "").startswith(title_start), f"focus never reached {title_start}: {s.summarize({'key': None, 'focus': f})}"
    return f
