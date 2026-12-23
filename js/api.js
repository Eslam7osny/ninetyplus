// ESPN Public Soccer API client — sessionStorage cache (5-min TTL), defensive parsing.
const BASE = "https://site.api.espn.com";
export const CACHE_TTL_MS = 300000;

export const LEAGUES = [
  { slug: "eng.1", name: "Premier League", short: "EPL", accent: "#00F0FF" },
  { slug: "esp.1", name: "La Liga", short: "La Liga", accent: "#EC4899" },
  { slug: "uefa.champions", name: "UEFA Champions League", short: "UCL", accent: "#8B5CF6" },
  { slug: "ita.1", name: "Serie A", short: "Serie A", accent: "#10B981" },
  { slug: "ger.1", name: "Bundesliga", short: "Bundesliga", accent: "#FF2E63" },
  { slug: "uefa.nations", name: "UEFA Nations League", short: "Nations League", accent: "#38BDF8" },
  { slug: "fifa.friendly", name: "International Friendlies", short: "Friendlies", accent: "#F59E0B" },
];
export const TOP5_LEAGUES = LEAGUES.slice(0, 5);
export const leagueBySlug = (slug) => LEAGUES.find((l) => l.slug === slug) || { slug, name: slug, short: slug, accent: "#00F0FF" };

// ---------- API status (sidebar indicator) ----------
const statusListeners = new Set();
let apiStatus = { state: "idle", updatedAt: null };
export function getApiStatus() { return apiStatus; }
export function onApiStatus(fn) { statusListeners.add(fn); fn(apiStatus); return () => statusListeners.delete(fn); }
function setApiStatus(state) {
  apiStatus = { state, updatedAt: state === "ok" ? new Date().toISOString() : apiStatus.updatedAt };
  statusListeners.forEach((fn) => { try { fn(apiStatus); } catch { /* noop */ } });
}

// ---------- Cache ----------
// Key is the EXACT full request URL (including ?dates=YYYYMMDD) so different
// dates can never collide. Prefix versioned (v2): shipping this fix orphans
// every stale v1 entry, which is how stale caches are cleared on fix.
const CACHE_PREFIX = "pp_cache_v2:";
const memoryCache = new Map();
// Purge pre-fix (v1) entries once — they were keyed without the date in some paths.
try { Object.keys(sessionStorage).filter((k) => k.startsWith("pp_cache:")).forEach((k) => sessionStorage.removeItem(k)); } catch { /* noop */ }
function cacheGet(url) {
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + url);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
      return parsed.data;
    }
  } catch { /* fall through to memory cache */ }
  const mem = memoryCache.get(url);
  if (!mem) return null;
  if (Date.now() - mem.ts > CACHE_TTL_MS) { memoryCache.delete(url); return null; }
  return mem.data;
}
function cacheSet(url, data) {
  memoryCache.set(url, { ts: Date.now(), data });
  try { sessionStorage.setItem(CACHE_PREFIX + url, JSON.stringify({ ts: Date.now(), data })); } catch { /* quota / private mode */ }
}
export function clearApiCache() {
  memoryCache.clear();
  try {
    Object.keys(sessionStorage).filter((k) => k.startsWith("pp_cache")).forEach((k) => sessionStorage.removeItem(k));
  } catch { /* noop */ }
}

export async function fetchJson(url, { bypassCache = false } = {}) {
  if (!bypassCache) {
    const hit = cacheGet(url);
    if (hit) return hit;
  }
  setApiStatus("loading");
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`ESPN ${res.status} for ${url}`);
    const data = await res.json();
    cacheSet(url, data);
    setApiStatus("ok");
    return data;
  } catch (err) {
    setApiStatus("error");
    throw err;
  }
}

// ---------- Date / time helpers (local timezone, 12-hour AM/PM) ----------
const pad = (n) => String(n).padStart(2, "0");
export function toYYYYMMDD(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}
export function parseYYYYMMDD(s) {
  if (!/^\d{8}$/.test(s || "")) return null;
  return new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
}
export function addDays(d, n) { const c = new Date(d); c.setDate(c.getDate() + n); return c; }
export function localYYYYMMDDOfISO(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : toYYYYMMDD(d);
}
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const dateLongFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export function formatLocalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
}
export function formatDayLabel(yyyymmdd) {
  const d = parseYYYYMMDD(yyyymmdd);
  return d ? dayFmt.format(d) : "—";
}
export function formatDateLabel(yyyymmdd) {
  const d = parseYYYYMMDD(yyyymmdd);
  return d ? dateFmt.format(d) : "—";
}
export function formatLongDate(yyyymmdd) {
  const d = parseYYYYMMDD(yyyymmdd);
  return d ? dateLongFmt.format(d) : "—";
}
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- Normalization (defensive optional chaining everywhere) ----------
function normTeam(comp) {
  const t = comp?.team || {};
  const scoreRaw = comp?.score;
  const scoreNum = typeof scoreRaw === "object" ? scoreRaw?.value : scoreRaw;
  const score = scoreNum === null || scoreNum === undefined || scoreNum === "" ? null : Number(scoreNum);
  return {
    id: String(t.id || comp?.id || ""),
    name: t.displayName || t.name || t.location || "TBD",
    shortName: t.shortDisplayName || t.name || t.abbreviation || "TBD",
    abbr: t.abbreviation || "",
    logo: t.logo || t.logos?.find((l) => l.rel?.includes("dark"))?.href || t.logos?.[0]?.href || "",
    score: Number.isNaN(score) && score !== null ? null : score,
    record: comp?.records?.find((r) => r.type === "total")?.summary || comp?.records?.[0]?.summary || "",
  };
}
export function normalizeEvent(event, leagueSlug) {
  const comp = event?.competitions?.[0];
  if (!comp) return null;
  const competitors = comp.competitors || [];
  const home = competitors.find((c) => c.homeAway === "home") || competitors[0];
  const away = competitors.find((c) => c.homeAway === "away") || competitors[1];
  const st = comp.status?.type || event?.status?.type || {};
  const state = st.state || "";
  const status = st.completed || state === "post" ? "finished" : state === "in" ? "live" : "upcoming";
  const league = leagueBySlug(leagueSlug);
  return {
    key: `${leagueSlug}:${event.id}`,
    id: String(event.id || comp.id || ""),
    leagueSlug,
    leagueName: league.name,
    leagueShort: league.short,
    accent: league.accent,
    dateISO: event.date || comp.date || comp.startDate || "",
    name: event.name || event.shortName || "",
    venue: comp.venue?.fullName || "",
    status,
    statusDetail: st.shortDetail || st.detail || (status === "live" ? "Live" : status === "finished" ? "Full Time" : "Scheduled"),
    displayClock: comp.status?.displayClock || "",
    period: comp.status?.period ?? null,
    home: normTeam(home),
    away: normTeam(away),
  };
}
const normalizeEvents = (json, leagueSlug) =>
  (Array.isArray(json?.events) ? json.events : []).map((e) => normalizeEvent(e, leagueSlug)).filter(Boolean);

// ---------- Scoreboard: exact date by default, nearest ONLY on explicit opt-in ----------
export async function getScoreboard(leagueSlug, yyyymmdd, opts = {}) {
  const url = `${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/scoreboard${yyyymmdd ? `?dates=${yyyymmdd}` : ""}`;
  const json = await fetchJson(url, opts);
  return normalizeEvents(json, leagueSlug);
}

/** Exact selected date only. Empty array means the league truly has no matches that day. */
export async function getExactScoreboard(leagueSlug, yyyymmdd, opts = {}) {
  const matches = await getScoreboard(leagueSlug, yyyymmdd, opts);
  return { matches, requestedDate: yyyymmdd, effectiveDate: yyyymmdd, isFallback: false };
}

/**
 * Explicit "Show Nearest Matchday" opt-in only — never automatic.
 * ESPN rejects date ranges, so the nearest real matchday comes from the
 * default scoreboard; callers MUST badge the returned effectiveDate.
 */
export async function getNearestScoreboard(leagueSlug, yyyymmdd, opts = {}) {
  const exact = await getScoreboard(leagueSlug, yyyymmdd, opts);
  if (exact.length) return { matches: exact, requestedDate: yyyymmdd, effectiveDate: yyyymmdd, isFallback: false };
  const nearest = await getScoreboard(leagueSlug, null, opts);
  if (!nearest.length) return { matches: [], requestedDate: yyyymmdd, effectiveDate: yyyymmdd, isFallback: true };
  const effectiveDate = localYYYYMMDDOfISO(nearest[0].dateISO) || yyyymmdd;
  return { matches: nearest, requestedDate: yyyymmdd, effectiveDate, isFallback: effectiveDate !== yyyymmdd };
}

// ---------- Teams / rosters / schedule ----------
// NOTE: the /teams endpoint sends no CORS headers (verified in-browser), so the
// club index is built from standings (/apis/v2/…/standings), which does send
// Access-Control-Allow-Origin: * and lists every club in the league.
export async function getLeagueClubIndex(leagueSlug, opts = {}) {
  const json = await fetchJson(`${BASE}/apis/v2/sports/soccer/${leagueSlug}/standings`, opts);
  const teams = [];
  const walk = (node) => {
    for (const e of node?.standings?.entries || []) {
      const t = e?.team;
      if (t?.id) teams.push({
        id: String(t.id),
        name: t.displayName || t.name || t.location || "Unknown",
        shortName: t.shortDisplayName || t.name || "",
        abbr: t.abbreviation || "",
        logo: t.logos?.find((l) => l.rel?.includes("dark"))?.href || t.logos?.[0]?.href || t.logo || "",
        leagueSlug,
        leagueName: leagueBySlug(leagueSlug).name,
      });
    }
    for (const c of node?.children || []) walk(c);
  };
  walk(json);
  const seen = new Set();
  return teams.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}

export async function getRoster(leagueSlug, teamId, opts = {}) {
  const json = await fetchJson(`${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/teams/${teamId}/roster`, opts);
  const flat = [];
  const push = (a) => flat.push({
    id: String(a?.id || ""),
    name: a?.displayName || a?.fullName || `${a?.firstName || ""} ${a?.lastName || ""}`.trim(),
    shortName: a?.shortName || "",
    position: a?.position?.abbreviation || a?.position?.name || "",
    jersey: a?.jersey ?? "",
    leagueSlug,
    teamId: String(teamId),
  });
  for (const item of json?.athletes || []) {
    if (Array.isArray(item?.items)) item.items.forEach(push); // grouped-by-position shape
    else push(item);
  }
  return flat.filter((p) => p.id && p.name);
}

export async function getTeamSchedule(leagueSlug, teamId, opts = {}) {
  const json = await fetchJson(`${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/teams/${teamId}/schedule`, opts);
  return normalizeEvents(json, leagueSlug).sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO));
}

// ---------- Loaded-matches registry (powers Ctrl+K search) ----------
let loadedMatches = [];
export function registerLoadedMatches(matches) {
  const byKey = new Map(loadedMatches.map((m) => [m.key, m]));
  (matches || []).forEach((m) => byKey.set(m.key, m));
  // Replace per-league results so stale dates don't linger in search.
  loadedMatches = [...byKey.values()];
}
export function setLoadedMatchesForLeagues(matches, leagueSlugs) {
  const keep = loadedMatches.filter((m) => !leagueSlugs.includes(m.leagueSlug));
  loadedMatches = [...keep, ...(matches || [])];
}
export function getLoadedMatches() { return [...loadedMatches]; }
