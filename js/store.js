// localStorage persistence: favorite club, starred matches, UI state.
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
export function getFavoriteClub() { return read(FAV_KEY, null); }
export function setFavoriteClub(club) {
  if (club) write(FAV_KEY, club); else { try { localStorage.removeItem(FAV_KEY); } catch { /* noop */ } }
  emit("pp:favorite-changed", { club });
}

// Starred matches: array of "leagueSlug:eventId" keys
export function getStarred() { const v = read(STAR_KEY, []); return Array.isArray(v) ? v : []; }
export function isStarred(key) { return getStarred().includes(key); }
export function toggleStar(key) {
  const list = getStarred();
  const next = list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
  write(STAR_KEY, next);
  emit("pp:starred-changed", { key, starred: next.includes(key), starredList: next });
  return next.includes(key);
}

export function getSidebarCollapsed() { return read(COLLAPSED_KEY, false) === true; }
export function setSidebarCollapsed(v) { write(COLLAPSED_KEY, !!v); }

export function getActiveFilter() { return read(FILTER_KEY, "All"); }
export function setActiveFilter(v) { write(FILTER_KEY, v); }
export function getSelectedDate() { return read(DATE_KEY, null); }
export function setSelectedDate(v) { write(DATE_KEY, v); }
const PLAYERS_KEY = "pitchpulse:playersSelection";
export function getPlayersSelection() { return read(PLAYERS_KEY, null); }
export function setPlayersSelection(leagueSlug, teamId) { write(PLAYERS_KEY, { leagueSlug, teamId }); }

export function getSelectedLeague() { return read(LEAGUE_KEY, null); }
export function setSelectedLeague(slug) {
  if (slug) write(LEAGUE_KEY, slug);
  emit("pp:league-jump", { leagueSlug: slug });
}
