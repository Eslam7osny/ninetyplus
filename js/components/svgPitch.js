import { esc, safeHttpsUrl } from "../api.js";
import { t } from "../i18n.js";
import { getCachedPhotoSync, resolvePlayerPhoto } from "../playerPhotos.js";

// Interactive SVG pitch: Tactical Lineup / Goals & Shot Map.
// Coordinates: event fieldPositionX/Y are 0-100 in the shooting team's
// attacking direction (toward 100). Away events are mirrored (100-x) so both
// teams attack their real goal on one shared pitch.
// v1.5: the misleading derived "Heatmap" tab was removed (ESPN provides no
// player touch coordinates) and the shot map toggle only appears when the
// match actually has coordinate events. On mobile (<768px) the tactical
// lineup renders as a portrait pitch — home GK at top attacking down,
// away GK at bottom attacking up — with larger markers and clean labels.
const PW = 800, PH = 520;
const PX = 36, PY = 30, PWID = PW - PX * 2, PHEI = PH - PY * 2;
const CX = PX + PWID / 2, CY = PY + PHEI / 2;
// Portrait (vertical) pitch geometry for mobile tactical lineups / shot map.
const VW = 420, VH = 760;
const VMX = 24, VMY = 28, VWI = VW - VMX * 2, VHI = VH - VMY * 2;
const VCX = VMX + VWI / 2, VCY = VMY + VHI / 2;

const BASE_MODES = [{ key: "tactical", labelKey: "pitch.tactical" }];

function plotX(x100) { return PX + (x100 / 100) * PWID; }
function plotY(y100) { return PY + (y100 / 100) * PHEI; }
function plotXV(point) { return VMX + (point.y / 100) * VWI; }
function plotYV(point) { return VMY + (point.x / 100) * VHI; }
function mirror(coord, side) { return side === "away" ? { x: 100 - coord.x, y: coord.y } : coord; }

function pitchLines() {
  const boxD = 118, boxW = 268, sixD = 52, sixW = 132;
  return `
  <rect x="${PX}" y="${PY}" width="${PWID}" height="${PHEI}" rx="6" fill="rgba(34,197,94,0.05)" stroke="rgba(255,255,255,0.35)" stroke-width="1.6"/>
  <line x1="${CX}" y1="${PY}" x2="${CX}" y2="${PY + PHEI}" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <circle cx="${CX}" cy="${CY}" r="62" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <circle cx="${CX}" cy="${CY}" r="3" fill="rgba(255,255,255,0.5)"/>
  <rect x="${PX}" y="${CY - boxW / 2}" width="${boxD}" height="${boxW}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <rect x="${PX + PWID - boxD}" y="${CY - boxW / 2}" width="${boxD}" height="${boxW}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <rect x="${PX}" y="${CY - sixW / 2}" width="${sixD}" height="${sixW}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/>
  <rect x="${PX + PWID - sixD}" y="${CY - sixW / 2}" width="${sixD}" height="${sixW}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/>
  <circle cx="${PX + 80}" cy="${CY}" r="2.6" fill="rgba(255,255,255,0.55)"/>
  <circle cx="${PX + PWID - 80}" cy="${CY}" r="2.6" fill="rgba(255,255,255,0.55)"/>
  <circle cx="${PX + 80}" cy="${CY}" r="42" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
  <circle cx="${PX + PWID - 80}" cy="${CY}" r="42" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>`;
}

function pitchLinesVertical() {
  const boxW = 230, boxH = 92, sixW = 120, sixH = 42;
  return `
  <rect x="${VMX}" y="${VMY}" width="${VWI}" height="${VHI}" rx="8" fill="rgba(34,197,94,0.05)" stroke="rgba(255,255,255,0.35)" stroke-width="1.6"/>
  <line x1="${VMX}" y1="${VCY}" x2="${VMX + VWI}" y2="${VCY}" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <circle cx="${VCX}" cy="${VCY}" r="58" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <circle cx="${VCX}" cy="${VCY}" r="3" fill="rgba(255,255,255,0.5)"/>
  <rect x="${VCX - boxW / 2}" y="${VMY}" width="${boxW}" height="${boxH}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <rect x="${VCX - boxW / 2}" y="${VMY + VHI - boxH}" width="${boxW}" height="${boxH}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.4"/>
  <rect x="${VCX - sixW / 2}" y="${VMY}" width="${sixW}" height="${sixH}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/>
  <rect x="${VCX - sixW / 2}" y="${VMY + VHI - sixH}" width="${sixW}" height="${sixH}" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.2"/>
  <circle cx="${VCX}" cy="${VMY + 66}" r="2.6" fill="rgba(255,255,255,0.55)"/>
  <circle cx="${VCX}" cy="${VMY + VHI - 66}" r="2.6" fill="rgba(255,255,255,0.55)"/>
  <path d="M${VCX - 44} ${VMY + boxH} Q${VCX} ${VMY + boxH + 38} ${VCX + 44} ${VMY + boxH}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
  <path d="M${VCX - 44} ${VMY + VHI - boxH} Q${VCX} ${VMY + VHI - boxH - 38} ${VCX + 44} ${VMY + VHI - boxH}" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>`;
}

export function posGroup(p) {
  const ab = (p.posAbbr || "").toUpperCase();
  const nm = (p.position || "").toLowerCase();
  if (ab === "G" || ab === "GK" || nm.includes("goalkeeper")) return 0;
  if (ab === "SUB" || nm === "substitute") return 4;
  if (/^F|ST|CF|LW|RW|FW/.test(ab) || nm.includes("forward") || nm.includes("striker")) return 3;
  if (/B$|LB|CB|RB|LWB|RWB|WB/.test(ab) || nm.includes("defend") || nm.includes("back")) return 1;
  return 2; // midfield + anything else
}

// Group starters into pitch lines by role (roster order is not formation order).
function groupedStarters(starters) {
  const sorted = [...starters].sort((a, b) => (a.formationPlace || 0) - (b.formationPlace || 0));
  const by = (fn) => sorted.filter(fn);
  const dm = by((p) => { const ab = (p.posAbbr || "").toUpperCase(); return posGroup(p) === 2 && (/DM$/.test(ab) || (p.position || "").toLowerCase().includes("defensive midfield")); });
  const am = by((p) => { const ab = (p.posAbbr || "").toUpperCase(); return posGroup(p) === 2 && !dm.includes(p) && (/AM$/.test(ab) || ab === "CAM"); });
  const lines = [
    by((p) => posGroup(p) === 0),
    by((p) => posGroup(p) === 1),
    dm,
    by((p) => posGroup(p) === 2 && !dm.includes(p) && !am.includes(p)),
    am,
    by((p) => posGroup(p) === 3),
  ];
  return lines.filter((g) => g.length);
}

const normName = (s) => String(s || "").trim().toLowerCase();

/** Per-player event badges derived from the match timeline (name-matched). */
function badgesForPlayer(p, events) {
  const names = new Set([normName(p.name), normName(p.shortName)].filter(Boolean));
  const match = (evt, idx) => names.has(normName((evt.participants || [])[idx]));
  const out = { goals: 0, yellow: 0, red: 0, subIn: null, subOut: null };
  for (const e of events || []) {
    if (e.kind === "goal" && match(e, 0)) out.goals += 1;
    else if (e.kind === "yellow" && match(e, 0)) out.yellow += 1;
    else if (e.kind === "red" && match(e, 0)) out.red += 1;
    else if (e.kind === "sub" && match(e, 0)) out.subIn = e.minute || "";
    else if (e.kind === "sub" && match(e, 1)) out.subOut = e.minute || "";
  }
  return out;
}

function badgeClusterSvg(x, y, r, badges, maxX) {
  if (!badges || (!badges.goals && !badges.yellow && !badges.red && !badges.subIn && !badges.subOut)) return "";
  const items = [];
  if (badges.goals) items.push({ w: badges.goals > 1 ? 24 : 17, svg: (bx) => `<rect x="${bx}" y="0" width="${badges.goals > 1 ? 24 : 17}" height="13" rx="6.5" fill="#22C55E" stroke="rgba(255,255,255,0.85)" stroke-width="1"/><text x="${bx + (badges.goals > 1 ? 12 : 8.5)}" y="10" text-anchor="middle" font-size="8.5" font-weight="700" fill="#FFFFFF">⚽${badges.goals > 1 ? badges.goals : ""}</text>` });
  if (badges.yellow) items.push({ w: 11, svg: (bx) => `<rect x="${bx + 1}" y="0" width="10" height="13" rx="2" fill="#FBBF24" stroke="rgba(255,255,255,0.85)" stroke-width="1"/>` });
  if (badges.red) items.push({ w: 11, svg: (bx) => `<rect x="${bx + 1}" y="0" width="10" height="13" rx="2" fill="#EF4444" stroke="rgba(255,255,255,0.85)" stroke-width="1"/>` });
  if (badges.subIn) items.push({ w: 15, svg: (bx) => `<circle cx="${bx + 7.5}" cy="6.5" r="7" fill="#22C55E" stroke="rgba(255,255,255,0.85)" stroke-width="1"/><text x="${bx + 7.5}" y="10.5" text-anchor="middle" font-size="10" font-weight="700" fill="#FFFFFF">↑</text>` });
  if (badges.subOut) items.push({ w: 15, svg: (bx) => `<circle cx="${bx + 7.5}" cy="6.5" r="7" fill="#EF4444" stroke="rgba(255,255,255,0.85)" stroke-width="1"/><text x="${bx + 7.5}" y="10.5" text-anchor="middle" font-size="10" font-weight="700" fill="#FFFFFF">↓</text>` });
  const totalW = items.reduce((s, i) => s + i.w + 3, 0) - 3;
  const startRight = x + r - 4;
  const goLeft = startRight + totalW > maxX;
  const startX = goLeft ? x - r + 4 - totalW : startRight;
  const parts = [];
  const summary = [
    badges.goals ? `${badges.goals} ⚽` : "",
    badges.yellow ? "Yellow card" : "",
    badges.red ? "Red card" : "",
    badges.subIn ? `Sub on ${badges.subIn}` : "",
    badges.subOut ? `Sub off ${badges.subOut}` : "",
  ].filter(Boolean).join(" · ");
  let cx = startX;
  for (const it of items) { parts.push(it.svg(cx)); cx += it.w + 3; }
  return `<g class="pp-player-badges" data-badge-summary="${esc(summary)}"><title>${esc(summary)}</title>${parts.join("")}</g>`;
}

/** Shorten long pitch labels so adjacent names never overlap: prefer the
 *  surname alone, then a clean ellipsis truncation as a last resort. */
function pitchShortName(p) {
  let n = String(p.shortName || p.name || "").trim();
  if (n.length > 16) {
    const surname = n.split(/\s+/).at(-1) || "";
    if (surname.length >= 3 && surname.length < n.length) n = surname;
  }
  if (n.length > 18) n = `${n.slice(0, 17).trim()}…`;
  return n;
}

function playerMarker(x, y, p, side, href, teamName, opts = {}) {
  const grad = side === "home" ? "url(#ppHomeGrad)" : "url(#ppAwayGrad)";
  const r = opts.r || 16;
  const label = opts.label !== undefined ? opts.label : (p.jersey !== "" && p.jersey != null ? String(p.jersey) : (p.posAbbr || "?"));
  const clipId = `ppClip-${esc(opts.variant || "h")}-${side}-${String(p.id || "x").replace(/[^A-Za-z0-9_-]/g, "")}`;
  const cached = getCachedPhotoSync(p);
  // Layer an ESPN CDN headshot immediately (both orientations share this
  // marker): the resolver later upgrades it to a TSDB/Wikipedia photo when
  // the CDN has none. Broken CDN images remove themselves via the global
  // error handler, falling back to the numbered circle.
  const cdnUrl = p.id ? safeHttpsUrl(`https://a.espncdn.com/i/headshots/soccer/players/full/${encodeURIComponent(p.id)}.png`) : "";
  const cachedUrl = cached.state === "hit" ? safeHttpsUrl(cached.url) : cdnUrl;
  const hasJersey = p.jersey !== "" && p.jersey != null;
  const showPill = opts.pill !== false && hasJersey;
  const badgeSvg = opts.badges ? badgeClusterSvg(x, y, r, opts.badges, opts.maxX || PW - 6) : "";
  const badgeGroup = badgeSvg ? `<g transform="translate(0 ${y - r - 6})">${badgeSvg}</g>` : "";
  const captainSuffix = p.captain ? " (c)" : "";
  const nameLabel = `${esc(opts.nameLabel || pitchShortName(p))}${captainSuffix}`;
  const inner = `<g class="pp-pitch-node" data-pitch-player data-player-id="${esc(p.id || "")}" data-player-name="${esc(p.name || "")}" data-team-name="${esc(teamName || "")}" data-px="${x}" data-py="${y}" data-r="${r}" data-clip="${clipId}">
    <title>${esc(p.name)}${p.position ? ` — ${esc(p.position)}` : ""}${hasJersey ? ` · #${esc(p.jersey)}` : ""}${captainSuffix}${opts.badgeSummary ? ` · ${esc(opts.badgeSummary)}` : ""}</title>
    <clipPath id="${clipId}"><circle cx="${x}" cy="${y}" r="${r}"/></clipPath>
    <circle class="pp-node-ring" cx="${x}" cy="${y}" r="${r}" fill="${grad}" stroke="rgba(255,255,255,0.85)" stroke-width="1.4"/>
    <text x="${x}" y="${y + r * 0.28}" text-anchor="middle" font-size="${Math.max(9, r * 0.72)}" font-weight="700" fill="#14161C">${esc(label)}</text>
    ${cachedUrl ? `<image href="${esc(cachedUrl)}" x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" clip-path="url(#${clipId})" preserveAspectRatio="xMidYMid slice" class="pp-pitch-photo" style="opacity:0;transition:opacity .5s" data-fade-in="1"/>` : ""}
    ${showPill ? `<g class="pp-jersey-pill"><rect x="${x + r * 0.38}" y="${y + r * 0.5}" width="16" height="11" rx="4" fill="#16181F" stroke="rgba(255,255,255,0.55)" stroke-width="0.8"/><text x="${x + r * 0.38 + 8}" y="${y + r * 0.5 + 8.5}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#FFFFFF">#${esc(p.jersey)}</text></g>` : ""}
    ${opts.nameLabel !== null ? `<text x="${x}" y="${y + r + (opts.nameDy || 14)}" text-anchor="middle" font-size="${opts.nameFont || 10.5}" font-weight="${opts.nameWeight || 400}" fill="rgba(230,234,242,0.95)">${opts.nameLabelHtml !== undefined ? opts.nameLabelHtml : nameLabel}</text>` : ""}
    ${badgeGroup}
  </g>`;
  return href ? `<a href="${esc(href)}" class="pp-pitch-link">${inner}</a>` : inner;
}

/** Hydrate pitch player photos: resolve (cached/queue-limited) and layer <image> into each node. */
export function initPitchPhotos(container) {
  if (!container) return;
  const SVGNS = "http://www.w3.org/2000/svg";
  container.querySelectorAll("[data-pitch-player]").forEach((g) => {
    if (g.dataset.bound) return;
    g.dataset.bound = "1";
    const who = { id: g.dataset.playerId, name: g.dataset.playerName };
    const cached = getCachedPhotoSync(who);
    if (cached.state === "none") return;
    const insert = (rawUrl, { replace = false } = {}) => {
      const url = safeHttpsUrl(rawUrl);
      if (!url) return;
      const current = g.querySelector("image.pp-pitch-photo");
      if (current) {
        if (!replace || current.getAttribute("href") === url) return;
        current.remove();
      }
      const x = Number(g.dataset.px), y = Number(g.dataset.py);
      const r = Number(g.dataset.r || 16);
      const img = document.createElementNS(SVGNS, "image");
      img.setAttribute("href", url);
      img.setAttribute("x", x - r); img.setAttribute("y", y - r);
      img.setAttribute("width", r * 2); img.setAttribute("height", r * 2);
      img.setAttribute("clip-path", `url(#${g.dataset.clip})`);
      img.setAttribute("preserveAspectRatio", "xMidYMid slice");
      img.setAttribute("class", "pp-pitch-photo");
      img.setAttribute("referrerpolicy", "no-referrer");
      img.style.opacity = "0"; img.style.transition = "opacity .5s";
      img.addEventListener("load", () => requestAnimationFrame(() => { img.style.opacity = "1"; }));
      img.addEventListener("error", () => img.remove());
      const pill = g.querySelector(".pp-jersey-pill");
      if (pill) g.insertBefore(img, pill); else g.appendChild(img);
    };
    if (cached.state === "hit") { insert(cached.url); return; }
    resolvePlayerPhoto(who, g.dataset.teamName || "").then((url) => { if (url && g.isConnected) insert(url, { replace: true }); }).catch(() => {});
  });
}

function tacticalSide(lineup, side, linkFor = null, teamName = "") {
  const starters = lineup?.starters || [];
  if (!starters.length) return "";
  const nonEmpty = groupedStarters(starters);
  const ownGoalX = side === "home" ? PX : PX + PWID;
  const towardCentre = side === "home" ? 1 : -1;
  const spreadStart = 34, spreadSpan = (PWID / 2) - 92;
  let svg = "";
  nonEmpty.forEach((players, li) => {
    const t = nonEmpty.length === 1 ? 0 : li / (nonEmpty.length - 1);
    const x = ownGoalX + towardCentre * (spreadStart + t * spreadSpan);
    players.forEach((p, pi) => {
      const yRange = PHEI - 96;
      const y = PY + 48 + (players.length === 1 ? yRange / 2 : (pi / (players.length - 1)) * yRange);
      svg += playerMarker(x, y, p, side, linkFor ? linkFor(p) : null, teamName, { variant: "h" });
    });
  });
  return svg;
}

function verticalLabelName(p) {
  return pitchShortName(p);
}

function tacticalSideVertical(lineup, side, linkFor = null, teamName = "", events = []) {
  const starters = lineup?.starters || [];
  if (!starters.length) return "";
  const nonEmpty = groupedStarters(starters);
  const isHome = side === "home";
  const goalInset = 46;
  const fromGoalY = isHome ? VMY + goalInset : VMY + VHI - goalInset;
  const nearCentreY = isHome ? VCY - goalInset : VCY + goalInset;
  let svg = "";
  nonEmpty.forEach((players, li) => {
    const t = nonEmpty.length === 1 ? 0 : li / (nonEmpty.length - 1);
    const y = fromGoalY + (nearCentreY - fromGoalY) * t;
    const xPad = 44, xSpan = VWI - xPad * 2;
    players.forEach((p, pi) => {
      const x = players.length === 1 ? VCX : VMX + xPad + (pi / (players.length - 1)) * xSpan;
      const badges = badgesForPlayer(p, events);
      const badgeSummary = [
        badges.goals ? `${badges.goals} goal${badges.goals > 1 ? "s" : ""}` : "",
        badges.yellow ? "Yellow card" : "",
        badges.red ? "Red card" : "",
        badges.subIn ? `On ${badges.subIn}` : "",
        badges.subOut ? `Off ${badges.subOut}` : "",
      ].filter(Boolean).join(" · ");
      const jerseyPrefix = p.jersey !== "" && p.jersey != null ? `#${p.jersey} ` : "";
      const nameFont = players.length >= 5 ? 8.5 : players.length === 4 ? 9.5 : 11;
      svg += playerMarker(x, y, p, side, linkFor ? linkFor(p) : null, teamName, {
        variant: "v", r: 18, pill: false, badges, maxX: VMX + VWI - 4,
        badgeSummary,
        nameLabel: verticalLabelName(p),
        nameLabelHtml: `${esc(jerseyPrefix)}${esc(verticalLabelName(p))}${p.captain ? " (c)" : ""}`,
        nameFont, nameWeight: 600, nameDy: 16,
      });
    });
  });
  return svg;
}

function coordinatedEvents(data) {
  return (data.events || []).filter((e) => e.coords && e.kind === "goal")
    .map((e) => ({ ...e, point: mirror(e.coords, e.teamSide) }));
}

function shotMapSvg(data, vertical = false) {
  const pts = coordinatedEvents(data);
  let svg = vertical ? pitchLinesVertical() : pitchLines();
  const W = vertical ? VW : PW;
  for (const p of pts) {
    const stroke = p.teamSide === "home" ? "#E5B84B" : "#93A5BB";
    const playerName = p.participants?.[0] || p.shortText || "";
    const cx = vertical ? plotXV(p.point) : plotX(p.point.x);
    const cy = vertical ? plotYV(p.point) : plotY(p.point.y);
    const label = `${p.minute || ""} ${playerName}`.trim();
    const anchorStart = cx < W * 0.55;
    const labelX = anchorStart ? cx + 15 : cx - 15;
    const tip = `${p.minute || "—"} · ${playerName}${p.penalty ? " (penalty)" : ""}${p.ownGoal ? " (own goal)" : ""}`;
    svg += `<g class="pp-shot-marker" data-shot-marker data-shot-tip="${esc(tip)}" tabindex="0" role="button" aria-label="${esc(tip)}" style="cursor:pointer">
      <title>${esc(tip)} — ${esc(p.shortText || "")}</title>
      <circle cx="${cx}" cy="${cy}" r="17" fill="transparent" stroke="none" style="pointer-events:all"/>
      <circle cx="${cx}" cy="${cy}" r="12" fill="rgba(7,9,15,0.6)" stroke="${stroke}" stroke-width="2.4"/>
      <circle cx="${cx}" cy="${cy}" r="3.4" fill="${stroke}"/>
      <text x="${labelX}" y="${cy + 4}" text-anchor="${anchorStart ? "start" : "end"}" font-size="11" font-weight="700" fill="${stroke}">${esc(label)}</text>
    </g>`;
  }
  return svg;
}

function pitchSvg(data, mode, vertical = false) {
  const defs = `<defs>
    <linearGradient id="ppHomeGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E5B84B"/><stop offset="1" stop-color="#C9962E"/></linearGradient>
    <linearGradient id="ppAwayGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#93A5BB"/><stop offset="1" stop-color="#7C8DA6"/></linearGradient>
  </defs>`;
  let body = "";
  if (mode === "shots") {
    body = shotMapSvg(data, vertical);
    return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${vertical ? VW : PW} ${vertical ? VH : PH}" role="img" aria-label="Goals and shot map pitch">${defs}${body}</svg>`;
  }
  if (vertical) {
    body = pitchLinesVertical()
      + tacticalSideVertical(data.homeLineup, "home", (p) => (data.leagueSlug && data.homeTeamId ? `#player/${data.leagueSlug}/${data.homeTeamId}/${p.id}` : null), data.homeTeamName || data.homeName || "", data.events)
      + tacticalSideVertical(data.awayLineup, "away", (p) => (data.leagueSlug && data.awayTeamId ? `#player/${data.leagueSlug}/${data.awayTeamId}/${p.id}` : null), data.awayTeamName || data.awayName || "", data.events);
    return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${VW} ${VH}" role="img" aria-label="Vertical tactical lineup pitch">${defs}${body}</svg>`;
  }
  body = pitchLines()
    + tacticalSide(data.homeLineup, "home", (p) => (data.leagueSlug && data.homeTeamId ? `#player/${data.leagueSlug}/${data.homeTeamId}/${p.id}` : null), data.homeTeamName || data.homeName || "")
    + tacticalSide(data.awayLineup, "away", (p) => (data.leagueSlug && data.awayTeamId ? `#player/${data.leagueSlug}/${data.awayTeamId}/${p.id}` : null), data.awayTeamName || data.awayName || "");
  return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${PW} ${PH}" role="img" aria-label="Interactive football pitch, tactical view">${defs}${body}</svg>`;
}

function noticeFor(data, mode) {
  const hasLineups = (data.homeLineup?.starters?.length || 0) > 0 || (data.awayLineup?.starters?.length || 0) > 0;
  const pts = coordinatedEvents(data).length;
  if (mode === "tactical") {
    return hasLineups
      ? null
      : "Lineups not available yet — confirmed starting XIs appear closer to kickoff.";
  }
  return pts
    ? `Plotted from ${pts} goal event(s) with pitch coordinates. Away events are mirrored to their attacking goal.`
    : "Shot coordinates aren't available for this match yet.";
}

/** Compact pitch with the primary natural-position zone highlighted in gold
 *  (GK 0 / DEF 1 / MID 2 / FWD 3); secondary zones render muted slate. */
export function zonePitchSvg(groupKey, secondaryKeys = []) {
  const zones = {
    0: { x: PX, y: CY - 95, w: 118, h: 190, fill: "rgba(229,184,75,0.28)", stroke: "#E5B84B", dx: PX + 52, dy: CY, labelKey: "groups.gk" },
    1: { x: PX, y: PY, w: 185, h: PHEI, fill: "rgba(229,184,75,0.13)", stroke: "#E5B84B", dx: PX + 105, dy: CY, labelKey: "groups.def" },
    2: { x: CX - 118, y: PY, w: 236, h: PHEI, fill: "rgba(124,141,166,0.16)", stroke: "#7C8DA6", dx: CX, dy: CY, labelKey: "groups.mid" },
    3: { x: PX + PWID - 185, y: PY, w: 185, h: PHEI, fill: "rgba(208,140,74,0.16)", stroke: "#D08C4A", dx: PX + PWID - 105, dy: CY, labelKey: "groups.fwd" },
  };
  const z = zones[groupKey] || zones[2];
  const secondary = (secondaryKeys || []).filter((k) => zones[k] && k !== groupKey)
    .map((k) => `<rect x="${zones[k].x}" y="${zones[k].y}" width="${zones[k].w}" height="${zones[k].h}" fill="rgba(148,163,184,0.10)" stroke="#7C8DA6" stroke-width="1.4" stroke-dasharray="5 4" opacity="0.85"/>`)
    .join("");
  return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${PW} ${PH}" role="img" aria-label="${esc(t(z.labelKey))}">
    ${pitchLines()}
    ${secondary}
    <rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" fill="${z.fill}" stroke="${z.stroke}" stroke-width="2" stroke-dasharray="7 5"/>
    <circle cx="${z.dx}" cy="${z.dy}" r="17" fill="${z.stroke}" stroke="rgba(255,255,255,0.9)" stroke-width="1.6"/>
    <circle cx="${z.dx}" cy="${z.dy}" r="42" fill="none" stroke="${z.stroke}" stroke-width="1.4" opacity="0.65"/>
    <text x="${z.dx}" y="${z.dy + 62}" text-anchor="middle" font-size="13" font-weight="700" fill="${z.stroke}" style="font-family:'Chakra Petch',sans-serif">${esc(t(z.labelKey).toUpperCase())}</text>
  </svg>`;
}

export function createPitch(container, data) {
  let mode = "tactical";
  const shotPts = coordinatedEvents(data);
  const modes = [...BASE_MODES, ...(shotPts.length ? [{ key: "shots", labelKey: "pitch.shots" }] : [])];
  const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(max-width: 767px)") : null;
  // Container-aware orientation: an explicit `orientation`/`compact` option
  // (split-pane side preview) forces the portrait pitch at any viewport
  // width; otherwise portrait only below 768px, landscape on wider screens.
  const forcedOrientation = data.orientation === "vertical" || data.compact === true
    ? "vertical"
    : data.orientation === "horizontal" ? "horizontal" : null;
  let isVertical = forcedOrientation ? forcedOrientation === "vertical" : !!(mq && mq.matches);

  function render() {
    if (mode === "shots" && !shotPts.length) mode = "tactical";
    if (!modes.some((m) => m.key === mode)) mode = "tactical";
    const notice = noticeFor(data, mode);
    const shotLegend = mode === "shots" ? `<div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-2 text-[11px] text-slate-400">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:#E5B84B"></span>${esc(data.homeName || "Home")}</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:#93A5BB"></span>${esc(data.awayName || "Away")}</span>
        <span class="text-slate-500">${esc(t("pitch.shotTip"))}</span>
      </div>
      <p data-shot-tip class="mt-2 text-sm text-slate-300 bg-white/[0.04] border border-white/10 rounded-xl px-3.5 py-2.5 min-h-[42px]" aria-live="polite">${esc(t("pitch.shotTip"))}</p>` : "";
    container.innerHTML = `
      <div class="flex flex-wrap gap-2 mb-3" role="tablist" aria-label="Pitch view modes">
        ${modes.map((m) => `<button type="button" role="tab" data-pitch-mode="${m.key}" aria-pressed="${mode === m.key}" class="rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${mode === m.key ? "bg-[#E5B84B] border-[#E5B84B] text-[#14161C] font-semibold" : "border-white/12 text-slate-300 hover:border-white/35 hover:text-white"}">${esc(t(m.labelKey))}</button>`).join("")}
      </div>
      ${pitchSvg(data, mode, isVertical)}
      <div class="flex items-center gap-4 mt-2 text-[11px] text-slate-400">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" style="background:#E5B84B"></span>${esc(data.homeName || "Home")}${data.homeFormation ? ` · ${esc(data.homeFormation)}` : ""}</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" style="background:#93A5BB"></span>${esc(data.awayName || "Away")}${data.awayFormation ? ` · ${esc(data.awayFormation)}` : ""}</span>
      </div>
      ${shotLegend}
      ${notice ? `<p class="mt-3 text-sm text-amber-200/90 bg-amber-300/[0.06] border border-amber-300/25 rounded-xl px-3.5 py-2.5 leading-relaxed">${esc(notice)}</p>` : ""}`;
    if (mode === "tactical") initPitchPhotos(container);
  }

  function showShotTip(el) {
    const tip = el?.dataset?.shotTip;
    if (!tip) return;
    const box = container.querySelector("[data-shot-tip]");
    if (box) box.textContent = tip;
  }
  function onClick(e) {
    const marker = e.target.closest?.("[data-shot-marker]");
    if (marker) { showShotTip(marker); return; }
    const btn = e.target.closest("[data-pitch-mode]");
    if (!btn || btn.dataset.pitchMode === mode) return;
    mode = btn.dataset.pitchMode;
    if (!modes.some((m) => m.key === mode)) return;
    render();
  }
  function onPointerOver(e) {
    const marker = e.target.closest?.("[data-shot-marker]");
    if (marker) showShotTip(marker);
  }
  function onMqChange(e) {
    if (forcedOrientation) return; // container decides, not the viewport
    const next = !!e.matches;
    if (next === isVertical) return;
    isVertical = next;
    render();
  }
  container.addEventListener("click", onClick);
  container.addEventListener("pointerover", onPointerOver);
  if (mq) {
    if (mq.addEventListener) mq.addEventListener("change", onMqChange);
    else if (mq.addListener) mq.addListener(onMqChange);
  }
  render();
  return {
    setMode(m) { if (modes.some((x) => x.key === m)) { mode = m; render(); } },
    getMode: () => mode,
    destroy() {
      container.removeEventListener("click", onClick);
      container.removeEventListener("pointerover", onPointerOver);
      if (mq) {
        if (mq.removeEventListener) mq.removeEventListener("change", onMqChange);
        else if (mq.removeListener) mq.removeListener(onMqChange);
      }
      container.innerHTML = "";
    },
  };
}
