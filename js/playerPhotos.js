import { safeHttpsUrl } from "./api.js";

// Player photo resolver: localStorage cache (30d positive / 7d negative),
// in-flight dedupe, concurrency-limited fallback queue (max 4).
// Order: cache -> ESPN CDN headshot -> TheSportsDB (key 123; the old "3" key
// is permanently disabled per TheSportsDB) -> Wikipedia REST summary -> none.
const CACHE_KEY = "pp_player_photos_v2"; // v2: fresh lookups via TheSportsDB key 123 (v1 negative entries orphaned)
const URL_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4500;
const MAX_CONCURRENT = 4;
const PHOTO_CACHE_MAX = 1000;
/** Drop expired entries, then evict oldest-first until within the strict cap. */
function prunePhotoCache(store) {
  const now = Date.now();
  for (const [k, e] of Object.entries(store)) {
    if (!e || typeof e.ts !== "number" || now - e.ts > (e.v ? URL_TTL_MS : NONE_TTL_MS)) delete store[k];
  }
  const keys = Object.keys(store);
  if (keys.length <= PHOTO_CACHE_MAX) return;
  keys.sort((a, b) => (store[a]?.ts || 0) - (store[b]?.ts || 0));
  for (const k of keys.slice(0, keys.length - PHOTO_CACHE_MAX)) delete store[k];
}

let cache = null; // { [key]: { v: string|null, ts: number } }
function loadCache() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    cache = raw ? JSON.parse(raw) : {};
    if (!cache || typeof cache !== "object") cache = {};
    const before = Object.keys(cache).length;
    prunePhotoCache(cache);
    // Persist the prune immediately so an oversized legacy cache shrinks on
    // first use instead of waiting for the next definitive photo resolution.
    if (Object.keys(cache).length !== before) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* quota/unavailable */ }
    }
  } catch { cache = {}; }
  return cache;
}
function saveCache() {
  prunePhotoCache(cache);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Quota: prune expired, then oldest half, and retry once.
    try {
      const now = Date.now();
      for (const [k, e] of Object.entries(cache)) {
        if (!e || now - e.ts > (e.v ? URL_TTL_MS : NONE_TTL_MS)) delete cache[k];
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch {
      try {
        const keys = Object.keys(cache).sort((a, b) => (cache[a]?.ts || 0) - (cache[b]?.ts || 0));
        keys.slice(0, Math.ceil(keys.length / 2)).forEach((k) => delete cache[k]);
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      } catch { /* storage unavailable */ }
    }
  }
}
const normName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
export function photoCacheKey(player, { isCoach = false } = {}) {
  const base = player?.id ? `id:${player.id}` : `name:${normName(player?.name || "")}`;
  return isCoach ? `coach:${base}` : base;
}
/** Synchronous cache peek: {state:'hit',url} | {state:'none'} | {state:'miss'} */
export function getCachedPhotoSync(player, { isCoach = false } = {}) {
  const entry = loadCache()[photoCacheKey(player, { isCoach })];
  if (!entry || typeof entry.ts !== "number") return { state: "miss" };
  const ttl = entry.v ? URL_TTL_MS : NONE_TTL_MS;
  if (Date.now() - entry.ts > ttl) return { state: "miss" };
  if (!entry.v) return { state: "none" };
  const safeUrl = safeHttpsUrl(entry.v); // never trust a cached URL verbatim
  return safeUrl ? { state: "hit", url: safeUrl } : { state: "miss" };
}
function cacheSet(key, url) {
  loadCache()[key] = { v: url ? safeHttpsUrl(url) : null, ts: Date.now() };
  saveCache();
}

// --- concurrency-limited queue for fallback network fetches ---
let activeFetches = 0;
const jobQueue = [];
function pumpQueue() {
  while (activeFetches < MAX_CONCURRENT && jobQueue.length) {
    const job = jobQueue.shift();
    activeFetches += 1;
    job.fn().then(job.resolve, job.reject).finally(() => {
      activeFetches -= 1;
      pumpQueue();
    });
  }
}
function runLimited(fn) {
  return new Promise((resolve, reject) => {
    jobQueue.push({ fn, resolve, reject });
    pumpQueue();
  });
}

async function fetchJsonResult(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return { json: null, failed: true, status: res.status };
    return { json: await res.json().catch(() => null), failed: false, status: res.status };
  } catch {
    return { json: null, failed: true, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}
async function fetchJsonTimeout(url, headers = {}) {
  return (await fetchJsonResult(url, headers)).json;
}

// --- TheSportsDB circuit breaker ---
// After 2 consecutive network/CORS/429 failures, skip TheSportsDB for
// 5 minutes and go straight to Wikipedia, so a blocked/rate-limited
// TheSportsDB can't flood the console with repeated CORS errors.
const TSDB_FAILURE_THRESHOLD = 2;
const TSDB_COOLDOWN_MS = 5 * 60 * 1000;
let tsdbConsecutiveFailures = 0;
let tsdbSkipUntil = 0;
function tsdbCircuitOpen() { return Date.now() < tsdbSkipUntil; }
function tsdbRecordFailure() {
  tsdbConsecutiveFailures += 1;
  if (tsdbConsecutiveFailures >= TSDB_FAILURE_THRESHOLD) {
    tsdbSkipUntil = Date.now() + TSDB_COOLDOWN_MS;
    tsdbConsecutiveFailures = 0;
  }
}
function tsdbRecordSuccess() { tsdbConsecutiveFailures = 0; }
async function fetchTheSportsDbJson(url) {
  if (tsdbCircuitOpen()) return null;
  let res = await fetchJsonResult(url);
  if (res.json) { tsdbRecordSuccess(); return res.json; }
  if (res.failed) tsdbRecordFailure();
  if (tsdbCircuitOpen()) return null;
  await sleep(350); // transient CORS/429 reads often succeed on retry
  res = await fetchJsonResult(url);
  if (res.json) { tsdbRecordSuccess(); return res.json; }
  if (res.failed) tsdbRecordFailure();
  return null;
}
function imageLoads(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(false);
    const img = new Image();
    const timer = setTimeout(() => { img.onload = img.onerror = null; img.src = ""; resolve(false); }, FETCH_TIMEOUT_MS);
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth > 0); };
    img.onerror = () => { clearTimeout(timer); resolve(false); };
    img.referrerPolicy = "no-referrer";
    img.src = url;
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Returns {url, definitive}: definitive=false means the fetch itself failed
// (network/CORS/429/timeout) — callers must NOT negative-cache that.
async function fromTheSportsDB(fullName, teamName) {
  if (tsdbCircuitOpen()) return { url: null, definitive: false, skipped: true };
  const url = `https://www.thesportsdb.com/api/v1/json/123/searchplayers.php?p=${encodeURIComponent(fullName)}`;
  const json = await fetchTheSportsDbJson(url);
  if (!json) return { url: null, definitive: false };
  const players = (json?.player || []).filter((p) => p?.strSport === "Soccer");
  if (!players.length) return { url: null, definitive: true };
  const wanted = normName(fullName);
  const teamNorm = normName(teamName || "");
  const teamHit = teamNorm && players.find((p) => {
    const t = normName(p.strTeam || "");
    return t && (t.includes(teamNorm) || teamNorm.includes(t));
  });
  const nameHit = players.find((p) => normName(p.strPlayer || "") === wanted);
  const pick = teamHit || nameHit;
  if (!pick) return { url: null, definitive: true };
  const photoUrl = safeHttpsUrl(pick.strCutout || pick.strThumb || "");
  if (!photoUrl) return { url: null, definitive: true };
  return { url: (await imageLoads(photoUrl)) ? photoUrl : null, definitive: true };
}

const FOOTBALL_RE = /(football|soccer|goalkeeper|midfielder|forward|defender)/i; // substring: "footballer" must match
const COACH_RE = /(manager|coach|football|soccer)/i;
async function fromWikipedia(fullName, { isCoach = false } = {}) {
  const title = encodeURIComponent(String(fullName || "").trim().replace(/\s+/g, "_"));
  if (!title) return { url: null, definitive: true };
  const headers = { "Api-User-Agent": "NinetyPlus/1.0 (player photos; contact: dev@example.com)" };
  let json = await fetchJsonTimeout(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, headers);
  if (!json) { await sleep(350); json = await fetchJsonTimeout(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, headers); }
  if (!json) return { url: null, definitive: false };
  const hay = `${json.description || ""} ${String(json.extract || "").slice(0, 600)}`;
  if (!(isCoach ? COACH_RE : FOOTBALL_RE).test(hay)) return { url: null, definitive: true };
  const wanted = normName(fullName);
  const titleNorm = normName(json.title || "");
  const nameOk = titleNorm === wanted || wanted.split(" ").every((tok) => titleNorm.includes(tok));
  if (!nameOk) return { url: null, definitive: true };
  const url = safeHttpsUrl(json.thumbnail?.source || json.originalimage?.source || "");
  if (!url) return { url: null, definitive: true };
  return { url: (await imageLoads(url)) ? url : null, definitive: true };
}

const inFlight = new Map();
/**
 * Resolve a player photo URL (or null). player: {id, name, headshot?}.
 * Uses cache -> ESPN CDN -> TheSportsDB -> Wikipedia -> negative cache.
 */
export function resolvePlayerPhoto(player, teamName = "", { skipCdn = false, isCoach = false } = {}) {
  if (!player?.id && !player?.name) return Promise.resolve(null);
  const key = photoCacheKey(player, { isCoach });
  const cached = getCachedPhotoSync(player, { isCoach });
  if (cached.state === "hit") return Promise.resolve(cached.url);
  if (cached.state === "none") return Promise.resolve(null);
  const existing = inFlight.get(key);
  if (existing) return existing;
  const promise = (async () => {
    try {
      if (!skipCdn && !isCoach) { // coach/manager photos never come from the player CDN
        const espnUrl = safeHttpsUrl(typeof player.headshot === "string" && player.headshot
          ? player.headshot
          : player.id ? `https://a.espncdn.com/i/headshots/soccer/players/full/${encodeURIComponent(player.id)}.png` : "");
        if (espnUrl && (await imageLoads(espnUrl))) {
          cacheSet(key, espnUrl);
          return espnUrl;
        }
      }
      const tsdbRes = await runLimited(() => fromTheSportsDB(player.name, teamName));
      if (tsdbRes?.url) { cacheSet(key, tsdbRes.url); return tsdbRes.url; }
      const wikiRes = await runLimited(() => fromWikipedia(player.name, { isCoach }));
      if (wikiRes?.url) { cacheSet(key, wikiRes.url); return wikiRes.url; }
      // Negative-cache ONLY on definitive answers from both sources — a
      // transient CORS/429 failure must not poison this player for 7 days.
      if (tsdbRes?.definitive && wikiRes?.definitive) cacheSet(key, null);
      return null;
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, promise);
  return promise;
}
