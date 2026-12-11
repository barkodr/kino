# Graph Report - kino  (2026-12-11)

## Corpus Check
- 140 files · ~336,513 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 56 file(s) not represented in the graph (top: .xml 20, (none) 6, .service 5)
- WARNING: 56 of 196 files seen (29%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 3780 nodes · 9617 edges · 191 communities (142 shown, 49 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 382 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Android Emulator Test Harness
- Browser Sandbox Harness
- TorBox Sync Script
- Page Features (menus, live, downloads)
- Android App: Activities and Engines
- Test and Deploy Utilities
- Electron Desktop App
- Page Shell and Static Pages
- Web Player and Start Flow
- Interest and Home Mix Tests
- Profiles, Auth and File Info API
- Android MainActivity (WebView)
- Intro Detection and Wrapped Tests
- TV Browser Harness
- Start Matrix and Emulator Runs
- TV Rows and Own-Rows Tests
- Page Core: API, Toasts, Settings
- Request Handlers: My List, Search, Reports
- Interests Engine
- Desktop Build Config
- Library, Meta and Family Helpers
- Page Routing and Top Bar
- New Episodes Tests
- Android Player Menus and Stall Watch
- Gate, Invites and Subtitles Endpoints
- Season Lists
- Server Robustness Tests
- Play2 Tests
- Guide Parsing and Test Images
- Watchdog and Sounds Tests
- Season Filter Tests
- Android Player Logging and Steps
- Database, Offline and Live Admin
- iOS Native Downloads
- Android Exo Engine
- Around test_series_seasons.py
- Around streams_for()
- Around sounds.js
- Around lifespan()
- Around server.py
- Around live_play_inner()
- Around taste.py
- Around test_catalog_rows.py
- Around static/offline.js
- Around with
- Around WebViewController
- Around test_banner_fallback.py
- Around Timeline
- Around get
- Around test_library_health.py
- Around wrap_compute()
- Around test_play_start_sends_surround_to_a_scre
- Around MediaEngine
- Around logsafe()
- Around pageSearch()
- Around .startHls()
- Around Bridge
- Around test_auth.py
- Around UpdateProvider
- Around client_ip()
- Around pd_open()
- Around kids_ok()
- Around steps
- Around Sandbox
- Around home()
- Around pageTitle()
- Around AppDelegate
- Around android.content.Context
- Around addon_rows()
- Around remove_file()
- Around play2_source_failed()
- Around mock()
- Around test_play_decision.py
- Around shots.py
- Around stream_file_info()
- Around Playback start flow (doc)
- Around box_mounted()
- Around meta_lookup()
- Around ext_preview()
- Around refresh_pluto()
- Around meta_light()
- Around .client()
- Around file_or_404()
- Around acct_change_pw()
- Around session_reaper()
- Around Kino README
- Around ac()
- Around fetch_json()
- Around world.py
- Around test_name_parse.py
- Around org.json.JSONObject
- Around profile_admin_edit()
- Around play_start()
- Around norm()
- Around continue_list()
- Around prep_run()
- Around test_season_picker_ui.py
- Around live_list()
- Around refresh_list()
- Around rescan()
- Around NativeDownloads.swift
- Around behave()
- Around scenarios/helpers.py
- Around test_h_season_filter.py
- Around ux-sweep/stubs.py
- Around base
- Around lib_show()
- Around Listener
- Around ensure_meta()
- Around Kino test sandbox (README)
- Around .seekTo()
- Around safe_fetch()
- Around shelf_more()
- Around library_health()
- Around read_json()
- Around stream_row()
- Around offline_options()
- Around setupDeviceButtons()
- Around properties
- Around sandbox/seed.py
- Around home_catalogs()
- Around img()
- Around cli()
- Around decide_play()
- Around embed_items()
- Around prof_prefs()
- Around Interests and the Home mix (doc)
- Around AnalyticsListener
- Around warm_banners()
- Around sem_sync()
- Around offline_mine()
- Around math
- Around PlayerEnd
- Around tests/stubs.py
- Around project.yml
- Around tests/helpers.py
- Around .applyInfo()
- Around PhoneScreen
- Around Track
- Around invite_make()
- Around addon_search()
- Around pinned_request()
- Around guess_uncached()
- Around wrap_lookup()
- Around Kino Electron desktop app
- Around Kino
- Around .ExoEngine()
- Around diversify()
- Around .__init__()
- Around serve_file()
- Around World
- Around ux-sweep/run.sh
- Around addons_add()
- Around wikidata_title()
- Around uk_rows_refresh()
- Around offline-worker.js
- Around install.sh
- Around test_a_filter_few_titles_pass_keeps_pagi
- Around audio_hint()
- Around embed_test()
- Around playlog()
- Around offline/offline.js
- Around Library Health (doc)
- Around UIApplicationSceneManifest
- Around apply_iptv_db()
- Around dedupe_personal()
- Around NSAppTransportSecurity
- Around UILaunchScreen
- Around addon_rows_on()
- Around build_apk.sh
- Around run_all.sh
- Around sw.js
- Around completion()
- Around explore_genres()
- Around update.sh
- Around emulator.sh
- Around sandbox/run.sh
- Around measure.sh script

## God Nodes (most connected - your core abstractions)
1. `db()` - 240 edges
2. `PlayerActivity` - 154 edges
3. `api()` - 95 edges
4. `json_obj()` - 68 edges
5. `toast()` - 61 edges
6. `open_screen()` - 57 edges
7. `playFile()` - 47 edges
8. `home()` - 43 edges
9. `MainActivity` - 39 edges
10. `streams_for()` - 39 edges

## Surprising Connections (you probably didn't know these)
- `Stremio addon support` --shares_data_with--> `addon_probe()`  [INFERRED]
  README.md → app/app.py
- `interests_compute()` --rationale_for--> `pick_up_interests (old, replaced)`  [INFERRED]
  app/app.py → docs/interests.md
- `Missing Episodes report` --shares_data_with--> `show_episodes()`  [INFERRED]
  docs/library-health.md → app/app.py
- `Device code gate flow (Ask for Access)` --shares_data_with--> `access_ok()`  [INFERRED]
  docs/auth.md → app/app.py
- `Email accounts (PR #191)` --shares_data_with--> `access_ok()`  [EXTRACTED]
  docs/auth.md → app/app.py

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Playback start flow (page, server, native player)** — app_static_app_playcont, app_app_api_prepare, app_app_api_file, app_app_api_rstream, android_app_src_main_java_page_reece_kino_playeractivity [EXTRACTED 1.00]
- **Kino access gate layers** — deploy_nginx_kino, app_app_guard, app_app_access_ok, app_app_current_profile, app_app_require_admin [EXTRACTED 1.00]
- **One player design across devices** — docs_player_spec, docs_player_rebuild, app_app_api_play2, android_app_src_main_java_page_reece_kino_playeractivity, app_static_app [INFERRED 0.85]
- **Player overlay components driven by app.js** — app_static_index_player, app_static_index_player_controls, app_static_index_player_loading_screen, app_static_index_still_watching_dialog, app_static_index_up_next_card, app_static_app_js [INFERRED 0.85]
- **Sound design pipeline around sfx-core.js** — app_static_sfx_core_js, app_static_sounds_js, tools_sfx_preview_page, tools_sfx_render_page, tools_sfx_measure_py_tools_sfx_measure [INFERRED 0.85]
- **Install page device flows** — app_install_fire_tv_steps, app_install_google_tv_steps, app_install_ios_steps, app_install_android_steps [EXTRACTED 1.00]

## Communities (191 total, 49 thin omitted)

### Community 0 - "Android Emulator Test Harness"
Cohesion: 0.05
Nodes (47): adb(), AdbRemote, app_pid(), attach(), frames_moving(), logcat_since(), native_player_open(), native_texts() (+39 more)

### Community 1 - "Browser Sandbox Harness"
Cohesion: 0.04
Nodes (42): make_codec_videos(), known_bug(), test_home_seeded(), test_pictures_through_kino(), test_playback_in_edge(), test_remote_focus_and_visibility(), test_down_from_big_row(), test_play_from_continue_watching() (+34 more)

### Community 2 - "TorBox Sync Script"
Cohesion: 0.06
Nodes (49): add_used(), audio_hint(), audio_rank(), clean_rel(), download(), existing_library(), finish(), first() (+41 more)

### Community 3 - "Page Features (menus, live, downloads)"
Cohesion: 0.05
Nodes (69): apiFail(), applyTheme(), autoChannels(), autoReport(), buildMenus(), cardArt(), cardName(), checkFake() (+61 more)

### Community 5 - "Test and Deploy Utilities"
Cohesion: 0.06
Nodes (25): main(), report(), write_safe(), add_addon(), run(), clean(), main(), sub() (+17 more)

### Community 6 - "Electron Desktop App"
Cohesion: 0.05
Nodes (55): allowScripts, electron-winstaller, author, description, devDependencies, electron@45.2.2, electron-builder@26.18.0, license (+47 more)

### Community 7 - "Page Shell and Static Pages"
Cohesion: 0.05
Nodes (45): Account gate page (account.html), Server template placeholders (__MODE__, __TOKEN__, __EXTRA__, __WORDMARK__, __V__), Android phone install steps (PWA or APK), Device picker (CSS-only radio tabs), Fire TV install steps (Downloader), Google TV / Android TV install steps (Downloader), iPhone/iPad install steps (Add to Home Screen), Install page (install.html) (+37 more)

### Community 8 - "Web Player and Start Flow"
Cohesion: 0.09
Nodes (56): buildSourcesMenu(), checkAppUpdate(), checkUpNext(), closePlayer(), codecOk(), deviceCaps(), drawLoad(), errorBox() (+48 more)

### Community 9 - "Interest and Home Mix Tests"
Cohesion: 0.10
Nodes (44): assert_home_order(), catalog(), crime_history(), fake_claude(), ids(), kk(), lib_title(), names() (+36 more)

### Community 10 - "Profiles, Auth and File Info API"
Cohesion: 0.07
Nodes (39): act_touch(), admin_login(), admin_sessions(), admin_user(), browser_key(), chapter_like(), check_pw(), cookie_profile() (+31 more)

### Community 11 - "Android MainActivity (WebView)"
Cohesion: 0.08
Nodes (3): MainActivity, WebChromeClient, WebViewClient

### Community 12 - "Intro Detection and Wrapped Tests"
Cohesion: 0.07
Nodes (30): audio(), find_intros(), fp(), fingerprint(), match(), _moving(), browser(), lum() (+22 more)

### Community 14 - "Start Matrix and Emulator Runs"
Cohesion: 0.08
Nodes (26): KINO_SANDBOX_CACHE, play_matrix.sh script, test_start_browser(), test_start_emulator(), _appearances(), black_runs(), _browser_back(), _browser_repeat() (+18 more)

### Community 15 - "TV Rows and Own-Rows Tests"
Cohesion: 0.09
Nodes (25): check_move(), events(), home(), lum(), movements(), odd_cards(), test_back_from_player_keeps_the_card(), test_down_and_up_through_every_row() (+17 more)

### Community 16 - "Page Core: API, Toasts, Settings"
Cohesion: 0.13
Nodes (44): adminLogin(), api(), askProfile(), avParts(), confirmSheet(), drawAccountCard(), drawAddons(), drawAdminSettings() (+36 more)

### Community 17 - "Request Handlers: My List, Search, Reports"
Cohesion: 0.10
Nodes (36): admin_activity_clear(), admin_logout(), admin_session_revoke(), alerts_dismiss(), alerts_read(), allowlist_add(), allowlist_remove(), continue_hide() (+28 more)

### Community 18 - "Interests Engine"
Cohesion: 0.06
Nodes (26): admin_activity(), admin_interests(), ai_client(), ai_interpret(), ai_spent(), interest_ai_check(), interest_ai_status(), interest_kind() (+18 more)

### Community 19 - "Desktop Build Config"
Cohesion: 0.05
Nodes (40): afterPack, appId, artifactName, path, type, x, y, copyright (+32 more)

### Community 21 - "Library, Meta and Family Helpers"
Cohesion: 0.08
Nodes (30): aired_at(), alerts_get(), cached_probe(), ep_done(), ep_video_id(), episode_news(), family_liked(), group_ids() (+22 more)

### Community 22 - "Page Routing and Top Bar"
Cohesion: 0.09
Nodes (40): alertsRefresh(), closeWrapped(), drawSync(), findFocus(), focusKey(), liveGate(), loadMe(), nativeFocusBack() (+32 more)

### Community 23 - "New Episodes Tests"
Cohesion: 0.09
Nodes (22): cont_of(), ep(), fresh_of(), in_my_list(), lib_show(), season(), test_aired_at_uses_the_full_time(), test_api_caught_up_card_and_one_alert() (+14 more)

### Community 25 - "Gate, Invites and Subtitles Endpoints"
Cohesion: 0.07
Nodes (25): addon_base(), admin_invite_act(), ass_to_vtt(), banner_summary(), clean_link(), decode_sub(), embed_form(), ext_link_ok() (+17 more)

### Community 26 - "Season Lists"
Cohesion: 0.07
Nodes (20): addon_pool(), dup_key(), dup_name(), DupSet, easter_day(), season_build(), season_by_date(), season_curated() (+12 more)

### Community 27 - "Server Robustness Tests"
Cohesion: 0.07
Nodes (21): client(), fid(), load_watchdog(), test_an_addon_episode_can_be_marked_watched(), go(), test_automatic_error_reports_are_counted_and_can_be_switched_off(), go(), off() (+13 more)

### Community 28 - "Play2 Tests"
Cohesion: 0.13
Nodes (30): client(), play2(), run(), settle(), stream(), test_a_busy_host_goes_last_and_the_note_says_what_is_happening(), go(), test_a_picked_source_plays_first_and_the_rest_are_there_for_when_it_breaks() (+22 more)

### Community 29 - "Guide Parsing and Test Images"
Cohesion: 0.09
Nodes (15): channels(), progs(), read(), xmltv_time(), draw(), hue_color(), ensure_videos(), font() (+7 more)

### Community 30 - "Watchdog and Sounds Tests"
Cohesion: 0.10
Nodes (19): is_mounted(), main(), mount_dev(), remount(), responsive(), run(), set_readahead(), browser() (+11 more)

### Community 31 - "Season Filter Tests"
Cohesion: 0.11
Nodes (22): addon(), browse(), ids(), search(), test_banner_rule_off_keeps_the_title_without_a_banner(), test_browse_answer_has_the_choices(), test_choices_put_now_first_and_hide_small_seasons(), test_hand_picked_first_then_best_rated_and_paged_without_copies() (+14 more)

### Community 32 - "Android Player Logging and Steps"
Cohesion: 0.14
Nodes (3): PlayerActivity, Line, RoundButton

### Community 33 - "Database, Offline and Live Admin"
Cohesion: 0.11
Nodes (32): acct_forgot(), acct_sign_out_device(), addons_remove(), admin_account_remove(), admin_account_reset(), check_channels(), db(), delete_title() (+24 more)

### Community 34 - "iOS Native Downloads"
Cohesion: 0.16
Nodes (3): LocalPlayerVC, NativeDownloads, Live

### Community 36 - "Around test_series_seasons.py"
Cohesion: 0.11
Nodes (15): cinemeta(), meta_addon(), test_a_source_that_forgets_a_season_does_not_take_it_away(), test_addon_with_a_newer_season_is_merged(), test_an_addon_meta_for_a_different_show_is_not_merged(), test_continue_watching_goes_on_to_the_new_season(), test_continue_watching_past_the_known_end_asks_the_show_again(), test_future_season_from_cinemeta_is_kept_and_marked_upcoming() (+7 more)

### Community 37 - "Around streams_for()"
Cohesion: 0.07
Nodes (19): collect_streams(), find_hash(), hd_window(), note_sources(), parse_runtime(), probe_cached(), probe_source(), proxy_headers() (+11 more)

### Community 38 - "Around sounds.js"
Cohesion: 0.07
Nodes (13): createGate(), on(), play(), tune(), volume(), Kino sound effects (doc), Android PlayerActivity system click sounds (open issue), Synthesised D major pentatonic sound family (+5 more)

### Community 39 - "Around lifespan()"
Cohesion: 0.08
Nodes (21): cert_map(), cert_worker(), env(), ext_worker(), ffmpeg_supports_burst(), ffmpeg_supports_tonemap(), hours_env(), intro_jobs() (+13 more)

### Community 40 - "Around server.py"
Cohesion: 0.10
Nodes (19): addon_app(), m_manifest(), resolve(), t_manifest(), cinemeta_app(), manifest(), cinemeta_manifest(), control_routes() (+11 more)

### Community 41 - "Around live_play_inner()"
Cohesion: 0.08
Nodes (20): check_channel(), one(), check_host(), ffnet(), ip_is_public(), live_open(), live_play(), live_play_inner() (+12 more)

### Community 42 - "Around taste.py"
Cohesion: 0.17
Nodes (22): general_rows(), personal_rows(), row(), test_binge_is_capped(), test_cold_start_shows_fewer_personal_rows(), test_completion(), test_decay_halves_after_the_half_life(), test_dedupe_across_rows_and_exclusions() (+14 more)

### Community 43 - "Around test_catalog_rows.py"
Cohesion: 0.14
Nodes (20): req(), test_hero_never_takes_a_title_whose_banner_could_not_be_told(), test_personal_row_title_without_a_banner_stays_with_a_fallback_list_and_catalog_rows_still_drop(), cinemeta_addon(), lib_movie(), req(), shelf(), test_banner_check_is_cached_not_asked_every_time() (+12 more)

### Community 44 - "Around static/offline.js"
Cohesion: 0.10
Nodes (8): checkWants(), drive(), go(), nativeGet(), pump(), resume(), resumeAll(), startMany()

### Community 45 - "Around with"
Cohesion: 0.08
Nodes (27): runs-on, steps, concurrency, cancel-in-progress, group, if, needs, runs-on (+19 more)

### Community 46 - "Around WebViewController"
Cohesion: 0.09
Nodes (4): WebViewController, .preferredStatusBarStyle, .prefersHomeIndicatorAutoHidden, .supportedInterfaceOrientations

### Community 47 - "Around test_banner_fallback.py"
Cohesion: 0.16
Nodes (18): addon_rows_on(), fresh_path(), get_img(), gets(), img_dir(), note(), test_art_list_order(), test_host_trouble_is_never_written_down() (+10 more)

### Community 49 - "Around get"
Cohesion: 0.09
Nodes (24): account_page(), approve_page(), backups_download(), clientlog_get(), error_reports_get(), gate_page(), healthz(), index() (+16 more)

### Community 50 - "Around test_library_health.py"
Cohesion: 0.13
Nodes (16): by_name(), FakeReq, h(), health(), put_movie(), put_show(), seasons(), seed() (+8 more)

### Community 51 - "Around wrap_compute()"
Cohesion: 0.11
Nodes (19): act_describe(), wrap_base(), wrap_bounds(), wrap_compute(), wrap_events(), wrap_get(), wrap_label(), wrap_now_period() (+11 more)

### Community 52 - "Around test_play_start_sends_surround_to_a_scre"
Cohesion: 0.10
Nodes (17): client(), test_an_addon_source_shows_its_sound_in_the_player(), go(), test_head_and_ranges_on_direct_play(), go(), test_play_start_converts_what_the_screen_cannot_decode(), fake_exec(), fake_probe() (+9 more)

### Community 54 - "Around logsafe()"
Cohesion: 0.13
Nodes (19): acct_me(), acct_public(), admin_accounts(), admin_signup_act(), approver_emails(), clientlog(), code_hash(), live_filter_set() (+11 more)

### Community 55 - "Around pageSearch()"
Cohesion: 0.13
Nodes (23): batch(), closePop(), drawFavRow(), drawGuide(), drawStart(), fixMatch(), growShelves(), keyboardOnDemand() (+15 more)

### Community 58 - "Around test_auth.py"
Cohesion: 0.19
Nodes (18): admin_client(), new_device(), old_hash(), test_account_sign_in_still_works(), test_admin_session_tied_to_device(), test_cli_allow_and_remove_device(), test_code_is_bound_to_its_device(), test_csrf_header_needed() (+10 more)

### Community 61 - "Around client_ip()"
Cohesion: 0.18
Nodes (18): access_ok(), acct_session(), client_ip(), current_profile(), device_allowed(), device_code(), device_hint(), device_key() (+10 more)

### Community 62 - "Around pd_open()"
Cohesion: 0.13
Nodes (17): addon_probe(), check_wait(), direct_link(), host_busy(), mp4_faststart(), on_pd_list(), pd_open(), pd_url_ok() (+9 more)

### Community 63 - "Around kids_ok()"
Cohesion: 0.16
Nodes (17): all_summaries(), drop_lib_dupes(), keep_banners(), kids_ok(), kids_profile(), kids_rules(), lib_by_meta_id(), library() (+9 more)

### Community 64 - "Around steps"
Cohesion: 0.09
Nodes (21): runs-on, steps, KINO_KEYSTORE_PASSWORD, KS_B64, jobs, build, name, on (+13 more)

### Community 65 - "Around Sandbox"
Cohesion: 0.14
Nodes (5): free_port(), main(), Sandbox, own_sandbox(), device_app()

### Community 66 - "Around home()"
Cohesion: 0.12
Nodes (14): art_list(), banner_check(), banner_known(), banner_task(), genre_weights(), group_interests(), home(), home_rank() (+6 more)

### Community 67 - "Around pageTitle()"
Cohesion: 0.16
Nodes (21): addTrailerButton(), closeTile(), closeTrailer(), drawStreams(), heroArt(), heroSlide(), heroTrailer(), mountTrailer() (+13 more)

### Community 71 - "Around addon_rows()"
Cohesion: 0.15
Nodes (16): addon_call(), addon_rows(), addon_subs(), one(), library_events(), live_source(), oshash_file(), pluto_url() (+8 more)

### Community 72 - "Around remove_file()"
Cohesion: 0.11
Nodes (15): delete_file(), first(), guess(), join_squashed(), media_list(), note_played(), origin_of(), remove_file() (+7 more)

### Community 73 - "Around play2_source_failed()"
Cohesion: 0.18
Nodes (16): kill_play2(), mark_stream_bad(), pick_sources(), play2_cancel(), play2_get(), play2_job(), play2_log(), play2_new() (+8 more)

### Community 74 - "Around mock()"
Cohesion: 0.15
Nodes (15): add_addon(), fake_request(), mock(), make(), run(), test_pd_open_sends_the_addons_headers(), test_refresh_catalogs_runs_again_for_an_addon_added_during_a_run(), test_refresh_with_a_broken_manifest_is_refused() (+7 more)

### Community 75 - "Around test_play_decision.py"
Cohesion: 0.13
Nodes (8): fid(), test_android_player_user_agent_counts_as_the_app(), test_audio_out_keeps_surround_only_where_it_is_wanted(), test_decide_legacy(), test_decide_with_caps(), test_faststart_and_probe_fields(), test_layout_label(), test_the_real_stream_has_the_channels_asked_for()

### Community 76 - "Around shots.py"
Cohesion: 0.21
Nodes (14): click(), fake_image(), find_axe(), go(), hover(), ids(), play(), play_end() (+6 more)

### Community 77 - "Around stream_file_info()"
Cohesion: 0.15
Nodes (11): art_for_id(), audio_hint_label(), audio_label(), badges(), hls_probe(), is_surround(), lang_name(), layout_label() (+3 more)

### Community 78 - "Around Playback start flow (doc)"
Cohesion: 0.13
Nodes (18): /api/error-report and error_reports table, GET /api/file/{sid}, /api/play (converted stream), /api/play2 server play job, POST /api/prepare/{sid}, nextFrom, Playback start flow (doc), Low memory TV page parking (parkSoon) (+10 more)

### Community 79 - "Around box_mounted()"
Cohesion: 0.14
Nodes (15): backup_list(), backup_now(), backup_state(), backup_worker(), backups_get(), backups_run(), box_mounted(), disk() (+7 more)

### Community 80 - "Around meta_lookup()"
Cohesion: 0.16
Nodes (11): cached_meta(), interest_lookups(), merge_videos(), merged_series_meta(), meta_lookup(), meta_put(), rank_by_popularity(), one() (+3 more)

### Community 81 - "Around ext_preview()"
Cohesion: 0.20
Nodes (14): cinemeta_search(), ext_poster(), ext_preview(), external_title(), external_video(), https_url(), in_list(), listed_meta() (+6 more)

### Community 82 - "Around refresh_pluto()"
Cohesion: 0.15
Nodes (15): classify_junk(), db_chunks(), live_country(), live_group(), live_rank(), migrate(), parse_m3u(), pluto_time() (+7 more)

### Community 83 - "Around meta_light()"
Cohesion: 0.14
Nodes (11): followed_series(), interest_ext_meta(), interest_meta_of(), interest_signals(), meta_light(), meta_lite(), people_of(), person() (+3 more)

### Community 84 - "Around .client()"
Cohesion: 0.23
Nodes (10): add_admin(), free_port(), Server, srv(), test_admin_brute_force_limit(), test_admin_cookie_flags_and_no_secret_in_body(), test_admin_hash_is_upgraded_on_sign_in(), test_cli_password_reset() (+2 more)

### Community 85 - "Around file_or_404()"
Cohesion: 0.17
Nodes (14): android_app(), count_direct(), counted(), download(), ext_link(), ext_play(), extlink(), file_or_404() (+6 more)

### Community 86 - "Around acct_change_pw()"
Cohesion: 0.18
Nodes (16): acct_change_pw(), acct_fail(), acct_guard(), acct_join(), acct_login(), acct_logout(), acct_reset(), acct_start() (+8 more)

### Community 87 - "Around session_reaper()"
Cohesion: 0.12
Nodes (13): bw_add(), cast_file(), hls_file(), hls_serve(), kill_session(), library_playing(), log_dead(), media_src() (+5 more)

### Community 88 - "Around Kino README"
Cohesion: 0.13
Nodes (17): deploy/nginx/kino.conf, How you get into Kino (auth doc), Admin sign in and session rules, Device code gate flow (Ask for Access), Email accounts (PR #191), Server-side recovery commands, Kino README, Allowed Devices (device approval) (+9 more)

### Community 89 - "Around ac()"
Cohesion: 0.13
Nodes (9): ac(), build_iptv_db(), iptv_db(), live_relay_test(), pluto_client_id(), pluto_get(), pluto_session(), wikidata_person() (+1 more)

### Community 90 - "Around fetch_json()"
Cohesion: 0.15
Nodes (13): addon_error_text(), addons_list(), cat_timeout(), catalog_page(), catalog_url(), one(), fetch_json(), live_addon_row() (+5 more)

### Community 91 - "Around world.py"
Cohesion: 0.17
Nodes (8): img(), all_hashes(), find(), h40(), has_image(), hash_cached(), released(), streams_for()

### Community 92 - "Around test_name_parse.py"
Cohesion: 0.17
Nodes (7): before(), g(), test_audio_hint_from_release_name(), test_fixed_names(), test_ordinary_names_read_as_before(), test_source_language_from_the_name(), test_sync_reads_names_like_the_server()

### Community 94 - "Around profile_admin_edit()"
Cohesion: 0.24
Nodes (13): admin_account_edit(), clean_folder(), clean_icon(), clean_image(), clean_name(), devices_edit(), embed_edit(), folder_rename() (+5 more)

### Community 95 - "Around play_start()"
Cohesion: 0.14
Nodes (9): audio_out(), cast_start(), cast_token(), live_ffmpeg(), parse_caps(), play_start(), transcode_args(), video_start() (+1 more)

### Community 96 - "Around norm()"
Cohesion: 0.19
Nodes (11): avatar_search(), score(), browse(), browse_list(), keep(), catalog_genres(), episode_index(), name_score() (+3 more)

### Community 97 - "Around continue_list()"
Cohesion: 0.17
Nodes (8): cont_hidden(), continue_list(), home_mine(), own_rows(), recent_list(), stream_file(), stream_name(), stream_se()

### Community 98 - "Around prep_run()"
Cohesion: 0.15
Nodes (8): is_hls(), play2_prepare(), prep_run(), prep_view(), prepare(), gone(), stream_facts(), torrent_stats()

### Community 99 - "Around test_season_picker_ui.py"
Cohesion: 0.19
Nodes (5): free_port(), server(), sign_in(), test_every_season_keeps_the_download_button(), tracker_like()

### Community 100 - "Around live_list()"
Cohesion: 0.19
Nodes (8): chan_out(), fav_names(), junk_where(), live_country_where(), live_guide(), live_lang_where(), live_list(), now_next()

### Community 101 - "Around refresh_list()"
Cohesion: 0.16
Nodes (8): demote_copies(), guide_name(), guide_parse(), guide_tag(), keep_tvg(), live_get(), load_guide(), refresh_list()

### Community 102 - "Around rescan()"
Cohesion: 0.14
Nodes (10): fit_score(), initials_of(), library_rescan(), scanner(), match_episode_undo(), merge_same_show(), meta_drop(), purge_notices() (+2 more)

### Community 103 - "Around NativeDownloads.swift"
Cohesion: 0.16
Nodes (5): AVFoundation, AVKit, SceneDelegate, UIKit, WebKit

### Community 104 - "Around behave()"
Cohesion: 0.20
Nodes (10): m_meta(), behave(), catalog_metas(), catalog(), meta(), parse_extra(), episodes(), movie_meta() (+2 more)

### Community 105 - "Around scenarios/helpers.py"
Cohesion: 0.15
Nodes (6): dismiss_wrapped(), loader_story(), to_cw_card(), to_row_card(), card_press(), test_page_hands_over_only_what_to_play()

### Community 106 - "Around test_h_season_filter.py"
Cohesion: 0.18
Nodes (5): grid_names(), same(), season_lists(), season_value(), test_home_row_ends_with_see_more_cards()

### Community 107 - "Around ux-sweep/stubs.py"
Cohesion: 0.21
Nodes (5): Cinemeta, ep_name(), meta(), norm(), TorBox

### Community 108 - "Around base"
Cohesion: 0.15
Nodes (13): ASSETCATALOG_COMPILER_APPICON_NAME, CODE_SIGN_STYLE, CURRENT_PROJECT_VERSION, DERIVE_MACCATALYST_PRODUCT_BUNDLE_IDENTIFIER, DEVELOPMENT_TEAM, INFOPLIST_KEY_CFBundleDisplayName, MARKETING_VERSION, PRODUCT_BUNDLE_IDENTIFIER (+5 more)

### Community 109 - "Around lib_show()"
Cohesion: 0.22
Nodes (8): lib_show(), req(), test_library_show_never_drops_a_season_that_has_not_aired(), test_library_show_page_refreshes_old_details(), test_season_picker_without_a_source_addon_only_has_library_seasons(), test_tracker_in_the_library_offers_season_four(), test_tracker_season_picker_counts_every_episode_the_same_way(), tracker_seasons()

### Community 111 - "Around ensure_meta()"
Cohesion: 0.23
Nodes (9): addon_meta(), best_meta(), cinemeta_lookup(), cinemeta_meta(), ensure_meta(), junk_name(), override_for(), cm() (+1 more)

### Community 112 - "Around Kino test sandbox (README)"
Cohesion: 0.17
Nodes (12): Sound but no picture (doc), Play decision: direct, copy, transcode, Sound without picture / no decoder bug, Playback Info and Playback Problems diagnostics, Surround sound pipeline, Card banner audit (test_h_banners.py), Codec matrix scenarios (test_h_codecs.py, codec_matrix.py), Sandbox fake services (Cinemeta, Torrentio, TorBox, metahub) (+4 more)

### Community 114 - "Around safe_fetch()"
Cohesion: 0.24
Nodes (8): addon_notice(), fetch_json_now(), retry_after(), safe_fetch(), tb_cached(), up_host(), up_note(), UpHost

### Community 115 - "Around shelf_more()"
Cohesion: 0.22
Nodes (7): addon_shelves(), cached_catalog(), cat_tile(), drop_dupes(), shelf_more(), uk_items(), uk_more_left()

### Community 116 - "Around library_health()"
Cohesion: 0.20
Nodes (6): aired(), dated_aired(), health_gaps(), health_ignored(), library_health(), ranges()

### Community 117 - "Around read_json()"
Cohesion: 0.22
Nodes (11): allow_entries(), allowed_nets(), allowlist_get(), android_app_version(), av_json(), pause_state(), read_json(), sync_status() (+3 more)

### Community 118 - "Around stream_row()"
Cohesion: 0.24
Nodes (8): ep_context(), kids_block_stream(), rstream(), save_stream(), set_src_headers(), show_of(), stream_row(), stream_save()

### Community 119 - "Around offline_options()"
Cohesion: 0.20
Nodes (7): get_probe(), offline_make(), offline_options(), offline_plan(), srt_to_vtt(), stress_run(), converter()

### Community 120 - "Around setupDeviceButtons()"
Cohesion: 0.25
Nodes (11): castBar(), castEnded(), castEnsure(), castInit(), castLoad(), castSave(), castSeek(), castStart() (+3 more)

### Community 121 - "Around properties"
Cohesion: 0.18
Nodes (11): properties, CFBundleDisplayName, ITSAppUsesNonExemptEncryption, UIBackgroundModes, UIRequiredDeviceCapabilities, UIStatusBarStyle, UISupportedInterfaceOrientations, UISupportedInterfaceOrientations~ipad (+3 more)

### Community 122 - "Around sandbox/seed.py"
Cohesion: 0.22
Nodes (5): k(), stub(), main(), stale_art(), wrapped_month()

### Community 123 - "Around home_catalogs()"
Cohesion: 0.22
Nodes (7): addon_types(), ext_index_refresh(), features(), home_catalogs(), kind_ok(), shelf_title(), video_type()

### Community 124 - "Around img()"
Cohesion: 0.20
Nodes (8): banner_seen(), img(), img_miss_fresh(), shrink_image(), trim_png(), wrapped_public_bg(), wrapped_public_img(), wrapped_public_pic()

### Community 125 - "Around cli()"
Cohesion: 0.22
Nodes (7): cli(), admin_pw_problem(), ask(), cli_devices(), norm_device_code(), pw_weak(), restore_backup()

### Community 126 - "Around decide_play()"
Cohesion: 0.22
Nodes (5): decide_play(), pix_bits(), vbits(), vdesc(), video_playable()

### Community 127 - "Around embed_items()"
Cohesion: 0.29
Nodes (7): embed_items(), absolute(), item(), walk(), fill_template(), one(), jpath()

### Community 128 - "Around prof_prefs()"
Cohesion: 0.31
Nodes (8): interests_add(), interests_mode(), interests_pin(), interests_remove(), interests_reset(), prof_prefs(), save_prefs(), wrapped_seen()

### Community 129 - "Around Interests and the Home mix (doc)"
Cohesion: 0.22
Nodes (9): pick_up_interests (old, replaced), Interests and the Home mix (doc), Optional Claude interests step, Interests empty for streamed history (root cause), Home mix (own, personal, general rows), HOME_ORDER row order, New episodes: Home card and alerts (doc), Eleven new-episode rules (caught up, strict skips, alert hygiene) (+1 more)

### Community 131 - "Around warm_banners()"
Cohesion: 0.22
Nodes (5): banner_item(), catalog_worker(), season_key(), season_ready(), warm_banners()

### Community 132 - "Around sem_sync()"
Cohesion: 0.22
Nodes (5): ext_doc(), sem_model(), sem_publish(), sem_query(), sem_sync()

### Community 133 - "Around offline_mine()"
Cohesion: 0.25
Nodes (7): offline_cancel(), offline_done(), offline_file(), offline_mine(), offline_remove(), offline_sub(), offline_worker()

### Community 134 - "Around math"
Cohesion: 0.22
Nodes (5): decay(), personal_share(), plan_home(), rank_interests(), title_weight()

### Community 137 - "Around project.yml"
Cohesion: 0.22
Nodes (8): iOS, name, options, bundleIdPrefix, createIntermediateGroups, deploymentTarget, settings, targets

### Community 138 - "Around tests/helpers.py"
Cohesion: 0.25
Nodes (3): episodes(), iso(), now()

### Community 142 - "Around invite_make()"
Cohesion: 0.29
Nodes (5): acct_invite(), acct_required(), admin_invite(), invite_make(), norm_email()

### Community 143 - "Around addon_search()"
Cohesion: 0.29
Nodes (3): addon_search(), one(), DB

### Community 144 - "Around pinned_request()"
Cohesion: 0.29
Nodes (4): banner_probe(), banner_run(), pinned_request(), tb_open()

### Community 145 - "Around guess_uncached()"
Cohesion: 0.29
Nodes (4): fix_catalogue_prefix(), fix_cut_title(), fix_squashed_episode(), guess_uncached()

### Community 146 - "Around wrap_lookup()"
Cohesion: 0.33
Nodes (6): wrap_lookup(), wrap_page(), wrap_public(), wrapped_page(), wrapped_public_card(), wrapped_public_json()

### Community 147 - "Around Kino Electron desktop app"
Cohesion: 0.29
Nodes (7): Kino Electron desktop app, Bundled offline page, Kino for Mac (Electron) README, Kino for iPhone and iPad README, iOS WKWebView wrapper app, Android app (ExoPlayer webview wrapper), Android emulator harness (gtv AVD)

### Community 148 - "Around Kino"
Cohesion: 0.29
Nodes (7): path, info, platform, settings, sources, type, Kino

### Community 150 - "Around diversify()"
Cohesion: 0.40
Nodes (5): diversify(), franchise(), primary_genre(), similarity(), _year()

### Community 151 - "Around .__init__()"
Cohesion: 0.47
Nodes (4): answer(), do_GET(), do_HEAD(), create()

### Community 152 - "Around serve_file()"
Cohesion: 0.33
Nodes (4): placeholder(), serve_file(), chunks(), dl()

### Community 154 - "Around ux-sweep/run.sh"
Cohesion: 0.40
Nodes (5): kenv(), run.sh script, UX_META_PORT, UX_PORT, UX_TB_PORT

### Community 155 - "Around addons_add()"
Cohesion: 0.50
Nodes (4): addons_add(), addons_edit(), fetch_manifest(), refresh_catalogs()

### Community 156 - "Around wikidata_title()"
Cohesion: 0.40
Nodes (3): wd_get(), wd_words(), wikidata_title()

### Community 157 - "Around uk_rows_refresh()"
Cohesion: 0.40
Nodes (3): uk_fill(), uk_order(), uk_rows_refresh()

### Community 158 - "Around offline-worker.js"
Cohesion: 0.60
Nodes (3): download(), text(), wait()

### Community 159 - "Around install.sh"
Cohesion: 0.70
Nodes (4): die(), install.sh script, step(), warn()

### Community 160 - "Around test_a_filter_few_titles_pass_keeps_pagi"
Cohesion: 0.50
Nodes (3): test_a_filter_few_titles_pass_keeps_paging_past_the_scan_limit(), fake_page(), metas()

### Community 163 - "Around embed_test()"
Cohesion: 0.50
Nodes (3): embed_test(), find(), keys()

### Community 165 - "Around offline/offline.js"
Cohesion: 0.50
Nodes (3): err, host, q

### Community 166 - "Around Library Health (doc)"
Cohesion: 0.67
Nodes (4): Library Health (doc), Missing Episodes report, Not Matched report and name parsing, Same Show Twice report

### Community 167 - "Around UIApplicationSceneManifest"
Cohesion: 0.50
Nodes (4): UIApplicationSceneManifest, UIApplicationSupportsMultipleScenes, UISceneConfigurations, UIWindowSceneSessionRoleApplication

### Community 170 - "Around NSAppTransportSecurity"
Cohesion: 0.67
Nodes (3): NSAllowsArbitraryLoads, NSAllowsLocalNetworking, NSAppTransportSecurity

### Community 171 - "Around UILaunchScreen"
Cohesion: 0.67
Nodes (3): UILaunchScreen, UIColorName, UIImageName

## Ambiguous Edges - Review These
- `One loading screen with three forward-only steps` → `Sound gate rules (createGate)`  [AMBIGUOUS]
  docs/sounds.md · relation: semantically_similar_to
- `Player loading screen (#pLoad)` → `Player controls bar (#playerUi)`  [AMBIGUOUS]
  app/static/index.html · relation: conceptually_related_to
- `app/static/app.js (page script)` → `Account gate page (account.html)`  [AMBIGUOUS]
  app/account.html · relation: conceptually_related_to

## Knowledge Gaps
- **31 isolated node(s):** `AVKit`, `.preferredStatusBarStyle`, `.prefersHomeIndicatorAutoHidden`, `.supportedInterfaceOrientations`, `JAVA_HOME` (+26 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1080 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **49 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Kino README` connect `Around Kino README` to `Around Interests and the Home mix (doc)`, `Page Features (menus, live, downloads)`, `Around Kino test sandbox (README)`, `Around Kino Electron desktop app`, `Gate, Invites and Subtitles Endpoints`?**
  _High betweenness centrality (0.139) - this node is a cross-community bridge._
- **What connects `AVKit`, `.preferredStatusBarStyle`, `.prefersHomeIndicatorAutoHidden` to the rest of the system?**
  _31 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Android Emulator Test Harness` be split into smaller, more focused modules?**
  _Cohesion score 0.053534660260809885 - nodes in this community are weakly interconnected._
- **Why does `PlayerActivity` connect `Android Player Logging and Steps` to `Android App: Activities and Engines`, `Android MainActivity (WebView)`, `Around .applyInfo()`, `Around Listener`, `Around Timeline`, `Around .seekTo()`, `Android Player Controls and Dialogs`, `Android Player Menus and Stall Watch`, `Around .startHls()`, `Around .startPlay2()`, `Around org.json.JSONObject`?**
  _High betweenness centrality (0.092) - this node is a cross-community bridge._
- **Should `Browser Sandbox Harness` be split into smaller, more focused modules?**
  _Cohesion score 0.038222646918299095 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `One loading screen with three forward-only steps` and `Sound gate rules (createGate)`?**
  _Edge tagged AMBIGUOUS (relation: semantically_similar_to) - confidence is low._
- **What is the exact relationship between `Player loading screen (#pLoad)` and `Player controls bar (#playerUi)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._