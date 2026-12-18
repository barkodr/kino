// The icon set (SF symbol lookalikes) and the profile avatars.
import { img } from "./util.js";


// ---------------------------------------------------------- icons, simple sf symbols lookalikes
const P = {
  sparkle: "M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z",
  play: "M8 5.14v13.72c0 .8.87 1.3 1.56.88l11.04-6.86a1.03 1.03 0 000-1.76L9.56 4.26A1.03 1.03 0 008 5.14z",
  pause: "M7 4h3.5a1 1 0 011 1v14a1 1 0 01-1 1H7a1 1 0 01-1-1V5a1 1 0 011-1zm6.5 0H17a1 1 0 011 1v14a1 1 0 01-1 1h-3.5a1 1 0 01-1-1V5a1 1 0 011-1z",
  stop: "M7 6h10a1 1 0 011 1v10a1 1 0 01-1 1H7a1 1 0 01-1-1V7a1 1 0 011-1z",
  close: "M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z",
  back10: "M12 5V2L7 6l5 4V7a6 6 0 11-6 6H4a8 8 0 108-8zm-1.6 10.7h-1v-3.3l-1 .3v-.8l1.9-.6h.1v4.4zm4.6-1.8c0 .6-.1 1.1-.4 1.4-.3.3-.6.5-1.1.5-.5 0-.8-.2-1.1-.5-.3-.3-.4-.8-.4-1.4v-.8c0-.6.1-1.1.4-1.4.3-.3.6-.5 1.1-.5s.8.2 1.1.5c.3.3.4.8.4 1.4v.8zm-1-.9c0-.4 0-.6-.1-.8-.1-.2-.2-.3-.4-.3s-.3.1-.4.3c-.1.2-.1.4-.1.8v1c0 .4 0 .6.1.8.1.2.2.3.4.3s.3-.1.4-.3c.1-.2.1-.4.1-.8v-1z",
  fwd10: "M12 5V2l5 4-5 4V7a6 6 0 106 6h2a8 8 0 11-8-8zm-1.6 10.7h-1v-3.3l-1 .3v-.8l1.9-.6h.1v4.4zm4.6-1.8c0 .6-.1 1.1-.4 1.4-.3.3-.6.5-1.1.5-.5 0-.8-.2-1.1-.5-.3-.3-.4-.8-.4-1.4v-.8c0-.6.1-1.1.4-1.4.3-.3.6-.5 1.1-.5s.8.2 1.1.5c.3.3.4.8.4 1.4v.8zm-1-.9c0-.4 0-.6-.1-.8-.1-.2-.2-.3-.4-.3s-.3.1-.4.3c-.1.2-.1.4-.1.8v1c0 .4 0 .6.1.8.1.2.2.3.4.3s.3-.1.4-.3c.1-.2.1-.4.1-.8v-1z",
  full: "M5 5h5v2H7v3H5V5zm9 0h5v5h-2V7h-3V5zM5 14h2v3h3v2H5v-5zm12 0h2v5h-5v-2h3v-3z",
  exitfull: "M8 5h2v5H5V8h3V5zm6 0h2v3h3v2h-5V5zM5 14h5v5H8v-3H5v-2zm9 0h5v2h-3v3h-2v-5z",
  vol: "M4 9h4l5-4v14l-5-4H4V9zm12.5 3a4.5 4.5 0 00-2.5-4v8a4.5 4.5 0 002.5-4zM14 3.2v2.1a7 7 0 010 13.4v2.1a9 9 0 000-17.6z",
  mute: "M4 9h4l5-4v14l-5-4H4V9zm12.6.2l1.4-1.4 2 2 2-2 1.4 1.4-2 2 2 2-1.4 1.4-2-2-2 2-1.4-1.4 2-2-2-2z",
  cc: "M4 5h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V7a2 2 0 012-2zm1.5 5v4c0 .8.7 1.5 1.5 1.5h2.5V14H7v-4h2.5V8.5H7c-.8 0-1.5.7-1.5 1.5zm7 0v4c0 .8.7 1.5 1.5 1.5h2.5V14H14v-4h2.5V8.5H14c-.8 0-1.5.7-1.5 1.5z",
  audio: "M12 3a9 9 0 00-9 9v6a3 3 0 003 3h2v-8H5v-1a7 7 0 0114 0v1h-3v8h2a3 3 0 003-3v-6a9 9 0 00-9-9z",
  download: "M11 4h2v8.2l3.3-3.3 1.4 1.4L12 16l-5.7-5.7 1.4-1.4 3.3 3.3V4zM5 18h14v2H5z",
  search: "M10 3a7 7 0 015.6 11.2l4.6 4.6-1.4 1.4-4.6-4.6A7 7 0 1110 3zm0 2a5 5 0 100 10 5 5 0 000-10z",
  refresh: "M12 5V2L8 6l4 4V7a5 5 0 11-5 5H5a7 7 0 107-7z",
  check: "M9 16.2l-3.5-3.5L4 14.2l5 5 11-11-1.5-1.4z",
  list: "M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z",
  plus: "M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z",
  link: "M3.9 12c0-1.7 1.4-3.1 3.1-3.1h4V7H7c-2.8 0-5 2.2-5 5s2.2 5 5 5h4v-1.9H7c-1.7 0-3.1-1.4-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.7 0 3.1 1.4 3.1 3.1s-1.4 3.1-3.1 3.1h-4V17h4c2.8 0 5-2.2 5-5s-2.2-5-5-5z",
  up: "M2 10h4v11H2zm6 11h9.2c.9 0 1.6-.6 1.9-1.4l2.6-7.2c.3-1-.4-2.1-1.5-2.1H14l.9-4.5c.2-.9-.2-1.8-1-2.2L13 3 8 9v12z",
  down: "M22 14h-4V3h4zM16 3H6.8c-.9 0-1.6.6-1.9 1.4L2.3 11.6c-.3 1 .4 2.1 1.5 2.1H10l-.9 4.5c-.2.9.2 1.8 1 2.2l.9.6 5-6V3z",
  love: "M1 11h3v9H1zm5 9h7.4c.8 0 1.4-.5 1.7-1.2l2-5.6c.3-.9-.4-1.9-1.4-1.9H12l.7-3.6c.1-.7-.2-1.4-.8-1.7L11 5.6 6 11v9zm8.6-14.7L19 1l.6.4c.6.4.9 1.1.8 1.7L19.8 6H23c1 0 1.7 1 1.4 1.9l-1.7 4.8-2-2 .6-1.6H16.6z",
  pencil: "M4 17.2V20h2.8l8.3-8.3-2.8-2.8L4 17.2zM19.7 7a1 1 0 000-1.4l-1.3-1.3a1 1 0 00-1.4 0L15.9 5.4l2.8 2.8L19.7 7z",
  gear: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.49.49 0 00-.59-.22l-2.39.96a7 7 0 00-1.62-.94l-.36-2.54a.48.48 0 00-.48-.41h-3.84a.47.47 0 00-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 00-.59.22L2.74 8.87a.47.47 0 00.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.48.48 0 00-.12-.61zM12 15.6a3.6 3.6 0 110-7.2 3.6 3.6 0 010 7.2z",
  trash: "M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7z",
  wand: "M3 19.6L13.6 9l1.4 1.4L4.4 21zM15 3l.9 2.1L18 6l-2.1.9L15 9l-.9-2.1L12 6l2.1-.9zm5 6l.6 1.4L22 11l-1.4.6L20 13l-.6-1.4L18 11l1.4-.6z",
  cast: "M21 3H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11z",
  airplay: "M5 4h14a2 2 0 012 2v9a2 2 0 01-2 2h-2.2l-1.6-2H19V6H5v9h3.8l-1.6 2H5a2 2 0 01-2-2V6a2 2 0 012-2zm7 9l6 7H6z",
  pip: "M3 5h18a1 1 0 011 1v12a1 1 0 01-1 1H3a1 1 0 01-1-1V6a1 1 0 011-1zm1 2v10h16V7zm7 4h8v5h-8z",
  speed: "M12 4a9 9 0 00-7.8 13.5l1.7-1A7 7 0 1119 12h2a9 9 0 00-9-8zm4.2 4.3l-5.6 4.1a1.8 1.8 0 102.5 2.5z",
  skip: "M5 5.5v13l9-6.5zm10 0v13h3v-13z",
  lock: "M7 10V7a5 5 0 0110 0v3h1a1 1 0 011 1v9a1 1 0 01-1 1H6a1 1 0 01-1-1v-9a1 1 0 011-1zm2 0h6V7a3 3 0 00-6 0z",
  more: "M6 10.5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3zm6 0a1.5 1.5 0 110 3 1.5 1.5 0 010-3z",
  flag: "M5 3h2v18H5zm3 1h10l-2 4 2 4H8z",
  sources: "M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z",
  mic: "M12 14a3 3 0 003-3V5a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.9V21h2v-3.1A7 7 0 0019 11z",
  globe: "M12 2a10 10 0 100 20 10 10 0 000-20zm6.9 6h-3a15.7 15.7 0 00-1.4-3.6A8 8 0 0118.9 8zM12 4a14 14 0 011.9 4h-3.8A14 14 0 0112 4zM4.3 14a8.2 8.2 0 010-4h3.4a16.5 16.5 0 000 4zm.8 2h3a15.7 15.7 0 001.4 3.6A8 8 0 015.1 16zm3-8h-3a8 8 0 014.3-3.6A15.7 15.7 0 008.1 8zM12 20a14 14 0 01-1.9-4h3.8A14 14 0 0112 20zm2.3-6H9.7a14.7 14.7 0 010-4h4.6a14.7 14.7 0 010 4zm.3 5.6a15.7 15.7 0 001.4-3.6h3a8 8 0 01-4.4 3.6zm1.7-5.6a16.5 16.5 0 000-4h3.4a8.2 8.2 0 010 4z",
  eye: "M12 5C6.5 5 2.7 8.6 1 12c1.7 3.4 5.5 7 11 7s9.3-3.6 11-7c-1.7-3.4-5.5-7-11-7zm0 11.5a4.5 4.5 0 110-9 4.5 4.5 0 010 9zm0-7a2.5 2.5 0 100 5 2.5 2.5 0 000-5z",
  kids: "M12 2a3 3 0 110 6 3 3 0 010-6zm-5 7h10l-1.5 6H14v7h-4v-7H8.5z",
  home: "M12 3.2l9 7.6V21a1 1 0 01-1 1h-5.5v-6.5h-5V22H4a1 1 0 01-1-1V10.8z",
  film: "M4 4h16a1 1 0 011 1v14a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1zm1 2v2h2V6zm12 0v2h2V6zM5 10v4h2v-4zm12 0v4h2v-4zM5 16v2h2v-2zm12 0v2h2v-2zM9 6v12h6V6z",
  tv: "M3 5h18a1 1 0 011 1v11a1 1 0 01-1 1h-6v2h3v2H6v-2h3v-2H3a1 1 0 01-1-1V6a1 1 0 011-1z",
  bell: "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 00-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z",
  bookmark: "M6 3h12a1 1 0 011 1v17.2a.5.5 0 01-.8.4L12 17.5l-6.2 4.1a.5.5 0 01-.8-.4V4a1 1 0 011-1z",
  server: "M4 3h16a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1zm2 3v1.5h2V6zM4 14h16a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1v-5a1 1 0 011-1zm2 3v1.5h2V17z",
  chevron: "M7.4 9.2L12 13.8l4.6-4.6L18 10.6l-6 6-6-6z",
  sun: "M12 7a5 5 0 110 10 5 5 0 010-10zm-1-5h2v3h-2zm0 17h2v3h-2zM2 11h3v2H2zm17 0h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zm12.1 12.1l1.4-1.4 2.1 2.1-1.4 1.4zM4.2 18.4l2.1-2.1 1.4 1.4-2.1 2.1zM16.3 6.3l2.1-2.1 1.4 1.4-2.1 2.1z",
  moon: "M14.5 2.5A9.5 9.5 0 1021.5 15 8 8 0 0114.5 2.5z",
  auto: "M12 2a10 10 0 100 20 10 10 0 000-20zm0 2v16a8 8 0 010-16z",
  people: "M9 11a4 4 0 110-8 4 4 0 010 8zm8 0a3 3 0 110-6 3 3 0 010 6zM2 20c0-3.3 3.1-6 7-6s7 2.7 7 6v1H2zm15.5-5.9c2.6.4 4.5 2.4 4.5 4.9v1h-4v-1c0-1.9-.2-3.4-.5-4.9z",
  back: "M15.4 4.6L8 12l7.4 7.4 1.4-1.4-6-6 6-6z",
  info: "M12 2a10 10 0 100 20 10 10 0 000-20zm1 15h-2v-6h2zm0-8h-2V7h2z",
  clock: "M12 2a10 10 0 100 20 10 10 0 000-20zm0 2a8 8 0 110 16 8 8 0 010-16zm-1 3v5.4l4.3 2.6 1-1.7-3.3-2V7z",
  person: "M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 2c-4.4 0-8 2.5-8 5.5V21h16v-1.5c0-3-3.6-5.5-8-5.5z",
  chevronR: "M9.2 6.6L13.8 11.2 9.2 15.8 10.6 17.2l6-6-6-6z",
  chevronL: "M14.8 6.6L10.2 11.2l4.6 4.6-1.4 1.4-6-6 6-6z",
  live: "M21 6h-7.6l3.3-3.3-.7-.7L12 6 8 2l-.7.7L10.6 6H3a2 2 0 00-2 2v12a2 2 0 002 2h18a2 2 0 002-2V8a2 2 0 00-2-2zm0 14H3V8h18zM9 10v8l7-4z",
  guide: "M3 4h18v2H3zm0 4h5v5H3zm7 0h11v5H10zm-7 7h9v5H3zm11 0h7v5h-7z",
  video: "M4 6h12a2 2 0 012 2v1.5l4-2.5v10l-4-2.5V16a2 2 0 01-2 2H4a2 2 0 01-2-2V8a2 2 0 012-2z",
  puzzle: "M20.5 11H19V7a2 2 0 00-2-2h-4V3.5a2.5 2.5 0 00-5 0V5H4a2 2 0 00-2 2v3.8h1.5a2.7 2.7 0 010 5.4H2V20a2 2 0 002 2h3.8v-1.5a2.7 2.7 0 015.4 0V22H17a2 2 0 002-2v-4h1.5a2.5 2.5 0 000-5z",
  trailer: "M4 5h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V7a2 2 0 012-2zM10 8.5v7l6-3.5z",
};
export const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

// Profile icons, made for kino. The order matters, profiles store the number
export const AV = [
  ["Popcorn", "#ff5f6d", "#ffc371", '<path d="M18 28h28l-4 26H22z" fill="#fff"/><path d="M24.5 28l1.8 26M32 28v26M39.5 28l-1.8 26" stroke="#ff5f6d" stroke-width="3"/><circle cx="22" cy="24" r="6" fill="#fff"/><circle cx="32" cy="19" r="7.5" fill="#fff"/><circle cx="42" cy="24" r="6" fill="#fff"/>'],
  ["Rocket", "#4facfe", "#5e5ce6", '<path d="M32 9c8.5 6.5 12.5 15.5 12.5 27L39 42H25l-5.5-6C19.5 24.5 23.5 15.5 32 9z" fill="#fff"/><circle cx="32" cy="27" r="5" fill="#5e5ce6"/><path d="M20 35l-6 11 9-3zM44 35l6 11-9-3z" fill="#fff" opacity=".8"/><path d="M27 44h10l-5 11z" fill="#ffd166"/>'],
  ["Ghost", "#8e2de2", "#4a00e0", '<path d="M18 52V30a14 14 0 0128 0v22l-5-4-4.5 4-4.5-4-4.5 4-4.5-4z" fill="#fff"/><circle cx="26.5" cy="30" r="3.2" fill="#4a00e0"/><circle cx="37.5" cy="30" r="3.2" fill="#4a00e0"/><ellipse cx="32" cy="39" rx="3" ry="2.2" fill="#4a00e0"/>'],
  ["Cat", "#f7971e", "#ffd200", '<path d="M15 27l4-15 11 8h4l11-8 4 15v9c0 9.4-7.6 17-17 17s-17-7.6-17-17z" fill="#fff"/><ellipse cx="25" cy="34" rx="3" ry="4" fill="#333"/><ellipse cx="39" cy="34" rx="3" ry="4" fill="#333"/><path d="M29.5 41h5L32 43.6z" fill="#ff7aa2"/>'],
  ["Planet", "#11998e", "#38ef7d", '<circle cx="32" cy="32" r="13" fill="#fff"/><ellipse cx="32" cy="32" rx="25" ry="7.5" fill="none" stroke="#fff" stroke-width="3.2" transform="rotate(-20 32 32)" opacity=".85"/><circle cx="27" cy="28" r="2.6" fill="#11998e" opacity=".5"/>'],
  ["Bolt", "#f12711", "#f5af19", '<path d="M36 7L15 36h14l-4 21 23-31H34z" fill="#fff"/>'],
  ["Star", "#fc5c7d", "#6a82fb", '<path d="M32 9l6.8 14.5 15.7 1.8-11.6 10.8 3.2 15.6L32 44l-14.1 7.7 3.2-15.6L9.5 25.3l15.7-1.8z" fill="#fff"/>'],
  ["Moon", "#141e30", "#3a6073", '<path d="M40 11a21 21 0 1013 31A17 17 0 0140 11z" fill="#fff"/><circle cx="48" cy="15" r="2" fill="#fff"/><circle cx="54" cy="25" r="1.4" fill="#fff"/>'],
  ["Wave", "#2193b0", "#6dd5ed", '<path d="M6 41c6.5-8 13-8 19.5 0s13 8 19.5 0 13-8 13-4v16H6z" fill="#fff"/><path d="M6 29c6.5-8 13-8 19.5 0s13 8 19.5 0 9-5.5 13-4" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" opacity=".7"/>'],
  ["Peak", "#355c7d", "#c06c84", '<path d="M5 51l19-28 9 12 7-9 19 25z" fill="#fff"/><path d="M24 23l-4.4 6.5 4.4-1.5 4 2.5z" fill="#355c7d" opacity=".35"/><circle cx="47" cy="15" r="5" fill="#fff" opacity=".85"/>'],
  ["Flame", "#ee0979", "#ff6a00", '<path d="M32 7c4.5 10.5 14.5 14.5 14.5 29a14.5 14.5 0 01-29 0c0-7.5 4.2-11.6 6.4-14.6 1 5.2 4 7.5 6.2 7.5-2-8.4 0-14.9 1.9-21.9z" fill="#fff"/><path d="M32 33c2.5 4 6 6 6 11a6 6 0 01-12 0c0-4 3.5-6 6-11z" fill="#ff6a00"/>'],
  ["Gamer", "#00b09b", "#96c93d", '<path d="M20 21h24a10 10 0 0110 10l2.2 13a6.2 6.2 0 01-10.5 4.6L40.5 43h-17l-5.2 5.6A6.2 6.2 0 017.8 44L10 31a10 10 0 0110-10z" fill="#fff"/><path d="M21 28v9M16.5 32.5h9" stroke="#00b09b" stroke-width="3.4" stroke-linecap="round"/><circle cx="42" cy="30" r="2.7" fill="#00b09b"/><circle cx="47" cy="35.5" r="2.7" fill="#00b09b"/>'],
  ["Tune", "#c471f5", "#fa71cd", '<path d="M25 15l23-5.5v31.5a7.5 7.5 0 11-4.4-6.8V18.6L29.4 21.9v24.6a7.5 7.5 0 11-4.4-6.8z" fill="#fff"/>'],
  ["Director", "#232526", "#636b72", '<rect x="11" y="27" width="42" height="26" rx="3.5" fill="#fff"/><path d="M11 19.5l39-8.5 2.2 9.5-39 8.5z" fill="#fff"/><path d="M19 17.8l5.4 7.6M29 15.6l5.4 7.6M39 13.4l5.4 7.6" stroke="#3a3d40" stroke-width="3.2"/>'],
  ["Alien", "#56ab2f", "#a8e063", '<path d="M32 9c12.2 0 21 9 21 20.5C53 43 41.5 55 32 55S11 43 11 29.5C11 18 19.8 9 32 9z" fill="#fff"/><path d="M19.5 30c4.5 0 9.6 2.3 10.8 7.6-5.4 1-10.8-2.2-10.8-7.6zM44.5 30c-4.5 0-9.6 2.3-10.8 7.6 5.4 1 10.8-2.2 10.8-7.6z" fill="#2d5016"/>'],
  ["Crown", "#b8860b", "#ffd700", '<path d="M9 21l12 11 11-17 11 17 12-11-4.5 27h-37z" fill="#fff"/><rect x="13.5" y="50" width="37" height="4.5" rx="2.2" fill="#fff"/><circle cx="32" cy="38" r="3" fill="#b8860b"/>'],
  ["Leaf", "#134e5e", "#71b280", '<path d="M51 11C26 11 13 23.5 13 40.5c0 4.2 1 8.3 3.2 11.4 3.2-12.6 11.6-22 23-27.2C30 32 23.6 40.5 20.5 53c3 1.1 6.3 1.6 9.5 1.6C49 54.6 53.3 33.6 51 11z" fill="#fff"/>'],
  ["Dice", "#e53935", "#e35d5b", '<rect x="13" y="13" width="38" height="38" rx="9" fill="#fff"/><circle cx="23.5" cy="23.5" r="3.8" fill="#e53935"/><circle cx="32" cy="32" r="3.8" fill="#e53935"/><circle cx="40.5" cy="40.5" r="3.8" fill="#e53935"/><circle cx="40.5" cy="23.5" r="3.8" fill="#e53935"/><circle cx="23.5" cy="40.5" r="3.8" fill="#e53935"/>'],
  ["Pizza", "#ff9966", "#ff5e62", '<path d="M12 17c13-6.5 27-6.5 40 0L32 56z" fill="#fff"/><path d="M12 17c13-6.5 27-6.5 40 0l-2.6 5.6c-11.6-5.2-23.2-5.2-34.8 0z" fill="#ffd166"/><circle cx="27" cy="30" r="3.6" fill="#ff5e62"/><circle cx="37.5" cy="34" r="3.6" fill="#ff5e62"/><circle cx="31" cy="42" r="3.2" fill="#ff5e62"/>'],
  ["Robot", "#43cea2", "#185a9d", '<rect x="16" y="20" width="32" height="28" rx="7" fill="#fff"/><rect x="30" y="11" width="4" height="9" fill="#fff"/><circle cx="32" cy="10" r="3.5" fill="#fff"/><circle cx="25" cy="32" r="4" fill="#185a9d"/><circle cx="39" cy="32" r="4" fill="#185a9d"/><rect x="25" y="40" width="14" height="3" rx="1.5" fill="#185a9d"/><rect x="10" y="28" width="4" height="12" rx="2" fill="#fff"/><rect x="50" y="28" width="4" height="12" rx="2" fill="#fff"/>'],
  ["Heart", "#ff416c", "#ff4b2b", '<path d="M32 53S10 39.5 10 24.5A11.5 11.5 0 0132 18a11.5 11.5 0 0122 6.5C54 39.5 32 53 32 53z" fill="#fff"/>'],
  ["Diamond", "#00c6ff", "#0072ff", '<path d="M20 14h24l10 12-22 26L10 26z" fill="#fff"/><path d="M10 26h44M24 14l-4 12 12 26 12-26-4-12" stroke="#0072ff" stroke-width="2.2" fill="none" stroke-linejoin="round" opacity=".55"/>'],
  ["Sun", "#f7b733", "#fc4a1a", '<circle cx="32" cy="32" r="11" fill="#fff"/><path d="M32 9v7M32 48v7M9 32h7M48 32h7M15.7 15.7l5 5M43.3 43.3l5 5M15.7 48.3l5-5M43.3 20.7l5-5" stroke="#fff" stroke-width="4" stroke-linecap="round"/>'],
  ["Cloud", "#89f7fe", "#66a6ff", '<path d="M20 47a10 10 0 01-1.2-19.9A14 14 0 0146 23.5 11.5 11.5 0 0147 47z" fill="#fff"/>'],
  ["Camera", "#606c88", "#3f4c6b", '<rect x="10" y="20" width="44" height="30" rx="6" fill="#fff"/><path d="M24 21l3-7h10l3 7z" fill="#fff"/><circle cx="32" cy="35" r="9" fill="#3f4c6b"/><circle cx="32" cy="35" r="4.6" fill="#fff"/>'],
  ["Ticket", "#f7971e", "#ffd200", '<path d="M10 20h44v8a4 4 0 000 8v8H10v-8a4 4 0 000-8z" fill="#fff"/><path d="M40 22v20" stroke="#f7971e" stroke-width="2.6" stroke-dasharray="3 3"/>'],
  ["Football", "#11998e", "#0f9b0f", '<circle cx="32" cy="32" r="21" fill="#fff"/><path d="M32 23.5l8 5.8-3 9.4H27l-3-9.4z" fill="#222"/><path d="M32 23.5V12M40 29.3l10.5-3.4M37 38.7l6.5 9M27 38.7l-6.5 9M24 29.3l-10.5-3.4" stroke="#222" stroke-width="2.4"/>'],
  ["Headphones", "#7f00ff", "#e100ff", '<path d="M14 40v-6a18 18 0 0136 0v6" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><rect x="10" y="36" width="11" height="17" rx="4" fill="#fff"/><rect x="43" y="36" width="11" height="17" rx="4" fill="#fff"/>'],
  ["Paw", "#c79081", "#a0522d", '<ellipse cx="32" cy="42" rx="11" ry="9" fill="#fff"/><ellipse cx="18" cy="30" rx="5" ry="6.5" fill="#fff"/><ellipse cx="46" cy="30" rx="5" ry="6.5" fill="#fff"/><ellipse cx="25" cy="19" rx="5" ry="6.5" fill="#fff"/><ellipse cx="39" cy="19" rx="5" ry="6.5" fill="#fff"/>'],
  ["Rainbow", "#a18cd1", "#fb8ad1", '<path d="M10 46a22 22 0 0144 0" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/><path d="M18 46a14 14 0 0128 0" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" opacity=".75"/><path d="M26 46a6 6 0 0112 0" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round" opacity=".5"/>'],
  ["Coffee", "#603813", "#b29f94", '<path d="M14 25h30v13a12 12 0 01-12 12h-6a12 12 0 01-12-12z" fill="#fff"/><path d="M44 29h3a6 6 0 010 12h-4" fill="none" stroke="#fff" stroke-width="4"/><path d="M22 10c-2 3 2 5 0 8M30 10c-2 3 2 5 0 8M38 10c-2 3 2 5 0 8" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".8"/>'],
  ["Ice Cream", "#f857a6", "#ff5858", '<path d="M22 33h20L32 57z" fill="#ffd8a8"/><circle cx="32" cy="22" r="11" fill="#fff"/><circle cx="23.5" cy="29.5" r="6.5" fill="#fff"/><circle cx="40.5" cy="29.5" r="6.5" fill="#fff"/>'],
  ["Skull", "#434343", "#000000", '<path d="M32 10c-12 0-20 8-20 19 0 6 3 10 7 12v7h26v-7c4-2 7-6 7-12 0-11-8-19-20-19z" fill="#fff"/><circle cx="24.5" cy="30" r="5" fill="#222"/><circle cx="39.5" cy="30" r="5" fill="#222"/><path d="M30 38h4l-2 4z" fill="#222"/><path d="M26.5 48v5M32 48v5M37.5 48v5" stroke="#222" stroke-width="2.4"/>'],
  ["Fish", "#36d1dc", "#5b86e5", '<path d="M8 32c8-12 24-14 36-4l10-8v24l-10-8C32 46 16 44 8 32z" fill="#fff"/><circle cx="20" cy="30" r="2.8" fill="#5b86e5"/>'],
  ["Panda", "#2c3e50", "#4ca1af", '<circle cx="17" cy="18" r="7" fill="#fff"/><circle cx="47" cy="18" r="7" fill="#fff"/><circle cx="32" cy="35" r="19" fill="#fff"/><ellipse cx="25" cy="33" rx="4" ry="5" fill="#333"/><ellipse cx="39" cy="33" rx="4" ry="5" fill="#333"/><ellipse cx="32" cy="43" rx="4" ry="3" fill="#333"/>'],
  ["Trophy", "#f09819", "#edde5d", '<path d="M20 10h24v12a12 12 0 01-24 0z" fill="#fff"/><path d="M20 14h-6a7 7 0 007 10M44 14h6a7 7 0 01-7 10" fill="none" stroke="#fff" stroke-width="3.5"/><rect x="29" y="33" width="6" height="10" fill="#fff"/><rect x="20" y="43" width="24" height="8" rx="2" fill="#fff"/>'],
];
// Picture icons are "img|url" (posters and memes) or "logo|slug|hex" (brand logos from simple-icons)
export const LOGO_BASE = "https://cdn.jsdelivr.net/npm/simple-icons@16.36.0/icons/";
const lightHex = (h) => { const n = parseInt(h, 16); return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) > 165; };
const darker = (h) => { const n = parseInt(h, 16); const d = (v) => Math.round(v * 0.62).toString(16).padStart(2, "0"); return d(n >> 16) + d((n >> 8) & 255) + d(n & 255); };
function avParts(p) {
  const v = (p && p.image) || "";
  if (v.startsWith("logo|")) {
    const [, slug, hx] = v.split("|");
    return { cls: `av-logo ${lightHex(hx) ? "light" : ""}`, style: `--a:#${hx};--b:#${darker(hx)}`, html: `<img src="${img(LOGO_BASE + slug + ".svg")}" alt="" loading="lazy" data-fallback="hide">` };
  }
  if (v.startsWith("img|")) return { cls: "av-img", style: "", html: `<img src="${img(v.slice(4), 0, 240)}" alt="" loading="lazy" data-fallback="hide">` };
  const a = AV[p ? p.icon : 0] || AV[0];
  return { cls: "", style: `--a:${a[1]};--b:${a[2]}`, html: `<svg viewBox="0 0 64 64">${a[3]}</svg>` };
}
// A profiles icon. Joint profiles without there own picture show both peoples icons overlapping
export function pav(p, cls = "") {
  if (p && !p.image && p.members && p.members.length > 1) {
    return `<span class="av av-duo ${cls}" aria-hidden="true">${p.members.slice(0, 2).map((m) => { const x = avParts(m); return `<span class="av-half ${x.cls}" style="${x.style}">${x.html}</span>`; }).join("")}</span>`;
  }
  const x = avParts(p);
  return `<span class="av ${cls} ${x.cls}" style="${x.style}" aria-hidden="true">${x.html}</span>`;
}
export const avatar = (i, cls = "") => pav({ icon: i }, cls);