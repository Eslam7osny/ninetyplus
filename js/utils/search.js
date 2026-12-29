// Smart forgiving search — zero-dependency normalizer & matcher shared by the
// Ctrl+K Omnibox (header.js) and the Players Explorer (players.js).
//
// Matching tiers (highest first): exact > prefix > substring > multi-token
// (any order) > alias-expanded > 1-edit fuzzy (tokens >= 4 chars, adjacent
// transposition counts as one edit). Callers should precompute haystacks once
// with prepareSearchText() when rosters/teams load; scoreSearch() on a raw
// string is a convenience fallback that builds the haystack on the fly.

/** Strip diacritics (NFD), unify Arabic letter forms, lowercase, tokenize. */
export function normalizeSearch(value) {
  let s = String(value ?? "");
  // Decompose accented Latin (é -> e + combining acute) then drop the marks:
  // "mbappe" ~ "Mbappé", "modric" ~ "Modrić", "atletico" ~ "Atlético",
  // "gundogan" ~ "Gündoğan", "salah" ~ "Şalah" style inputs all fold together.
  s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Arabic tashkeel / vowel marks and tatweel.
  s = s.replace(/[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed]/g, "");
  // Arabic letter unification: أ/إ/آ/ٱ -> ا, ة -> ه, ى -> ي, ؤ -> و, ئ -> ي.
  s = s.replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

// Compact EN/AR alias map: canonical (normalized) -> aliases. Kept deliberately
// small — major clubs, leagues and star players only.
const ALIAS_MAP = {
  "barcelona": ["barca", "برشلونة", "برسا", "بارسا"],
  "real madrid": ["real", "ريال", "ريال مدريد", "realmadrid", "مدريد"],
  "manchester city": ["man city", "السيتي", "مان سيتي", "manchester city fc", "city"],
  "manchester united": ["man utd", "اليونايتد", "مان يونايتد", "manchester utd", "united"],
  "liverpool": ["ليفربول"],
  "arsenal": ["ارسنال", "آرسنال"],
  "chelsea": ["تشيلسي"],
  "bayern munich": ["bayern", "بايرن", "بايرن ميونخ"],
  "paris saint germain": ["psg", "باريس", "باريس سان جيرمان", "paris sg"],
  "atletico madrid": ["atletico", "اتلتيكو", "أتلتيكو", "اتليتيكو"],
  "al hilal": ["hilal", "الهلال", "هلال"],
  "al nassr": ["nassr", "النصر", "نصر"],
  "borussia dortmund": ["dortmund", "دورتموند"],
  "inter": ["انتر", "إنتر ميلان", "inter milan"],
  "ac milan": ["milan", "ميلان"],
  "juventus": ["يوفي", "يوفنتوس"],
  "napoli": ["نابولي"],
  "tottenham hotspur": ["tottenham", "توتنهام"],
  "newcastle united": ["newcastle", "نيوكاسل"],
  "premier league": ["epl", "البريميرليج", "الدوري الإنجليزي"],
  "la liga": ["laliga", "الدوري الإسباني", "الليجا"],
  "champions league": ["ucl", "دوري الأبطال", "الأبطال"],
  "serie a": ["الدوري الإيطالي"],
  "bundesliga": ["الدوري الألماني", "البوندسليجا"],
  "ligue 1": ["الدوري الفرنسي"],
  "saudi pro league": ["saudi", "الدوري السعودي", "روشن"],
  "mohamed salah": ["salah", "صلاح", "محمد صلاح"],
  "erling haaland": ["haaland", "هالاند"],
  "kylian mbappe": ["mbappe", "مبابي", "كيليان مبابي"],
  "vinicius junior": ["vini", "فينيسيوس", "vinicius", "فيني"],
  "jude bellingham": ["bellingham", "بيلينجهام", "بيلينغهام"],
  "lamine yamal": ["yamal", "يامال", "لامين يامال"],
  "lionel messi": ["messi", "ميسي"],
  "cristiano ronaldo": ["ronaldo", "رونالدو", "كريستيانو"],
  "neymar": ["نيمار"],
  "harry kane": ["kane", "هاري كين", "كين"],
  "ilkay gundogan": ["gundogan", "غوندوغان", "غوندوجان"],
  "kevin de bruyne": ["de bruyne", "دي بروين"],
  "rodri": ["رودري"],
  "bukayo saka": ["saka", "ساكا"],
  "martin odegaard": ["odegaard", "اوديجارد", "أوديغارد"],
  "bruno fernandes": ["bruno", "برونو"],
  "marcus rashford": ["rashford", "راشفورد"],
};

// Generic single-word aliases are too ambiguous (every "Real …" club, "… City",
// "… United") to enrich a haystack on their own; the canonical phrase still
// triggers enrichment (e.g. "Real Madrid" gains ريال, "Manchester City" gains السيتي).
const GENERIC_ALIASES = new Set(["real", "city", "united", "مدريد"]);

const CANONICAL_TO_ALIASES = new Map(); // canonicalNorm -> Set<aliasNorm>
const ALIAS_TO_CANONICALS = new Map(); // aliasNorm -> Set<canonicalNorm>
const ALIAS_PHRASES = []; // [aliasNorm, canonicalNorm] longest-first (query expansion)
for (const [canonicalRaw, aliasesRaw] of Object.entries(ALIAS_MAP)) {
  const canonical = normalizeSearch(canonicalRaw);
  if (!CANONICAL_TO_ALIASES.has(canonical)) CANONICAL_TO_ALIASES.set(canonical, new Set());
  for (const aliasRaw of aliasesRaw) {
    const alias = normalizeSearch(aliasRaw);
    if (!alias || alias === canonical) continue;
    CANONICAL_TO_ALIASES.get(canonical).add(alias);
    if (!ALIAS_TO_CANONICALS.has(alias)) ALIAS_TO_CANONICALS.set(alias, new Set());
    ALIAS_TO_CANONICALS.get(alias).add(canonical);
    ALIAS_PHRASES.push([alias, canonical]);
  }
}
// Longest aliases first so "man city" expands before "city", "real madrid" before "real".
ALIAS_PHRASES.sort((a, b) => b[0].length - a[0].length);

/**
 * Normalized, alias-enriched haystack for one searchable entity. A canonical
 * name present in the text (or a distinctive alias of it, e.g. "Salah" for
 * Mohamed Salah) pulls in every alias, so Arabic queries match English
 * rosters and vice versa: buildSearchText("Mohamed Salah") gains صلاح.
 */
export function buildSearchText(...parts) {
  const norm = parts.map((p) => normalizeSearch(p)).filter(Boolean).join(" ").trim();
  if (!norm) return "";
  const tokens = new Set(norm.split(" "));
  const extras = new Set();
  const addGroup = (canonical) => {
    extras.add(canonical);
    for (const a of CANONICAL_TO_ALIASES.get(canonical) || []) extras.add(a);
  };
  for (const [canonical, aliases] of CANONICAL_TO_ALIASES) {
    if (norm.includes(canonical)) { addGroup(canonical); continue; }
    for (const alias of aliases) {
      if (GENERIC_ALIASES.has(alias)) continue;
      if (norm.includes(alias) || tokens.has(alias)) { addGroup(canonical); break; }
    }
  }
  const extraList = [...extras].filter((e) => !norm.includes(e));
  return extraList.length ? `${norm} ${extraList.join(" ")}` : norm;
}

/** Precompute a haystack once (at roster/team load), reuse per keystroke. */
export function prepareSearchText(...parts) {
  const norm = buildSearchText(...parts);
  return { norm, tokens: norm ? norm.split(" ") : [] };
}

/** Expand alias phrases in an already-normalized query ("man city" -> "manchester city"). */
export function expandAliases(normalizedQuery) {
  let q = ` ${normalizedQuery} `;
  for (const [alias, canonical] of ALIAS_PHRASES) {
    const needle = ` ${alias} `;
    if (q.includes(needle)) q = q.split(needle).join(` ${canonical} `);
  }
  return q.trim().replace(/\s+/g, " ");
}

/** True when a and b differ by at most one edit (insert/delete/substitute/transpose). */
export function withinOneEdit(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb) {
    const diffs = [];
    for (let i = 0; i < la; i++) if (a[i] !== b[i]) diffs.push(i);
    if (diffs.length === 1) return true;
    // Adjacent transposition ("halaand" vs "haaland") counts as a single edit.
    return diffs.length === 2 && diffs[1] === diffs[0] + 1 && a[diffs[0]] === b[diffs[1]] && a[diffs[1]] === b[diffs[0]];
  }
  // Lengths differ by one: walk both allowing a single skipped char in the longer.
  const [short, long] = la < lb ? [a, b] : [b, a];
  let i = 0, j = 0, skipped = false;
  while (i < short.length && j < long.length) {
    if (short[i] === long[j]) { i++; j++; }
    else if (!skipped) { skipped = true; j++; }
    else return false;
  }
  return true;
}

function tokenFuzzyMatches(queryToken, targetToken) {
  if (targetToken === queryToken || targetToken.startsWith(queryToken) || targetToken.includes(queryToken)) return true;
  if (queryToken.length < 4) return false;
  if (withinOneEdit(queryToken, targetToken)) return true;
  // Typo inside a longer target token: compare against its same-length head.
  if (targetToken.length > queryToken.length && withinOneEdit(queryToken, targetToken.slice(0, queryToken.length))) return true;
  return false;
}

/** Score one normalized query variant against a prepared haystack (0 = no match). */
function scoreVariant(q, prepared) {
  if (!q || !prepared?.norm) return 0;
  const target = prepared.norm;
  if (q === target) return 100;
  if (target.startsWith(q)) return 90;
  if (target.includes(q)) return 80;
  const qTokens = q.split(" ");
  const tTokens = prepared.tokens?.length ? prepared.tokens : target.split(" ");
  // Multi-word token matching: every query token matches some target token,
  // in any order ("m salah", "real mad" -> "mad" is a prefix of "madrid").
  if (qTokens.length > 1 && qTokens.every((qt) => tTokens.some((tt) => tt === qt || tt.startsWith(qt) || tt.includes(qt)))) return 65;
  // Typo-tolerant tier: every token matches exactly/prefix, or within one edit.
  if (qTokens.every((qt) => tTokens.some((tt) => tokenFuzzyMatches(qt, tt)))) return 40;
  return 0;
}

/**
 * Score a raw query against a prepared haystack ({norm,tokens} from
 * prepareSearchText) or a raw string. Alias expansion is tried as a variant
 * ranked just below the literal query. 0 means no match.
 */
export function scoreSearch(query, target) {
  const prepared = target && typeof target === "object" && "norm" in target
    ? target
    : prepareSearchText(target);
  const q = normalizeSearch(query);
  if (!q) return 0;
  const direct = scoreVariant(q, prepared);
  const expanded = expandAliases(q);
  if (expanded === q) return direct;
  // Alias-resolved matches rank below exact literal matches but above fuzzy.
  return Math.max(direct, scoreVariant(expanded, prepared) ? 55 : 0);
}

export function matchesSearch(query, target) {
  return scoreSearch(query, target) > 0;
}

/**
 * Rank items by search relevance (stable: ties keep the caller's order).
 * getPrepared(item) returns a prepareSearchText() result or a raw string.
 */
export function filterBySearch(items, query, getPrepared) {
  const q = normalizeSearch(query);
  if (!q) return [...items];
  const expanded = expandAliases(q);
  const hasAliasVariant = expanded !== q;
  const scored = [];
  items.forEach((item, index) => {
    const rawPrepared = getPrepared(item);
    const prepared = rawPrepared && typeof rawPrepared === "object" && "norm" in rawPrepared
      ? rawPrepared
      : prepareSearchText(rawPrepared);
    let score = scoreVariant(q, prepared);
    if (hasAliasVariant && score < 55) {
      const aliasScore = scoreVariant(expanded, prepared);
      if (aliasScore) score = Math.max(score, 55);
    }
    if (score > 0) scored.push({ item, score, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((s) => s.item);
}
