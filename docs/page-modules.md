# The page's code: ES modules

`app/static/app.js` used to be one 8,100 line function. It is now a small entry (`app.js`, about 60 lines) and 51 modules in `app/static/js/` (8,751 lines, none over 600), loaded as ES modules. Behaviour is the same, only where the code lives changed.

## How it is put together

- **Entry:** `index.html` loads `/static/v/<version>/app.js` as a module. The entry imports every module, puts the functions lower modules need from higher ones into `hooks`, and calls each module's `start_*` function in the order the code ran when it was one file (listeners are added in that order, that order matters).
- **Versioned address:** the server serves `/static/v/<version>/<path>` (the same files as `/static/<path>`) and the page's imports are relative, so the version in the address reaches every module and a deploy is never mixed with old code. `index.html` preloads every module (`<link rel=modulepreload>`, written by the server) so a TV doesn't find them one import after the other. The version is a hash over every file under `static`, the folders too.
- **Offline:** `sw.js` caches the entry and everything it imports (it reads the import lines) at install, so the app opens with no connection.
- **Shared state:** everything that is changed from more than one module is a property of `S` (`js/state.js`, `S.PLAY_N`, `S.NATIVE`, ...). A value only one module changes stays a `let` in that module.
- **Hooks:** a module may only import from modules below it (no cycles). The few places where a lower module has to call a higher one (the player closing calls `softRoute`, every page calls `route`, the player's pieces call each other: `playFile`, `startHls`, `closePlayer`, `buildMenus`, `playNext`, `nextSource`) go through `hooks.<name>(...)`, set by `app.js` before anything starts.
- **Checked:** `python3 tools/check_js_layers.py` (also in CI) fails on a module over 600 lines, an import cycle, an import of something the other module doesn't export, an import that isn't used, the player importing a page, a base module importing up, a `start_*` that `app.js` doesn't call once, a hook that is called and never set, or a module that doesn't parse.
- **Adding code:** put it in the module that owns it (the first line of each file says what that is). A new module is a file in `js/`, its `start_*` (only if it has to add listeners or draw something when the page starts) is called from `app.js`.

## The modules (lowest first)

| Module | Lines | What it owns |
|---|---:|---|
| `util` | 94 | Environment flags (TV, Android, lite), DOM helpers and text and number formatting. |
| `icons` | 133 | The icon set (SF symbol lookalikes) and the profile avatars. |
| `state` | 59 | State shared between modules: S (everything that is changed from more than one module), ME (the signed in profile), hooks (functions of higher modules that lower ones call). |
| `ui` | 130 | Toast, sheets (the in app popups), sound feedback, the TV hold-OK handling. |
| `errors` | 60 | Error reports (automatic and the Report Error button), the page's last steps (hlog), broken picture handling. |
| `api` | 48 | Talking to the server (api), the hand over card for another device's playback. |
| `report` | 26 | Report Error button and the manual error report. |
| `player/caps` | 104 | What the screen decodes, surround setting, converted picture memory. |
| `player/cast` | 178 | Casting and AirPlay. |
| `player/controls` | 129 | The control bar, scrubbing, keys. |
| `player/core` | 59 | The player's DOM handle (pl), position and length, the hls.js loader. |
| `player/events` | 202 | The video element's events. |
| `player/loader` | 241 | The one loading screen, start watchdog, error box. |
| `player/menus` | 120 | The player's menus. |
| `player/native` | 144 | The app's own player: launch, results, the Android bridge. |
| `player/play` | 324 | Starting playback in the page: playFile, startHls. |
| `player/play2` | 89 | The server's play call from the page. |
| `player/prepare` | 42 | Getting an online source's file ready. |
| `player/session` | 166 | Playback log, progress saving, closing the player. |
| `player/sources` | 68 | The sources of a play and moving to the next one. |
| `player/tracks` | 131 | Audio track pick, subtitles. |
| `player/watch` | 149 | Skip intro, up next, fake copy detection, are you still watching. |
| `alerts` | 43 | Alerts (new episodes and seasons). |
| `app_update` | 58 | App update offer in the Android app. |
| `browse` | 171 | Movies and TV Shows (filters, paging), My List. |
| `focus` | 128 | Remembering and putting back where the remote was. |
| `handoff` | 35 | The Continue on this device card (another device is playing). |
| `history` | 171 | History and interests. |
| `home` | 233 | The Home page, hero, shelves. |
| `home_own` | 335 | Home's own rows (Continue Watching, New Episodes) kept up to date in place. |
| `live` | 408 | Live TV: channels, guide, favourites, recordings. |
| `live_player` | 204 | Live TV playback: embeds, tuning, channel switching. |
| `offline` | 236 | Offline downloads. |
| `poll` | 18 | Polling for pages that keep up to date. |
| `profiles` | 350 | Who's watching, profile editing, PIN pad, joint profiles, admin sign in. |
| `search` | 347 | Search, the search field and voice search. |
| `searchfield` | 49 | The search field and keyboard handling used by Search and filter boxes. |
| `server` | 373 | The Server page: stats, logs, error reports. |
| `settings` | 314 | Settings. |
| `settings_admin` | 328 | Admin settings: media manager, devices, live admin, addons. |
| `sidebar` | 222 | The side menu and the top bar, the sync chip. |
| `sync` | 129 | The Sync page. |
| `theme` | 35 | Light and dark appearance. |
| `tiles` | 144 | Posters, wide tiles, TV cards, the My List button. |
| `title` | 367 | The title page and Discover. |
| `title_sources` | 268 | Sources on the title page: the Sources sheet, ratings, saving, Fix Match. |
| `trailers` | 356 | Card previews, hero and title page trailers. |
| `tv` | 121 | TV only helpers: picture recycling, row arrows, dropdowns. |
| `wrapped_page` | 113 | Kino Wrapped page and offer. |
| `remote` | 262 | TV remote navigation, back, media keys. |
| `router` | 237 | The router, scroll restoring, boot. |
