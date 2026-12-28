// localStorage persistence: favorite club, starred matches, UI state.
import { safeHttpsUrl } from "./api.js";
const FAV_KEY = "pitchpulse:favoriteClub";
const STAR_KEY = "pitchpulse:starredMatches";
const COLLAPSED_KEY = "pitchpulse:sidebarCollapsed";
const FILTER_KEY = "pitchpulse:activeFilter";
const DATE_KEY = "pitchpulse:selectedDate";
const LEAGUE_KEY = "pitchpulse:selectedLeague";

function read(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
  catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}
export const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

// Favorite club: { id, name, logo, abbr, leagueSlug, leagueName }
// Parsed once and cached in memory (was a localStorage read + JSON.parse on
// every call — matches rows/banner/sidebar check it many times per render).
let favCache = undefined; // undefined = not loaded yet
export function getFavoriteClub() {
  if (favCache === undefined) {
    const club = read(FAV_KEY, null);
    favCache = club && typeof club === "object" ? { ...club, logo: safeHttpsUrl(club.logo || "") } : null;
  }
  return favCache ? { ...favCache } : null;
}
export function setFavoriteClub(club) {
  favCache = club ? { ...club, logo: safeHttpsUrl(club.logo || "") } : null;
  if (club) write(FAV_KEY, favCache); else { try { localStorage.removeItem(FAV_KEY); } catch { /* noop */ } }
  emit("pp:favorite-changed", { club });
}

// Starred matches: "leagueSlug:eventId" keys, kept as an in-memory Set for
// O(1) isStarred() lookups (was read+parse+Array.includes on every call).
const STARRED_MAX = 500;
let starredSet = null; // null = not loaded yet
function loadStarredSet() {
  if (!starredSet) {
    const v = read(STAR_KEY, []);
    starredSet = new Set(Array.isArray(v) ? v.filter((k) => typeof k === "string") : []);
  }
  return starredSet;
}
export function getStarred() { return [...loadStarredSet()]; }
export function isStarred(key) { return loadStarredSet().has(key); }
export function toggleStar(key) {
  const set = loadStarredSet();
  const starred = !set.has(key);
  if (starred) {
    set.add(key);
    while (set.size > STARRED_MAX) set.delete(set.values().next().value); // evict oldest
  } else {
    set.delete(key);
  }
  const next = [...set];
  write(STAR_KEY, next); // write() swallows quota errors — in-memory Set stays correct
  emit("pp:starred-changed", { key, starred, starredList: next });
  return starred;
}

// Cross-tab edits invalidate the in-memory caches on next read.
try {
  window.addEventListener("storage", (e) => {
    if (e.key === FAV_KEY) favCache = undefined;
    if (e.key === STAR_KEY) starredSet = null;
  });
} catch { /* non-browser env */ }

// Manual "Refresh Live Data" cooldown: rapid clicks must not spam requests.
const REFRESH_COOLDOWN_MS = 3000;
let lastManualRefreshAt = 0;
export function tryManualRefresh(now = Date.now()) {
  if (now - lastManualRefreshAt < REFRESH_COOLDOWN_MS) return false;
  lastManualRefreshAt = now;
  return true;
}

export function getSidebarCollapsed() { return read(COLLAPSED_KEY, false) === true; }
export function setSidebarCollapsed(v) { write(COLLAPSED_KEY, !!v); }

export function getActiveFilter() { return read(FILTER_KEY, "All"); }
export function setActiveFilter(v) { write(FILTER_KEY, v); }
export function getSelectedDate() { return read(DATE_KEY, null); }
export function setSelectedDate(v) { write(DATE_KEY, v); }
export function getTheme() {
  try { return localStorage.getItem("pp_theme") === "light" ? "light" : "dark"; } catch { return "dark"; }
}
export function setTheme(theme) {
  const v = theme === "light" ? "light" : "dark";
  try { localStorage.setItem("pp_theme", v); } catch { /* noop */ }
  document.documentElement.dataset.theme = v;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", v === "light" ? "#F4F7FB" : "#07090F");
  window.dispatchEvent(new CustomEvent("pp:theme-changed", { detail: { theme: v } }));
}

const PLAYERS_KEY = "pitchpulse:playersSelection";
export function getPlayersSelection() { return read(PLAYERS_KEY, null); }
export function setPlayersSelection(leagueSlug, teamId) { write(PLAYERS_KEY, { leagueSlug, teamId }); }

export function getSelectedLeague() { return read(LEAGUE_KEY, null); }
export function setSelectedLeague(slug) {
  if (slug) write(LEAGUE_KEY, slug);
  emit("pp:league-jump", { leagueSlug: slug });
}
