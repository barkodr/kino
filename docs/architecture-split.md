# Splitting the big files

Why: `app/app.py` is about 15,800 lines, `app/static/app.js` about 8,000, `PlayerActivity.java` about 2,500. Nobody can hold that in their head, every change risks something far away, and they are slow to search and review. The project map (`graphify-out/`) shows the same: the pieces already group into clear communities, they just all live in one file. This is the plan to split them into small files with one job each, without changing what the app does.

## Rules for every part of the split

1. **Behaviour does not change.** Only code moves. No renames of routes, JSON, database tables or settings. The unit suite, the sandbox scenarios and the emulator suite are the proof, green after every commit.
2. **One move per commit** (one module out of the big file), tests run before the next. A commit that is red is fixed or reverted, never carried.
3. **No file over about 600 lines** at the end (a few data tables may be longer). A module has one job that its name says, and a short comment at the top says what it owns and what it uses.
4. **Layers, no cycles.** A module may use the ones below it, never above: `config` / `util` at the bottom, then `db` and shared state, then the domains, then the routes and `main` on top. A small script (`tools/check_layers.py`, run in CI) fails on an import going the wrong way and on a file that is too big.
5. **The old entry points keep working while it moves** (`import app` in the tests, `app/static/app.js` as the page's script), and are cleaned up in the last commit of each part.
6. **No new behaviour, no dead code carried over.** Dead code found on the way is deleted in its own commit.

## Server: `app/app.py` becomes the package `app/kino/`

`app/app.py` ends as a few lines that build the FastAPI app from `kino.main`. Each domain has its module and its `APIRouter`; `main.py` only includes the routers and starts the workers. Shared state (the database handle, the library tables `LIB`, caches, `SESS`, `PREP`, `PLAYS` and so on) lives in `state.py` and is changed in place, never rebound, so every module sees the same object. The tests patch the module where a function lives (`kino.streams.addon_call`), and the test fixtures are updated with the move.

The sections already in the file (the `# ----` headers) are the cut lines. Proposed modules, with where they are now (line numbers approximate):

| Module | Owns | Now at |
|---|---|---|
| `config.py`, `util.py` | env settings, small helpers, text and name normalising | top of the file, scattered |
| `db.py` | the database, schema, migration, backups | 154, 2078 |
| `auth.py` | passwords, sessions, the IP list, allowed devices, the device gate | 357, 465, 10726 |
| `accounts.py` | email accounts, invites, sign up, joining pages | 12785, 12994, 13111, 13199 |
| `profiles.py` | profiles, admin sign in, joint profiles, picture icons, kids rules | 2292, 2591, 2676, 2907, 10670 |
| `library.py` | library scan, helpers, watch history, admin library tools, downloaded media | 648, 2235, 2844, 11341, 10252 |
| `meta.py` | metadata from Cinemeta, banners, ffprobe | 865, 1226, 7856 |
| `media_caps.py` | what a screen can decode, surround, the play decision | 1273, 1367 |
| `intro.py` | intro times from the internet, automatic detection | 1609, 1663 |
| `hls.py` | HLS playback sessions, the converter | 1862 and the converter in `play_start` |
| `addons.py`, `limits.py` | Stremio addons, limits on what is asked of other hosts | 7289, 7293 |
| `streams.py` | sources, languages, public domain streams, a show's seasons and episodes | 8124, 8631 |
| `prepare.py`, `play2.py` | getting a source's file ready, the one play call | 9424, 9528 |
| `torbox.py` | TorBox links and probe, TorBox's own checks | 9890, 11202 |
| `playlog.py`, `errors.py` | playback log, error reports, what the apps report, activity | 10739, 10763, 10818, 7017 |
| `home.py`, `taste.py` | Home, its rows, seasons, British rows, new episodes and alerts | 4645, 4828, 5095, 10409, 10498 |
| `interests.py`, `claude.py` | interests, the optional Claude step | 3368, 3683 |
| `search.py` | search, search by idea, voice search, the start page | 5528, 5579, 5806, 11142 |
| `live.py`, `pluto.py`, `recordings.py`, `embeds.py` | Live TV, what a channel is, Pluto, recording, embed sources | 13465, 13558, 13818, 14655, 14864 |
| `cast.py`, `nowplaying.py`, `extlinks.py` | casting and AirPlay, playing on another device, links for outside players | 6759, 6969, 10927 |
| `offline.py` | offline downloads | 12486 |
| `wrapped.py` | Kino Wrapped | 11977 |
| `admin.py` | IP allow list, sync control, server stats, stress test, install page, app shell | 11638, 11695, 11752, 11768, 11011, 11934, 1706, 1800 |
| `cli.py` | the admin account command line | 15211 |

Order: the bottom layers first (`config`, `util`, `db`, `state`), then each domain from the leaves up (a module nothing else uses yet goes first). The 962-line Claude/interests section and the 953-line search-by-idea section are each split again inside their module.

## Page: `app/static/app.js` becomes ES modules in `app/static/js/`

`app.js` is one function with its state in its closure. It becomes a small entry (`app.js` imports and starts everything) and modules loaded as `<script type="module">`: shared state and helpers in `state.js`, `api.js`, `ui.js` (toast, sheets, icons), the router in `router.js`, one file per page in `pages/` (home, movies, search, title, live, settings, server, sync, history, interests, wrapped, downloads), the player in `player/` (`player.js`, `controls.js`, `menus.js`, `loader.js`, `play2.js`, `sources.js`, `subtitles.js`, `hls.js` glue, `native.js` for the Android bridge), and the TV remote handling in `remote.js`. Shared mutable state is one exported object (`S`, with `S.me`, `S.pl`, ...) so no module holds a stale copy. The icon table, the sound engine and the service workers stay as they are, each in its own file already.

Things to get right that are easy to break: cache busting (the page's `__V__` stamp reaches the module URLs, one import map or a versioned path), the service worker's list of files to cache, the offline page and its worker, the Electron and iOS wrappers (they load the site), the CSP, and the test that reads `app.js` (`tests/test_js_trackers.py`) and the sandbox scenarios. The sections already in the file (`// ----` headers) are the cut lines.

## Android: `PlayerActivity.java` and `MainActivity.java`

Done with the Android feature work (the Android agent): the player's activity keeps the lifecycle and wiring only; the layout, control bar, loader, menus (subtitles, audio, speed, sources, player), dialogs, focus style, subtitle style, the `/api/play2` client, the stall watch, the key handling and the JavaScript bridge each become a class. None over about 500 lines.

## Done means

- No source file over about 600 lines (data tables excepted), each module's top comment says what it owns.
- `tools/check_layers.py` passes in CI (file size and import direction).
- Unit suite, sandbox scenarios (all six screens) and emulator suite green on the last commit, same count as before the split or more.
- The project map rebuilt (`graphify update .`), README's layout section updated.

## Status

- **Page: done.** `app/static/app.js` is now a 60 line entry and 51 modules in `app/static/js/` (none over 600 lines), see `docs/page-modules.md`. Method: the split was made by a script that reads the old file with a JavaScript parser, resolves every name to the thing it refers to, and writes the modules (imports, exports, `S.` for state changed from more than one module, `hooks.` for the few calls that go up). It was checked by name (every name in every module resolves, every import exists, nothing imported and unused), by inventory (all 535 declarations and 133 start-up statements of the old file are in the new modules exactly once) and by the browser scenarios. `tools/check_js_layers.py` keeps the rules in CI.
- **Server and Android:** see their own PRs.
