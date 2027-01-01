// ESPN Public Soccer API client — sessionStorage cache (5-min TTL), defensive parsing.
const BASE = "https://site.api.espn.com";
export const CACHE_TTL_MS = 300000;

export const LEAGUES = [
  { slug: "eng.1", name: "Premier League", short: "EPL", accent: "#E5B84B" },
  { slug: "esp.1", name: "La Liga", short: "La Liga", accent: "#C96F4A" },
  { slug: "uefa.champions", name: "UEFA Champions League", short: "UCL", accent: "#7C8DA6" },
  { slug: "ita.1", name: "Serie A", short: "Serie A", accent: "#5FA88A" },
  { slug: "ger.1", name: "Bundesliga", short: "Bundesliga", accent: "#B85450" },
  { slug: "fra.1", name: "Ligue 1", short: "Ligue 1", accent: "#8FA3C7" },
  { slug: "uefa.europa", name: "UEFA Europa League", short: "Europa League", accent: "#D08C4A" },
  { slug: "ksa.1", name: "Saudi Pro League", short: "Saudi Pro League", accent: "#B9973F" },
  { slug: "uefa.nations", name: "UEFA Nations League", short: "Nations League", accent: "#7AA2C4" },
  { slug: "fifa.friendly", name: "International Friendlies", short: "Friendlies", accent: "#9AA26B" },
];
/** All fully-supported leagues (drives sidebar, standings tabs, explorer pills, news). */
export const TOP5_LEAGUES = LEAGUES.slice(0, 8);
export const leagueBySlug = (slug) => LEAGUES.find((l) => l.slug === slug) || { slug, name: slug, short: slug, accent: "#E5B84B" };
const SUPPORTED_LEAGUE_SLUGS = new Set(LEAGUES.map((l) => l.slug));
/** League slug embedded in a soccer API URL, or null when the URL has none. */
function leagueSlugInUrl(url) {
  const m = String(url || "").match(/\/sports\/soccer\/(?:leagues\/)?([^/?#]+)/);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
/**
 * Unsupported-league guard: slugs outside LEAGUES (e.g. removed/retired
 * competitions) return HTTP 400 from ESPN and log a console error, so
 * fetchJson rejects them locally without ever firing a network request.
 * Stale cached entries for such slugs are purged below as well.
 */
function isUnsupportedLeagueUrl(url) {
  const slug = leagueSlugInUrl(url);
  return slug !== null && !SUPPORTED_LEAGUE_SLUGS.has(slug);
}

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
// dates can never collide. Prefix versioned (v3): shipping this fix orphans
// every stale v2 entry (incl. the removed league adapter URLs).
const CACHE_PREFIX = "pp_cache_v4:"; // v4: security pass — orphan pre-sanitization cached payloads
const memoryCache = new Map(); // fast path: 0ms reads, no repeated JSON.parse
const inFlight = new Map(); // URL -> pending Promise (dedupes concurrent identical requests)
const FETCH_TIMEOUT_MS = 10000;
// Bounded caches: strict entry caps with oldest-first eviction so weeks of
// browsing can never grow storage without limit or trip QuotaExceededError.
const MEMORY_CACHE_MAX = 80;
const SESSION_CACHE_MAX = 80;
/** Evict oldest (by stored ts) session entries until at most `limit` remain. */
function pruneSessionCache(limit = SESSION_CACHE_MAX) {
  try {
    const keys = Object.keys(sessionStorage).filter((k) => k.startsWith(CACHE_PREFIX));
    if (keys.length <= limit) return;
    const stamped = keys.map((k) => {
      let ts = 0;
      try { ts = JSON.parse(sessionStorage.getItem(k))?.ts || 0; } catch { /* unreadable = oldest */ }
      return { k, ts };
    }).sort((a, b) => a.ts - b.ts);
    for (const { k } of stamped.slice(0, keys.length - limit)) {
      try { sessionStorage.removeItem(k); } catch { /* noop */ }
    }
  } catch { /* storage unavailable */ }
}
// Purge pre-fix (v1/v2) entries once — v1 was keyed without the date in some paths.
try { Object.keys(sessionStorage).filter((k) => k.startsWith("pp_cache:") || k.startsWith("pp_cache_v2:") || k.startsWith("pp_cache_v3:")).forEach((k) => sessionStorage.removeItem(k)); } catch { /* noop */ }
// Purge cached entries for leagues no longer in LEAGUES (stale defaults from
// older builds) so they can never be served or re-requested.
try {
  Object.keys(sessionStorage)
    .filter((k) => k.startsWith(CACHE_PREFIX) && isUnsupportedLeagueUrl(k.slice(CACHE_PREFIX.length)))
    .forEach((k) => sessionStorage.removeItem(k));
} catch { /* noop */ }
// Bound leftovers from previous sessions (older builds had no strict cap).
pruneSessionCache(SESSION_CACHE_MAX);
function memoryInsert(url, entry) {
  memoryCache.delete(url); // re-insertion moves the entry to the MRU end (LRU)
  while (memoryCache.size >= MEMORY_CACHE_MAX) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
  memoryCache.set(url, entry);
}
function cacheGet(url) {
  const mem = memoryCache.get(url);
  if (mem) {
    if (Date.now() - mem.ts > CACHE_TTL_MS) memoryCache.delete(url);
    else { memoryCache.delete(url); memoryCache.set(url, mem); return mem.data; }
  }
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + url);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
      memoryInsert(url, parsed); // warm the fast path for next reads
      return parsed.data;
    }
  } catch { /* storage unavailable */ }
  return null;
}
function cacheSet(url, data) {
  const entry = { ts: Date.now(), data };
  memoryInsert(url, entry);
  try {
    const key = CACHE_PREFIX + url;
    const payload = JSON.stringify(entry);
    try {
      sessionStorage.setItem(key, payload);
    } catch {
      // Quota: drop the oldest entries, then retry once. If it still fails
      // (private mode), the in-memory cache above keeps serving this session.
      pruneSessionCache(Math.max(0, SESSION_CACHE_MAX - 20));
      sessionStorage.setItem(key, payload);
    }
    if (Object.keys(sessionStorage).filter((k) => k.startsWith(CACHE_PREFIX)).length > SESSION_CACHE_MAX) {
      pruneSessionCache(SESSION_CACHE_MAX);
    }
  } catch { /* quota / private mode */ }
  swrSet(url, data); // persistent layer: instant first paint on the next visit
}

// ---------- Persistent SWR cache (localStorage, bounded 80 entries / 24h) ----------
// Layered under the 5-min session cache above: a fresh session/memory hit
// (<5 min) returns with no network at all; otherwise a stale SWR entry (up to
// 24h old) is returned IMMEDIATELY and a single deduplicated background
// revalidation refreshes it, invoking any registered onUpdate callback only
// when the payload actually changed. Every write is capped (LRU by last
// access) with QuotaExceededError oldest-half eviction + one retry.
export const SWR_CACHE_PREFIX = "np_swr_v1:";
export const SWR_MAX_STALE_MS = 24 * 60 * 60 * 1000;
const SWR_CACHE_MAX = 80;
const swrInFlight = new Map(); // url -> background revalidation Promise (deduped)
const swrCallbacks = new Map(); // url -> Set<{ cb, staleJson }>
const swrIndex = new Map(); // url -> last-access ts (LRU); avoids re-parsing payloads to prune
let swrIndexReady = false;

function swrStorageKeys() {
  try { return Object.keys(localStorage).filter((k) => k.startsWith(SWR_CACHE_PREFIX)); } catch { return []; }
}
function parseSwrEntry(raw) {
  try {
    const p = raw ? JSON.parse(raw) : null;
    return p && typeof p === "object" && "data" in p ? p : null;
  } catch { return null; }
}
function swrRemove(url) {
  swrIndex.delete(url);
  try { localStorage.removeItem(SWR_CACHE_PREFIX + url); } catch { /* noop */ }
}
function initSwrIndex() {
  if (swrIndexReady) return;
  swrIndexReady = true;
  try {
    for (const key of swrStorageKeys()) {
      const url = key.slice(SWR_CACHE_PREFIX.length);
      const entry = parseSwrEntry(localStorage.getItem(key));
      if (!entry) { swrIndex.set(url, 0); continue; } // unreadable = oldest, pruned first
      swrIndex.set(url, entry.at || entry.ts || 0);
    }
  } catch { /* storage unavailable */ }
}
/** Drop expired/unsupported entries, then evict LRU-oldest until at most `limit` remain. */
function pruneSwrCache(limit = SWR_CACHE_MAX) {
  try {
    initSwrIndex();
    const now = Date.now();
    for (const [url, at] of [...swrIndex]) {
      if (isUnsupportedLeagueUrl(url)) { swrRemove(url); continue; }
      if (!at || now - at > SWR_MAX_STALE_MS) {
        // `at` is last-access; fall back to the stored ts before expiring.
        let ts = at;
        try { ts = parseSwrEntry(localStorage.getItem(SWR_CACHE_PREFIX + url))?.ts || 0; } catch { /* noop */ }
        if (!ts || now - ts > SWR_MAX_STALE_MS) swrRemove(url);
        else swrIndex.set(url, ts);
      }
    }
    if (swrIndex.size <= limit) return;
    const oldestFirst = [...swrIndex.entries()].sort((a, b) => a[1] - b[1]);
    for (const [url] of oldestFirst.slice(0, swrIndex.size - limit)) swrRemove(url);
  } catch { /* storage unavailable */ }
}
function evictOldestSwrHalf() {
  try {
    initSwrIndex();
    const oldestFirst = [...swrIndex.entries()].sort((a, b) => a[1] - b[1]);
    for (const [url] of oldestFirst.slice(0, Math.max(1, Math.floor(oldestFirst.length / 2)))) swrRemove(url);
  } catch { /* noop */ }
}
function swrGet(url) {
  try {
    initSwrIndex();
    const raw = localStorage.getItem(SWR_CACHE_PREFIX + url);
    if (!raw) return null;
    const entry = parseSwrEntry(raw);
    if (!entry || isUnsupportedLeagueUrl(url) || Date.now() - (entry.ts || 0) > SWR_MAX_STALE_MS) {
      swrRemove(url);
      return null;
    }
    const now = Date.now();
    swrIndex.set(url, now); // LRU touch (persisted opportunistically, throttled)
    if (!entry.at || now - entry.at > 60000) {
      try { localStorage.setItem(SWR_CACHE_PREFIX + url, JSON.stringify({ ts: entry.ts, at: now, data: entry.data })); } catch { /* noop */ }
    }
    return entry;
  } catch { return null; }
}
function swrSet(url, data) {
  try {
    initSwrIndex();
    const now = Date.now();
    const key = SWR_CACHE_PREFIX + url;
    const payload = JSON.stringify({ ts: now, at: now, data });
    pruneSwrCache(SWR_CACHE_MAX);
    try {
      localStorage.setItem(key, payload);
    } catch {
      // QuotaExceededError: evict the oldest half, then retry exactly once.
      evictOldestSwrHalf();
      try { localStorage.setItem(key, payload); } catch { return; }
    }
    swrIndex.set(url, now);
    pruneSwrCache(SWR_CACHE_MAX);
  } catch { /* quota / private mode — memory + session caches still serve */ }
}
// Bound leftovers from previous sessions and purge anything expired/unsupported.
pruneSwrCache(SWR_CACHE_MAX);

function fetchNetwork(url, { signal, background = false } = {}) {
  if (!background) setApiStatus("loading");
  const controller = signal ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
  return (async () => {
    try {
      const res = await fetch(url, { headers: { Accept: "application/json" }, signal: signal || controller.signal });
      if (!res.ok) throw new Error(`ESPN ${res.status} for ${url}`);
      const data = await res.json();
      cacheSet(url, data);
      setApiStatus("ok");
      return data;
    } catch (err) {
      if (!background) setApiStatus("error");
      if (err?.name === "AbortError") throw new Error(`ESPN timeout after ${FETCH_TIMEOUT_MS / 1000}s: ${url}`);
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();
}

/**
 * Single deduplicated background revalidation for a stale SWR entry. On
 * success the fresh payload is already cached; registered onUpdate callbacks
 * fire only when the payload actually changed vs. the stale snapshot.
 */
function startSwrRevalidation(url, staleData) {
  if (swrInFlight.has(url)) return swrInFlight.get(url);
  let staleJson = null;
  try { staleJson = JSON.stringify(staleData); } catch { /* unserializable: never notify */ }
  const promise = (async () => {
    try {
      const fresh = await fetchNetwork(url, { background: true });
      const callbacks = [...(swrCallbacks.get(url) || [])];
      swrCallbacks.delete(url);
      let freshJson = null;
      try { freshJson = JSON.stringify(fresh); } catch { /* noop */ }
      if (staleJson !== null && freshJson !== null && freshJson !== staleJson) {
        for (const { cb } of callbacks) { try { cb(fresh); } catch { /* noop */ } }
      }
      return fresh;
    } catch {
      swrCallbacks.delete(url); // keep serving the stale entry; next call retries
      return null;
    } finally {
      if (swrInFlight.get(url) === promise) swrInFlight.delete(url);
    }
  })();
  swrInFlight.set(url, promise);
  return promise;
}

/**
 * fetchJson(url, { bypassCache, signal, onUpdate })
 * - Fresh (<5 min) memory/session hit: returned directly, no network.
 * - Else a persistent SWR entry (<=24h) is returned immediately for instant
 *   first paint while one deduplicated background revalidation runs; the
 *   optional onUpdate(freshData) fires only if that payload changed.
 * - Else: network via the deduped in-flight map (existing behavior).
 * bypassCache always goes to the network and refreshes every cache layer.
 */
export async function fetchJson(url, { bypassCache = false, signal, onUpdate } = {}) {
  if (isUnsupportedLeagueUrl(url)) throw new Error(`Unsupported league slug in URL: ${url}`);
  if (!bypassCache) {
    const hit = cacheGet(url);
    if (hit) return hit;
    const stale = swrGet(url);
    if (stale) {
      if (typeof onUpdate === "function") {
        if (!swrCallbacks.has(url)) swrCallbacks.set(url, new Set());
        swrCallbacks.get(url).add({ cb: onUpdate });
      }
      startSwrRevalidation(url, stale.data);
      return stale.data;
    }
    const pending = inFlight.get(url);
    if (pending) return pending; // join the identical in-flight request
  }
  const promise = fetchNetwork(url, { signal });
  if (!bypassCache) {
    inFlight.set(url, promise);
    const cleanup = () => { if (inFlight.get(url) === promise) inFlight.delete(url); };
    promise.then(cleanup, cleanup);
  }
  return promise;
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
function dateLocale() {
  try { return localStorage.getItem("pp_lang") === "ar" ? "ar-EG-u-nu-latn" : undefined; } catch { return undefined; }
}
export function formatLocalTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(dateLocale() ? [dateLocale()] : [], { hour: "numeric", minute: "2-digit", hour12: true });
}
export function formatDateLabel(yyyymmdd) {
  const d = parseYYYYMMDD(yyyymmdd);
  return d ? new Intl.DateTimeFormat(dateLocale(), { weekday: "short", month: "short", day: "numeric" }).format(d) : "—";
}
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
/** Shared alias used across all views/components (single implementation). */
export const esc = escapeHtml;

/**
 * Allow ONLY absolute https:// URLs (no credentials). Blocks javascript:,
 * data:text/html, http:, protocol-relative and malformed values — returns
 * "" so callers can omit the href/src entirely. Use for every external
 * link href and remote image src, together with escapeHtml at insertion.
 */
export function safeHttpsUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return "";
    return u.href;
  } catch {
    return "";
  }
}

export function isSupportedLeagueSlug(slug) {
  return SUPPORTED_LEAGUE_SLUGS.has(String(slug || ""));
}

/** Route/API identifiers (event/team/player ids) are alphanumeric only. */
export function isSafeId(value) {
  return /^[A-Za-z0-9]+$/.test(String(value || ""));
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
    logo: safeHttpsUrl(t.logo || t.logos?.find((l) => l.rel?.includes("dark"))?.href || t.logos?.[0]?.href || (t.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${encodeURIComponent(t.id)}.png` : "")),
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
        logo: safeHttpsUrl(t.logos?.find((l) => l.rel?.includes("dark"))?.href || t.logos?.[0]?.href || t.logo || ""),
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

export async function getTeamSchedule(leagueSlug, teamId, bypassCacheOrOpts = {}) {
  const json = await fetchJson(`${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/teams/${teamId}/schedule`, toOpts(bypassCacheOrOpts));
  return normalizeEvents(json, leagueSlug).sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO));
}

// ---------- Standings (NOTE: /apis/v2/, not /apis/site/v2/) ----------
function toOpts(arg) {
  if (typeof arg === "boolean") return { bypassCache: arg };
  return arg && typeof arg === "object" ? arg : {};
}
function sanitizeColor(c) {
  const s = String(c || "").replace(/^#+/, "#");
  return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : null;
}
/**
 * getStandings(league, season?, bypassCacheOrOpts?)
 * season = YYYY (e.g. 2025) or null/undefined for the current season.
 */
export async function getStandings(leagueSlug, season = null, bypassCacheOrOpts = {}) {
  const url = `${BASE}/apis/v2/sports/soccer/${leagueSlug}/standings${season ? `?season=${season}` : ""}`;
  const json = await fetchJson(url, toOpts(bypassCacheOrOpts));
  const seasonOptions = [...new Map((json?.seasons || []).map((s) => [s.year, { year: s.year, label: s.displayName || String(s.year) }])).values()]
    .filter((s) => s.year);
  const groups = (json?.children || []).map((child, gi) => ({
    name: child?.name || "",
    entries: (child?.standings?.entries || []).map((e, i) => {
      const sm = {};
      for (const st of e?.stats || []) if (st?.name) sm[st.name] = statNum(st);
      const t = e?.team || {};
      return {
        rank: sm.rank ?? i + 1,
        team: {
          id: String(t.id || ""),
          name: t.displayName || t.name || t.location || "Unknown",
          shortName: t.shortDisplayName || t.name || "",
          abbr: t.abbreviation || "",
          logo: safeHttpsUrl(t.logos?.find((l) => l.rel?.includes("dark"))?.href || t.logos?.[0]?.href || (t.id ? `https://a.espncdn.com/i/teamlogos/soccer/500-dark/${encodeURIComponent(t.id)}.png` : "")),
        },
        stats: {
          P: sm.gamesPlayed ?? null, W: sm.wins ?? null, D: sm.ties ?? null, L: sm.losses ?? null,
          GF: sm.pointsFor ?? null, GA: sm.pointsAgainst ?? null, GD: sm.pointDifferential ?? null, Pts: sm.points ?? null,
        },
        note: e?.note ? { description: e.note.description || "", color: sanitizeColor(e.note.color) } : null,
        groupIndex: gi,
      };
    }),
  })).filter((g) => g.entries.length);
  return {
    leagueSlug,
    seasonYear: json?.season?.year ?? season ?? null,
    seasonDisplay: json?.season?.displayName || "",
    seasonOptions,
    groups,
  };
}

/**
 * ESPN soccer headshot URL for an athlete (raw roster/summary athlete or a
 * normalized player). Prefers an explicit headshot field; otherwise builds
 * the CDN URL from the athlete id. Many players (especially youth/reserve)
 * have no CDN photo — callers must layer this over an initials fallback and
 * remove the <img> on error.
 */
export function getPlayerHeadshotUrl(athlete) {
  const hs = athlete?.headshot;
  if (typeof hs === "string" && hs) return safeHttpsUrl(hs);
  if (hs?.href) return safeHttpsUrl(hs.href);
  if (athlete?.id) return safeHttpsUrl(`https://a.espncdn.com/i/headshots/soccer/players/full/${encodeURIComponent(athlete.id)}.png`);
  return "";
}

// ---------- Current head coach via Wikidata (ESPN coach lists are stale) ----------
const COACH_CACHE_KEY = "pp_club_coaches_v1";
const COACH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const COACH_CACHE_MAX = 200;
function pruneCoachCache(cache) {
  const now = Date.now();
  const keys = Object.keys(cache);
  for (const k of keys) if (!cache[k] || now - (cache[k].ts || 0) > COACH_CACHE_TTL_MS) delete cache[k];
  const live = Object.keys(cache);
  if (live.length <= COACH_CACHE_MAX) return;
  live.sort((a, b) => (cache[a]?.ts || 0) - (cache[b]?.ts || 0)); // oldest first
  for (const k of live.slice(0, live.length - COACH_CACHE_MAX)) delete cache[k];
}
const WD_HEADERS = { "Api-User-Agent": "NinetyPlus/1.0 (head coach lookup; contact: dev@example.com)" };
async function wdFetchJson(params) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: "json", origin: "*", ...params })}`;
    const res = await fetch(url, { headers: WD_HEADERS, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function loadCoachCache() {
  try {
    const raw = localStorage.getItem(COACH_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") return {};
    pruneCoachCache(parsed);
    return parsed;
  } catch { return {}; }
}
function saveCoachCache(cache) {
  pruneCoachCache(cache);
  try {
    localStorage.setItem(COACH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Quota: drop the oldest half and retry once; never break the caller.
    try {
      const keys = Object.keys(cache).sort((a, b) => (cache[a]?.ts || 0) - (cache[b]?.ts || 0));
      for (const k of keys.slice(0, Math.floor(keys.length / 2))) delete cache[k];
      localStorage.setItem(COACH_CACHE_KEY, JSON.stringify(cache));
    } catch { /* quota/unavailable */ }
  }
}
/**
 * Current head coach for a club from Wikidata property P286 (head coach):
 * preferred rank wins, else the entry with no end-time (P582) qualifier.
 * Cached in localStorage for 7 days (including definitive negatives).
 * Returns { id, name, nationality, photo } or null.
 */
export async function getCurrentCoach(clubName) {
  const name = String(clubName || "").trim();
  if (!name) return null;
  const cacheKey = name.toLowerCase();
  const cache = loadCoachCache();
  const hit = cache[cacheKey];
  if (hit && typeof hit.ts === "number" && Date.now() - hit.ts < COACH_CACHE_TTL_MS) return hit.coach || null;

  const finish = (coach, definitive) => {
    if (definitive) { cache[cacheKey] = { coach, ts: Date.now() }; saveCoachCache(cache); }
    return coach;
  };
  const search = await wdFetchJson({ action: "wbsearchentities", search: name, language: "en", type: "item" });
  const candidates = (search?.search || []).slice(0, 3).map((s) => s.id).filter(Boolean);
  if (!candidates.length) return finish(null, true);
  const batch = await wdFetchJson({ action: "wbgetentities", ids: candidates.join("|"), props: "claims", languages: "en" });
  if (!batch?.entities) return finish(null, false);
  let clubEntity = null;
  for (const id of candidates) {
    const ent = batch.entities[id];
    if (ent?.claims?.P286?.length) { clubEntity = ent; break; }
  }
  if (!clubEntity) return finish(null, true);
  const statements = clubEntity.claims.P286;
  const pick = statements.find((v) => v.rank === "preferred")
    || statements.find((v) => !v.qualifiers?.P582)
    || statements.at(-1);
  const coachId = pick?.mainsnak?.datavalue?.value?.id;
  if (!coachId) return finish(null, true);
  const coachEnt = (await wdFetchJson({ action: "wbgetentities", ids: coachId, props: "claims|labels", languages: "en" }))?.entities?.[coachId];
  if (!coachEnt) return finish(null, false);
  const label = coachEnt.labels?.en?.value || "";
  if (!label) return finish(null, true);
  const photoFile = coachEnt.claims?.P18?.[0]?.mainsnak?.datavalue?.value || "";
  const citId = coachEnt.claims?.P27?.[0]?.mainsnak?.datavalue?.value?.id || "";
  let nationality = "";
  if (citId) {
    const citEnt = (await wdFetchJson({ action: "wbgetentities", ids: citId, props: "labels", languages: "en" }))?.entities?.[citId];
    nationality = citEnt?.labels?.en?.value || "";
  }
  return finish({
    id: coachId,
    name: label,
    nationality,
    photo: photoFile ? safeHttpsUrl(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(photoFile)}?width=400`) : "",
  }, true);
}

/** Rich roster for Club Hub: team, coach (when published), full squad. */
export async function getTeamRoster(leagueSlug, teamId, bypassCacheOrOpts = {}) {
  const url = `${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/teams/${teamId}/roster`;
  const json = await fetchJson(url, toOpts(bypassCacheOrOpts));
  const flat = [];
  const push = (a) => {
    const stats = {};
    const splits = a?.statistics?.splits;
    for (const split of Array.isArray(splits) ? splits : splits ? [splits] : []) {
      for (const cat of split?.categories || []) {
        for (const s of cat?.stats || []) {
          if (s?.name) stats[s.name] = { value: statNum(s), display: s.displayValue ?? "", label: s.displayName || s.name };
        }
      }
    }
    flat.push({
      id: String(a?.id || ""),
      name: a?.displayName || a?.fullName || `${a?.firstName || ""} ${a?.lastName || ""}`.trim(),
      shortName: a?.shortName || "",
      jersey: a?.jersey ?? "",
      position: a?.position?.name || "",
      posAbbr: a?.position?.abbreviation || "",
      height: a?.displayHeight || "",
      weight: a?.displayWeight || "",
      age: statNum({ value: a?.age }) ?? null,
      dob: a?.dateOfBirth || "",
      nationality: a?.citizenshipCountry?.abbreviation || a?.flag?.alt || "",
      foot: a?.foot || a?.preferredFoot || a?.shoots || "",
      flag: safeHttpsUrl(a?.flag?.href || ""),
      headshot: getPlayerHeadshotUrl(a),
      stats,
      leagueSlug,
      teamId: String(teamId),
    });
  };
  for (const item of json?.athletes || []) {
    if (Array.isArray(item?.items)) item.items.forEach(push);
    else push(item);
  }
  // ESPN's coach array is a stale historical list (verified: ends at long-departed
  // managers with no active/current flag), so the displayed head coach comes from
  // Wikidata P286 via getCurrentCoach instead. No coach card if that lookup fails.
  const team = json?.team ? normTeam({ team: json.team }) : null;
  const coach = await getCurrentCoach(team?.name || json?.team?.displayName || "").catch(() => null);
  return {
    team,
    coach: coach?.name ? coach : null,
    players: flat.filter((p) => p.id && p.name),
  };
}

const KO_ROUND_BY_SLUG = { "round-of-16": "r16", quarterfinals: "qf", semifinals: "sf", final: "final" };
function koScore(comp) {
  const s = comp?.score;
  const v = typeof s === "object" && s !== null ? s.value : s;
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}
function parseKnockoutTies(rawEvents) {
  const ties = { r16: [], qf: [], sf: [], final: [] };
  const byKey = new Map();
  for (const ev of rawEvents || []) {
    const rk = KO_ROUND_BY_SLUG[String(ev?.season?.slug || "")];
    if (!rk) continue;
    const comp = ev?.competitions?.[0];
    const comps = comp?.competitors || [];
    const homeC = comps.find((c) => c.homeAway === "home") || comps[0];
    const awayC = comps.find((c) => c.homeAway === "away") || comps[1];
    if (!homeC?.team || !awayC?.team) continue;
    const st = comp?.status?.type || {};
    const status = st.completed || st.state === "post" ? "finished" : st.state === "in" ? "live" : "upcoming";
    const leg = {
      eventId: String(ev.id || ""),
      dateISO: ev.date || comp?.date || "",
      status,
      home: normTeam(homeC), away: normTeam(awayC),
      homeScore: koScore(homeC), awayScore: koScore(awayC),
      homeShootout: koScore({ score: homeC.shootoutScore }), awayShootout: koScore({ score: awayC.shootoutScore }),
    };
    const key = `${rk}:${[String(homeC.team.id), String(awayC.team.id)].sort().join(":")}`;
    if (!byKey.has(key)) byKey.set(key, { roundKey: rk, legs: [] });
    byKey.get(key).legs.push(leg);
  }
  for (const tie of byKey.values()) {
    tie.legs.sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO));
    const first = tie.legs[0];
    tie.home = first.home; tie.away = first.away;
    const agg = new Map();
    let allFinished = true;
    for (const leg of tie.legs) {
      if (leg.status !== "finished") allFinished = false;
      if (leg.homeScore !== null && leg.awayScore !== null) {
        agg.set(leg.home.id, (agg.get(leg.home.id) || 0) + leg.homeScore);
        agg.set(leg.away.id, (agg.get(leg.away.id) || 0) + leg.awayScore);
      }
    }
    tie.aggregate = agg.size ? { [tie.home.id]: agg.get(tie.home.id) ?? null, [tie.away.id]: agg.get(tie.away.id) ?? null } : null;
    tie.status = tie.legs.some((l) => l.status === "live") ? "live" : allFinished ? "finished" : "upcoming";
    tie.dateISO = tie.legs.at(-1)?.dateISO || "";
    tie.winnerTeam = null;
    if (tie.status === "finished" && tie.aggregate) {
      const hAgg = tie.aggregate[tie.home.id], aAgg = tie.aggregate[tie.away.id];
      if (hAgg !== null && aAgg !== null && hAgg !== aAgg) tie.winnerTeam = hAgg > aAgg ? tie.home : tie.away;
      else {
        const last = tie.legs.at(-1);
        if (last.homeShootout !== null && last.awayShootout !== null && last.homeShootout !== last.awayShootout) {
          tie.winnerTeam = last.homeShootout > last.awayShootout ? last.home : last.away;
        }
      }
    }
    ties[tie.roundKey].push(tie);
  }
  for (const rk of Object.keys(ties)) ties[rk].sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO));
  const finalTie = ties.final[0];
  return { ties, champion: finalTie?.winnerTeam || null, isKnockout: Object.values(ties).some((t) => t.length) };
}
/**
 * Real UCL knockout fixtures for a season (seasonStartYear = e.g. 2025 for 2025-26).
 * NOTE: ESPN's range scoreboard (?dates=YYYY0301-YYYY0615&limit=200) returns
 * HTTP 400 on this feed for every span/limit variant (verified), and a 400
 * response also logs a console error in Chrome. So the same Mar 1–Jun 15
 * window is queried as exact single-date scoreboards (Tue/Wed/Sat matchdays),
 * every request through the 5-min URL cache — identical real data, clean console.
 * Returns { ties: {r16,qf,sf,final}, champion, isKnockout } with 2-legged
 * ties combined into aggregates. Empty ties = knockout stage not played yet.
 */
export async function getUclKnockoutFixtures(seasonStartYear, bypassCacheOrOpts = {}) {
  const opts = toOpts(bypassCacheOrOpts);
  const y1 = Number(seasonStartYear) + 1;
  const empty = { ties: { r16: [], qf: [], sf: [], final: [] }, champion: null, isKnockout: false };
  if (!seasonStartYear || Number.isNaN(y1)) return empty;
  const windowStart = `${y1}0301`;
  if (windowStart > toYYYYMMDD()) return { ...empty, source: "pending" }; // knockout window hasn't begun
  const dates = [];
  for (let t = Date.UTC(y1, 2, 1); t <= Date.UTC(y1, 5, 15); t += 86400000) {
    const d = new Date(t);
    if ([2, 3, 6].includes(d.getUTCDay())) dates.push(`${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`);
  }
  const results = await Promise.allSettled(dates.map((d) => fetchJson(`${BASE}/apis/site/v2/sports/soccer/uefa.champions/scoreboard?dates=${d}`, opts)));
  const seen = new Set();
  const scanned = [];
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const ev of r.value?.events || []) {
      if (ev?.id && !seen.has(ev.id)) { seen.add(ev.id); scanned.push(ev); }
    }
  }
  const parsed = parseKnockoutTies(scanned);
  return { ...parsed, source: "scan" };
}

// ---------- Match summary (Match Center) ----------
function statNum(stat) {
  if (!stat) return null;
  const raw = stat.value ?? stat.displayValue;
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(String(raw).replace(/[%+,]/g, ""));
  return Number.isNaN(n) ? null : n;
}
function normStats(teamEntry) {
  const map = {};
  for (const s of teamEntry?.statistics || []) {
    if (s?.name) map[s.name] = { value: statNum(s), display: s.displayValue ?? "" };
  }
  return map;
}
function classifySummaryEvent(e, homeId) {
  const t = String(e?.type?.type || "").toLowerCase();
  const text = `${e?.text || ""} ${e?.shortText || ""}`;
  let kind = null;
  if (t === "substitution") kind = "sub";
  else if ((t.includes("goal") && !/disallow|cancel/.test(t)) || t === "penalty---scored") kind = "goal"; // before red: "scoRED" contains "red"
  else if (t.includes("red")) kind = "red";
  else if (t.includes("yellow")) kind = "yellow";
  else if (t.includes("var")) kind = "var";
  else if (/^\s*VAR\b/.test(text) && t.includes("decision")) kind = "var";
  if (!kind) return null;
  const teamId = String(e?.team?.id || "");
  return {
    id: String(e?.id || ""),
    kind,
    minute: e?.clock?.displayValue || "",
    minuteValue: Number(e?.clock?.value || 0),
    period: e?.period?.number ?? null,
    teamId,
    teamSide: teamId === String(homeId) ? "home" : "away",
    text: e?.text || "",
    shortText: e?.shortText || e?.type?.text || "",
    participants: (e?.participants || []).map((p) => p?.athlete?.displayName).filter(Boolean),
    scoringPlay: !!e?.scoringPlay,
    penalty: t.includes("penalty"),
    ownGoal: /own goal/i.test(text),
    coords: e?.fieldPositionX !== null && e?.fieldPositionX !== undefined && !Number.isNaN(Number(e.fieldPositionX))
      ? { x: Number(e.fieldPositionX), y: Number(e.fieldPositionY ?? 50) }
      : null,
  };
}
function normPlayer(p, starter) {
  const a = p?.athlete || {};
  return {
    id: String(a.id || ""),
    name: a.displayName || a.fullName || `${a.firstName || ""} ${a.lastName || ""}`.trim() || "Unknown",
    shortName: a.shortName || a.displayName || "",
    jersey: p?.jersey ?? "",
    position: p?.position?.name || "",
    posAbbr: p?.position?.abbreviation || "",
    formationPlace: Number(p?.formationPlace || 0),
    starter,
    // ESPN summary rosters carry no captain flag today; capture any plausible
    // source defensively so `(c)` renders cleanly whenever the feed provides it.
    captain: !!(p?.captain || p?.isCaptain || a?.captain || a?.isCaptain || p?.leader),
    subbedIn: !!p?.subbedIn,
    subbedOut: !!p?.subbedOut,
    replacedName: p?.subbedInFor?.athlete?.displayName || p?.subbedInFor?.displayName || "",
    replacementName: p?.subbedOutFor?.athlete?.displayName || p?.subbedOutFor?.displayName || "",
  };
}
function coachNameFromEntry(entry) {
  const pick = (c) => {
    if (!c) return "";
    if (typeof c === "string") return c;
    return c.displayName || c.name || c.athlete?.displayName || c.athlete?.name || "";
  };
  return pick(entry?.coach) || pick((entry?.coaches || [])[0]) || "";
}
function normSideLineup(rosterEntry) {
  const players = (rosterEntry?.roster || []).map((p) => normPlayer(p, !!p?.starter));
  return {
    formation: rosterEntry?.formation || "",
    coachName: coachNameFromEntry(rosterEntry),
    starters: players.filter((p) => p.starter),
    bench: players.filter((p) => !p.starter),
  };
}
function roundInfoFrom(comp, json) {
  const candidates = [
    comp?.round?.displayName, comp?.round?.name,
    comp?.stage?.displayName, comp?.stage?.name,
    comp?.notes?.[0]?.headline,
  ];
  for (const c of candidates) {
    const s = String(c || "").trim();
    if (s && /round|matchday|matchweek|group|quarter|semi|final|knockout/i.test(s)) return s;
  }
  // Some feeds label the round only in a note headline/text (e.g. "Round of 16").
  for (const n of comp?.notes || []) {
    const s = String(n?.headline || n?.text || "").trim();
    if (s && /^(round|quarter[-\s]?final|semi[-\s]?final|final\b|group\b|matchday|matchweek)/i.test(s)) return s;
  }
  return "";
}
function normH2HGame(ev) {
  const comps = ev?.competitors || [];
  const home = comps.find((c) => c.homeAway === "home") || comps[0];
  const away = comps.find((c) => c.homeAway === "away") || comps[1];
  if (!home?.team || !away?.team) return null;
  return {
    id: String(ev.id || ""),
    dateISO: ev.date || "",
    statusDetail: ev.statusType?.shortDetail || ev.statusType?.detail || "",
    home: { id: String(home.team.id || ""), name: home.team.displayName || "", shortName: home.team.shortDisplayName || home.team.abbreviation || "", score: home.score ?? "", winner: !!home.winner },
    away: { id: String(away.team.id || ""), name: away.team.displayName || "", shortName: away.team.shortDisplayName || away.team.abbreviation || "", score: away.score ?? "", winner: !!away.winner },
  };
}
/**
 * GET /summary?event={id} via the shared 5-min sessionStorage cache.
 * Every field is optional in ESPN's payload (upcoming games omit rosters,
 * boxscore stats and keyEvents) — normalized output uses nulls/empties and
 * the view renders clean "Not available yet" states. Never mock data.
 */
export async function getMatchSummary(leagueSlug, eventId, opts = {}) {
  const url = `${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/summary?event=${eventId}`;
  const json = await fetchJson(url, opts);
  const comp = json?.header?.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const homeComp = competitors.find((c) => c.homeAway === "home") || competitors[0];
  const awayComp = competitors.find((c) => c.homeAway === "away") || competitors[1];
  const home = normTeam(homeComp);
  const away = normTeam(awayComp);
  const st = comp.status?.type || {};
  const status = st.completed || st.state === "post" ? "finished" : st.state === "in" ? "live" : "upcoming";
  const league = leagueBySlug(leagueSlug);

  const boxTeams = json?.boxscore?.teams || [];
  const homeStatsEntry = boxTeams.find((t) => String(t.team?.id) === String(home.id)) || boxTeams[0];
  const awayStatsEntry = boxTeams.find((t) => String(t.team?.id) === String(away.id)) || boxTeams[1];

  const rosterByTeam = (teamId) => (json?.rosters || []).find((r) => String(r.team?.id) === String(teamId));
  const homeLineup = normSideLineup(rosterByTeam(home.id));
  const awayLineup = normSideLineup(rosterByTeam(away.id));

  const events = (json?.keyEvents || [])
    .map((e) => classifySummaryEvent(e, home.id))
    .filter(Boolean)
    .sort((a, b) => a.minuteValue - b.minuteValue);

  const officialsRaw = comp.officials || json?.gameInfo?.officials || [];
  const officials = (Array.isArray(officialsRaw) ? officialsRaw : []).map((o) =>
    typeof o === "string" ? o : (o?.displayName || o?.name || o?.athlete?.displayName || "")
  ).filter(Boolean);

  const h2hSeries = (json?.seasonseries || []).find((s) => s?.type === "head-to-head") || (json?.seasonseries || [])[0] || null;
  const h2hGames = h2hSeries?.events?.length
    ? h2hSeries.events.map(normH2HGame).filter(Boolean).sort((a, b) => new Date(b.dateISO) - new Date(a.dateISO))
    : (Array.isArray(json?.headToHeadGames) ? json.headToHeadGames.map(normH2HGame).filter(Boolean) : []);
  const h2h = h2hGames.length ? { summary: h2hSeries?.summary || "", seriesScore: h2hSeries?.seriesScore || "", games: h2hGames } : null;

  const form = (json?.lastFiveGames || []).map((g) => ({
    teamId: String(g.team?.id || ""),
    teamName: g.team?.displayName || "",
    results: (g.events || []).slice(0, 5).map((ev) => ({
      result: ev.gameResult || "",
      opponent: ev.opponent?.displayName || "",
      score: ev.score || "",
      atVs: ev.atVs || "",
      dateISO: ev.gameDate || "",
      eventId: String(ev.id || ""),
    })),
  })).filter((f) => f.results.length);

  return {
    leagueSlug,
    leagueName: league.name,
    leagueShort: league.short,
    seasonName: json?.header?.season?.name || comp.groups?.name || "",
    roundInfo: roundInfoFrom(comp, json),
    accent: league.accent,
    eventId: String(eventId),
    dateISO: comp.date || "",
    status,
    statusDetail: st.shortDetail || st.detail || (status === "live" ? "Live" : status === "finished" ? "FT" : "Scheduled"),
    displayClock: comp.status?.displayClock || "",
    period: comp.status?.period ?? null,
    home, away,
    venue: {
      name: comp.venue?.fullName || json?.gameInfo?.venue?.fullName || "",
      city: comp.venue?.address?.city || json?.gameInfo?.venue?.address?.city || "",
      country: comp.venue?.address?.country || json?.gameInfo?.venue?.address?.country || "",
    },
    attendance: json?.gameInfo?.attendance ?? null,
    officials,
    stats: { home: normStats(homeStatsEntry), away: normStats(awayStatsEntry) },
    homeLineup, awayLineup,
    events,
    h2h,
    form,
    shotMapAvailable: comp.shotMapAvailable ?? null,
  };
}

// ---------- League teams & news (Players Explorer / News) ----------
/**
 * getLeagueTeams(league, bypassCache?)
 * ESPN's site /teams endpoint sends NO Access-Control-Allow-Origin header
 * (verified in-browser), so it cannot be fetched from the browser. The same
 * live team list is read from ESPN's core teams refs (CORS-open, cached per
 * URL), with the standings-derived index as fallback. Team shape matches
 * getLeagueClubIndex: { id, name, shortName, abbr, logo, leagueSlug, leagueName }.
 */
export async function getLeagueTeams(leagueSlug, bypassCacheOrOpts = {}) {
  const opts = toOpts(bypassCacheOrOpts);
  const league = leagueBySlug(leagueSlug);
  try {
    const listUrl = `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${leagueSlug}/teams?limit=40`;
    const list = await fetchJson(listUrl, opts);
    const refs = (list?.items || []).map((i) => String(i?.$ref || "").replace(/^http:/, "https:")).filter(Boolean);
    if (!refs.length) throw new Error("empty teams list");
    const results = await Promise.allSettled(refs.map((ref) => fetchJson(ref, opts)));
    const teams = results.filter((r) => r.status === "fulfilled").map((r) => {
      const t = r.value || {};
      return {
        id: String(t.id || ""),
        name: t.displayName || t.name || t.location || "Unknown",
        shortName: t.shortDisplayName || t.name || "",
        abbr: t.abbreviation || "",
        logo: safeHttpsUrl(t.logos?.find((l) => l.rel?.includes("dark"))?.href || t.logos?.[0]?.href || (t.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${encodeURIComponent(t.id)}.png` : "")),
        leagueSlug,
        leagueName: league.name,
      };
    }).filter((t) => t.id && t.name !== "Unknown");
    if (teams.length) return teams;
    throw new Error("no teams parsed");
  } catch {
    return getLeagueClubIndex(leagueSlug, opts);
  }
}

function normNewsArticle(a, leagueSlug) {
  const league = leagueBySlug(leagueSlug);
  return {
    id: String(a?.id || a?.nowId || ""),
    headline: a?.headline || "",
    description: a?.description || "",
    published: a?.published || a?.lastModified || "",
    image: safeHttpsUrl(a?.images?.[0]?.url || ""),
    link: safeHttpsUrl(a?.links?.web?.href || ""),
    leagueSlug,
    leagueName: league.name,
    leagueShort: league.short,
    accent: league.accent,
  };
}
function normNewsList(json, leagueSlug) {
  return (json?.articles || []).map((a) => normNewsArticle(a, leagueSlug))
    .filter((a) => a.headline)
    .sort((x, y) => new Date(y.published) - new Date(x.published));
}

/** Daily ESPN news for a league, newest first. */
export async function getLeagueNews(leagueSlug, bypassCacheOrOpts = {}) {
  const url = `${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/news`;
  const json = await fetchJson(url, toOpts(bypassCacheOrOpts));
  return normNewsList(json, leagueSlug);
}

const CLUB_NAME_GENERIC_TOKENS = new Set(["fc", "cf", "sc", "afc", "ac", "as", "ss", "club", "de", "la", "united", "city", "town"]);
function clubNeedles(clubName) {
  const names = (Array.isArray(clubName) ? clubName : [clubName]).filter(Boolean);
  const full = new Set();
  const tokens = new Set();
  for (const n of names) {
    const norm = String(n).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
    if (norm) full.add(norm);
    for (const tok of norm.split(" ")) {
      if (tok.length >= 4 && !CLUB_NAME_GENERIC_TOKENS.has(tok)) tokens.add(tok);
    }
  }
  return { full: [...full], tokens: [...tokens] };
}
function articleMentionsClub(article, needles) {
  if (!needles.full.length && !needles.tokens.length) return false;
  const hay = `${article.headline || ""} ${article.description || ""}`.toLowerCase();
  return needles.full.some((n) => hay.includes(n)) || needles.tokens.some((tok) => hay.includes(tok));
}

/**
 * Club-specific news for a team (newest first), via the league news feed
 * filtered by `?team={teamId}` (5-min URL cache). ESPN sometimes returns the
 * unfiltered league feed (or nothing) for that parameter, so results are
 * then filtered client-side by club name/short name; if the team-filtered
 * response mentions the club in NO article it is trusted as already
 * team-filtered (headlines may name players only). Falls back to filtering
 * the plain league feed when the team query is empty or fails.
 * clubName: string or string[] (display name + short name).
 */
export async function getTeamNews(leagueSlug, teamId, clubName, bypassCacheOrOpts = {}) {
  const opts = toOpts(bypassCacheOrOpts);
  const needles = clubNeedles(clubName);
  let teamArticles = null;
  if (teamId) {
    try {
      const url = `${BASE}/apis/site/v2/sports/soccer/${leagueSlug}/news?team=${encodeURIComponent(teamId)}`;
      const json = await fetchJson(url, opts);
      teamArticles = normNewsList(json, leagueSlug);
    } catch { teamArticles = null; }
  }
  if (teamArticles?.length) {
    const mentioning = teamArticles.filter((a) => articleMentionsClub(a, needles));
    // Some (but not all) mention the club => unfiltered feed: keep matches.
    // None mention it => feed was already team-filtered: trust it as-is.
    return mentioning.length ? mentioning : teamArticles;
  }
  // Empty/failed team query: filter the plain league feed by club name.
  try {
    const leagueArticles = await getLeagueNews(leagueSlug, opts);
    return leagueArticles.filter((a) => articleMentionsClub(a, needles));
  } catch {
    return [];
  }
}

/**
 * Next upcoming matches for a team: schedule first, topped up by scanning
 * exact-date scoreboards over the next `days` days (each cached 5-min).
 */
export async function getNextTeamMatches(leagueSlug, teamId, { days = 21, limit = 5, bypassCache = false } = {}) {
  const schedule = await getTeamSchedule(leagueSlug, teamId, { bypassCache }).catch(() => []);
  const upcoming = schedule.filter((m) => m.status === "upcoming");
  if (upcoming.length >= limit) return upcoming.slice(0, limit);
  const seen = new Set(schedule.map((m) => m.key));
  const found = [...upcoming];
  const dateList = Array.from({ length: days }, (_, i) => toYYYYMMDD(addDays(new Date(), i)));
  const scanned = await Promise.allSettled(dateList.map((d) => getExactScoreboard(leagueSlug, d, { bypassCache })));
  for (const r of scanned) {
    if (r.status !== "fulfilled") continue;
    for (const m of r.value.matches) {
      if (m.status !== "upcoming" || seen.has(m.key)) continue;
      if (String(m.home.id) !== String(teamId) && String(m.away.id) !== String(teamId)) continue;
      seen.add(m.key);
      found.push(m);
    }
  }
  return found.sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO)).slice(0, limit);
}

/**
 * Rosters already in the session cache — and, after a reload, in the
 * persistent SWR cache — let Omnibox search visited squads with zero network.
 */
export function getCachedRosterPlayers() {
  const out = [];
  const seenUrls = new Set();
  const sources = [];
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(CACHE_PREFIX) && key.includes("/roster")) {
        sources.push({ url: key.slice(CACHE_PREFIX.length), read: () => JSON.parse(sessionStorage.getItem(key))?.data });
      }
    }
  } catch { /* storage unavailable */ }
  try {
    for (const key of swrStorageKeys()) {
      const url = key.slice(SWR_CACHE_PREFIX.length);
      if (!url.includes("/roster")) continue;
      sources.push({
        url,
        read: () => {
          const entry = parseSwrEntry(localStorage.getItem(key));
          return entry && Date.now() - (entry.ts || 0) <= SWR_MAX_STALE_MS ? entry.data : null;
        },
      });
    }
  } catch { /* storage unavailable */ }
  for (const { url, read } of sources) {
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    try {
      const m = url.match(/sports\/soccer\/([^/]+)\/teams\/([^/]+)\/roster/);
      if (!m) continue;
      let data = null;
      try { data = read(); } catch { continue; }
      const players = [];
      const push = (a) => {
        if (a?.id && (a.displayName || a.fullName)) players.push({
          id: String(a.id),
          name: a.displayName || a.fullName,
          position: a.position?.abbreviation || a.position?.name || "",
          jersey: a.jersey ?? "",
        });
      };
      for (const item of data?.athletes || []) {
        if (Array.isArray(item?.items)) item.items.forEach(push);
        else push(item);
      }
      if (players.length) out.push({ leagueSlug: m[1], teamId: m[2], teamName: data?.team?.displayName || "", players });
    } catch { /* unreadable entry */ }
  }
  return out;
}

// ---------- League leaders + player career stats (Web/Core APIs) ----------
const WEB_BASE = "https://site.web.api.espn.com";
const CORE_BASE = "https://sports.core.api.espn.com";
function flattenStatsCategories(categories) {
  const out = {};
  for (const cat of categories || []) for (const s of cat?.stats || []) if (s?.name) out[s.name] = statNum(s);
  return out;
}
function normCoreTeam(t, leagueSlug) {
  const league = leagueBySlug(leagueSlug);
  return {
    id: String(t?.id || ""),
    name: t?.displayName || t?.name || t?.location || "Unknown",
    shortName: t?.shortDisplayName || t?.name || "",
    abbr: t?.abbreviation || "",
    logo: safeHttpsUrl(t?.logos?.find((l) => l.rel?.includes("dark"))?.href || t?.logos?.[0]?.href || (t?.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${encodeURIComponent(t.id)}.png` : "")),
    leagueSlug,
    leagueName: league.name,
  };
}
function normCoreAthlete(a, leagueSlug) {
  return {
    id: String(a?.id || ""),
    name: a?.displayName || a?.fullName || "",
    shortName: a?.shortName || a?.shortDisplayName || a?.displayName || "",
    jersey: a?.jersey ?? "",
    leagueSlug,
  };
}
const parseMatchesPlayed = (displayValue) => {
  const m = String(displayValue || "").match(/Matches:\s*(\d+)/i);
  return m ? Number(m[1]) : null;
};
const LEADERS_TIMEOUT_MS = 8000;
const LEADERS_PER_BOARD = 10;
/**
 * League leaders for a season (types/1 = regular season) from the Core API
 * (sports.core.api.espn.com — browser-CORS-open, verified in a real browser;
 * site.api.espn.com sends no usable CORS headers for this data).
 * Returns { seasonYear, scorers, assists, discipline } — top 10 each.
 * Approach (must finish in <2s on a healthy network, never hang):
 *  1. ONE leaders request capped at limit=10 per category.
 *  2. Collect every unique athlete/team $ref across the three boards and
 *     resolve them in a SINGLE parallel Promise.all (each via fetchJson's
 *     5-min memory+sessionStorage cache), then build rows synchronously.
 *  3. Red cards for the Discipline board are matched by athlete id from the
 *     redCards category IN THE SAME payload — no per-player statistics
 *     waterfall.
 * An overall timeout rejects so callers can render an error/retry state
 * instead of spinning skeletons forever.
 */
export async function getLeagueLeaders(leagueSlug, seasonYear, bypassCacheOrOpts = {}) {
  const opts = toOpts(bypassCacheOrOpts);
  const year = Number(seasonYear) || null;
  if (!year) return { seasonYear: null, scorers: [], assists: [], discipline: [] };
  const work = (async () => {
    const json = await fetchJson(`${CORE_BASE}/v2/sports/soccer/leagues/${leagueSlug}/seasons/${year}/types/1/leaders?limit=${LEADERS_PER_BOARD}`, opts);
    const cats = {};
    for (const c of json?.categories || []) cats[c.name] = c.leaders || [];
    const goalList = (cats.goalsLeaders || cats.goals || []).slice(0, LEADERS_PER_BOARD);
    const assistList = (cats.assistsLeaders || cats.assists || []).slice(0, LEADERS_PER_BOARD);
    const yellowList = (cats.yellowCards || []).slice(0, LEADERS_PER_BOARD);

    const refId = (ref, kind) => {
      const m = String(ref || "").match(new RegExp(`/${kind}/(\\d+)`));
      return m ? m[1] : "";
    };
    const normRef = (ref) => String(ref || "").replace(/^http:/, "https:");

    // Red cards by athlete id, from the same payload (no extra requests).
    const redByAthlete = new Map();
    for (const e of cats.redCards || []) {
      const id = refId(e?.athlete?.$ref, "athletes");
      if (id) redByAthlete.set(id, statNum({ value: e?.value }));
    }

    // Single parallel batch: every unique athlete/team ref for all boards.
    const refUrls = new Set();
    for (const e of [...goalList, ...assistList, ...yellowList]) {
      if (e?.athlete?.$ref) refUrls.add(normRef(e.athlete.$ref));
      if (e?.team?.$ref) refUrls.add(normRef(e.team.$ref));
    }
    const refResults = new Map();
    const resolved = await Promise.all([...refUrls].map(async (url) => {
      const data = await fetchJson(url, opts).catch(() => null);
      return [url, data];
    }));
    for (const [url, data] of resolved) refResults.set(url, data);

    const buildBoard = (list) => list.map((entry, i) => {
      const athId = refId(entry?.athlete?.$ref, "athletes");
      const teamId = refId(entry?.team?.$ref, "teams");
      const ath = refResults.get(normRef(entry?.athlete?.$ref)) || null;
      const team = refResults.get(normRef(entry?.team?.$ref)) || null;
      const player = ath
        ? normCoreAthlete(ath, leagueSlug)
        : { id: athId, name: athId ? `Player ${athId}` : "Unknown", shortName: "", jersey: "", leagueSlug };
      if (!player.id) player.id = athId;
      const teamNorm = team
        ? normCoreTeam(team, leagueSlug)
        : { id: teamId, name: "", shortName: "", abbr: "", logo: safeHttpsUrl(teamId ? `https://a.espncdn.com/i/teamlogos/soccer/500/${encodeURIComponent(teamId)}.png` : ""), leagueSlug, leagueName: leagueBySlug(leagueSlug).name };
      return {
        rank: i + 1,
        player,
        team: teamNorm,
        matches: parseMatchesPlayed(entry?.displayValue),
        value: statNum({ value: entry?.value }),
      };
    });
    const scorers = buildBoard(goalList);
    const assists = buildBoard(assistList);
    const discipline = buildBoard(yellowList).map((row) => ({
      ...row,
      yellow: row.value,
      red: redByAthlete.get(row.player.id) ?? null,
    }));
    return { seasonYear: year, scorers, assists, discipline };
  })();
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`League leaders timeout after ${LEADERS_TIMEOUT_MS / 1000}s`)), LEADERS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Web overview: per-split stat lines (season × team × competition) aligned to names[]. */
export async function getPlayerOverview(leagueSlug, athleteId, bypassCacheOrOpts = {}) {
  const json = await fetchJson(`${WEB_BASE}/apis/common/v3/sports/soccer/${leagueSlug}/athletes/${athleteId}/overview`, toOpts(bypassCacheOrOpts));
  const stats = json?.statistics || {};
  const names = stats.names || [];
  const teamsById = {};
  const leaguesById = {};
  for (const f of stats.filters || []) {
    if (f.name === "team") for (const o of f.options || []) teamsById[String(o.value)] = o.displayValue || "";
    if (f.name === "league") for (const o of f.options || []) leaguesById[String(o.value)] = o.displayValue || o.shortDisplayValue || "";
  }
  // Team-filter menus also carry league id -> display mappings.
  for (const f of stats.filters || []) {
    for (const o of f.options || []) for (const lo of o.menu?.league?.options || []) leaguesById[String(lo.value)] = lo.displayValue || lo.shortDisplayValue || "";
  }
  const splits = (stats.splits || []).map((s) => {
    const map = {};
    (s.stats || []).forEach((v, i) => { if (names[i]) map[names[i]] = statNum({ value: v }); });
    return { displayName: s.displayName || "", teamId: String(s.teamId || ""), teamSlug: s.teamSlug || "", leagueSlug: s.leagueSlug || "", leagueId: String(s.leagueId || ""), stats: map };
  });
  return { names, splits, teamsById, leaguesById };
}

/**
 * Core per-season athlete statistics (types/1) flattened to a stat map.
 * Verified payload shape (Haaland eng.1 2026; Rashford eng.1 2024 — the
 * transferred player): statistics/0 returns a single Total split object
 * { id:0, name:"Total", type:"total", categories:[...] } aggregating all teams
 * in that league-season. If an array of splits is ever returned: a lone
 * "total" split wins (sub-splits then add nothing and would double-count);
 * with no total split the disjoint per-team sub-splits are summed key-wise
 * (null-aware: present values sum, all-null stays null); with several totals
 * the one carrying the most minutes is the most complete and is used alone.
 */
export async function getPlayerSeasonStats(leagueSlug, athleteId, seasonYear, bypassCacheOrOpts = {}) {
  const year = Number(seasonYear);
  if (!year) return {};
  const json = await fetchJson(`${CORE_BASE}/v2/sports/soccer/leagues/${leagueSlug}/seasons/${year}/types/1/athletes/${athleteId}/statistics/0`, toOpts(bypassCacheOrOpts));
  const splits = json?.splits;
  const list = Array.isArray(splits) ? splits : splits ? [splits] : [];
  if (!list.length) return {};
  const isTotalSplit = (sp) => ["total"].includes(String(sp?.type || "").toLowerCase()) || String(sp?.name || "").toLowerCase() === "total";
  const totals = list.filter(isTotalSplit);
  if (totals.length === 1) return flattenStatsCategories(totals[0]?.categories);
  if (totals.length > 1) {
    const minutesOf = (sp) => {
      const flat = flattenStatsCategories(sp?.categories);
      return flat.minutes ?? flat.minutesPlayed ?? flat.appearances ?? 0;
    };
    return flattenStatsCategories(totals.reduce((best, sp) => (minutesOf(sp) > minutesOf(best) ? sp : best), totals[0])?.categories);
  }
  const out = {};
  for (const sp of list) {
    for (const [key, value] of Object.entries(flattenStatsCategories(sp?.categories))) {
      if (value === null || value === undefined) { if (!(key in out)) out[key] = null; continue; }
      out[key] = (out[key] ?? 0) + value;
    }
  }
  return out;
}

/** Web gamelog: latest season's matches with per-game stats, newest first. */
export async function getPlayerGameLog(leagueSlug, athleteId, bypassCacheOrOpts = {}) {
  const json = await fetchJson(`${WEB_BASE}/apis/common/v3/sports/soccer/${leagueSlug}/athletes/${athleteId}/gamelog`, toOpts(bypassCacheOrOpts));
  const names = json?.names || [];
  const eventsById = json?.events || {};
  const latest = (json?.seasonTypes || [])[0];
  const seen = new Set();
  const rows = [];
  for (const cat of latest?.categories || []) {
    for (const e of cat?.events || []) {
      const ev = eventsById[e.eventId];
      if (!ev || seen.has(e.eventId)) continue;
      seen.add(e.eventId);
      const stats = {};
      (e.stats || []).forEach((v, i) => { if (names[i]) stats[names[i]] = statNum({ value: v }); });
      rows.push({
        eventId: String(e.eventId),
        dateISO: ev.gameDate || "",
        opponent: { id: String(ev.opponent?.id || ""), name: ev.opponent?.displayName || "", abbr: ev.opponent?.abbreviation || "" },
        atVs: ev.atVs || "",
        score: ev.score || "",
        leagueName: ev.leagueName || ev.leagueShortName || "",
        stats,
      });
    }
  }
  return rows.sort((a, b) => new Date(b.dateISO) - new Date(a.dateISO));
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
