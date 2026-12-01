# UX sweep

Screenshots of every Kino page and state at phone, tablet, laptop, desktop and TV sizes, plus an automatic
check for layout and accessibility problems. Everything runs on this machine with made up data.

## Run it

```
tools/ux-sweep/run.sh start /tmp/kino-ux        # stub Cinemeta and TorBox, tiny videos, test admin, server on 8650, seed
~/.venvs/kino/bin/python tools/ux-sweep/shots.py /tmp/kino-ux/shots --check
~/.venvs/kino/bin/python tools/ux-sweep/check.py /tmp/kino-ux/shots
tools/ux-sweep/run.sh stop /tmp/kino-ux
```

Needs the venv with Playwright, Microsoft Edge (Playwright's own Chromium can't play h264) and ffmpeg.
`shots.py OUT --only iphone,tv --pages home,player` narrows it down.

Before and after a change: unpack main's `app/` somewhere (`git archive origin/main app | tar -x -C /tmp/base`),
start a second server with `UX_PORT=8660 UX_META_PORT=7660 UX_TB_PORT=7661 APP_DIR=/tmp/base/app run.sh start /tmp/kino-ux-base`,
shoot both and compare with `check.py BEFORE AFTER`.

## What is in it

- `stubs.py` fake Cinemeta (made up titles: very long names, a show with two seasons, no poster, a film nobody knows) and TorBox.
- `seed.py` small real video files named like a library, the test admin `reece` / `adminpassword123` (test data only),
  profiles, My List, ratings and part watched films.
- `run.sh` starts and stops it. The server gets no real keys and a dead proxy for every outside address.
- `shots.py` the devices and states. Pictures from `/api/img` are made up in the browser, so no image host is called.
- `check.js` runs in the page: sideways scroll, things off screen, text cut off, tap targets under 44px on touch
  screens, contrast from computed colours, buttons and links with no name, skipped heading levels, small text on TV.
- `check.py` sums `check.json` up, or compares two runs. If axe-core is already on the machine (`AXE_JS`, or an npx cache)
  its WCAG A and AA results are added. Nothing is downloaded.

The checks are hints, not a verdict: a row of posters that scrolls sideways is meant to run past the edge, and
`truncated` is text that ends in ... on purpose. Look at the pictures.
