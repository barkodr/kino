// State shared between modules: S (everything that is changed from more than one module), ME (the signed in profile), hooks (functions of higher modules that lower ones call).
import { $ } from "./util.js";

// Everything that is changed from more than one module lives here (S.NAME).
export const S = {
  AUTO_FOCUS: null,
  BACK_UNTIL: 0,
  DL_UNSUB: null,
  EMB: null,
  FAV_PV: null,
  FAV_T: null,
  HERO_T: null,
  KEY_AT: -1e9,
  LAST_FOCUS: null,
  LAST_PAGE: null,
  LIVE_NOW: null,
  NATIVE: null,
  NATIVE_BUSY: 0,
  NAV_HELD: false,
  NAV_KEY: "",
  NAV_T: 0,
  OFFLINE: false,
  OPEN_FIX: null,
  PLAY2_CUR: null,
  PLAY2_ID: null,
  PLAY_N: 0,
  POLL: null,
  PREP_SID: null,
  RECYCLE_TIGHT: false,
  RELOADED: false,
  ROUTE_N: 0,
  SCAN_T: null,
  SEARCH_EMBEDS: [],
  SEASON_PICK: null,
  SIDE_KEY: "",
  SOFT: false,
  SOURCES: null,
  SYNC: null,
  TRAILER_VIEW: null,
  sheetClose: null,
};

// Functions of higher modules that lower ones call, set by main.js before anything starts.
export const hooks = {};



// ---------------------------------------------------------- state
export const ME = { profile: null, admin: null, ip: null };

// Kids profiles never see admin tools, even on a device where the admin is signed in
export const kidsMode = () => !!(ME.profile && ME.profile.kids);
export const isAdmin = () => !!ME.admin && !kidsMode();

// ---------------------------------------------------------- player
export const pl = {
  el: $("#player"), v: $("#video"), info: null, mode: null, hls: null, sid: null, offset: 0, audio: 0,
  cues: null, subId: null, title: null, saveT: null, idleT: null, dragging: false, upNextT: null, upNextShown: false, introSkipped: false, rate: 1,
};