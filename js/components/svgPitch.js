import { esc } from "../api.js";

// Interactive SVG pitch: Tactical Lineup / Heatmap / Shot Map.
// Coordinates: ESPN event fieldPositionX/Y are 0-100 in the shooting team's
// attacking direction (toward 100). Away events are mirrored (100-x) so both
// teams attack their real goal on one shared pitch.
const PW = 800, PH = 520;
const PX = 36, PY = 30, PWID = PW - PX * 2, PHEI = PH - PY * 2;
const CX = PX + PWID / 2, CY = PY + PHEI / 2;

const MODES = [
  { key: "tactical", label: "Tactical Lineup" },
  { key: "heatmap", label: "Heatmap" },
  { key: "shots", label: "Shot Map · xG" },
];

function plotX(x100) { return PX + (x100 / 100) * PWID; }
function plotY(y100) { return PY + (y100 / 100) * PHEI; }
function mirror(coord, side) { return side === "away" ? { x: 100 - coord.x, y: coord.y } : coord; }

function pitchLines() {
  const boxD = 118, boxW = 268, sixD = 52, sixW = 132;
  return `
  <rect x="${PX}" y="${PY}" width="${PWID}" height="${PHEI}" rx="6" fill="rgba(16,185,129,0.05)" stroke="rgba(255,255,255,0.35)" stroke-width="1.6"/>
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

export function posGroup(p) {
  const ab = (p.posAbbr || "").toUpperCase();
  const nm = (p.position || "").toLowerCase();
  if (ab === "G" || ab === "GK" || nm.includes("goalkeeper")) return 0;
  if (ab === "SUB" || nm === "substitute") return 4;
  if (/^F|ST|CF|LW|RW|FW/.test(ab) || nm.includes("forward") || nm.includes("striker")) return 3;
  if (/B$|LB|CB|RB|LWB|RWB|WB/.test(ab) || nm.includes("defend") || nm.includes("back")) return 1;
  return 2; // midfield + anything else
}

// Group starters into pitch lines by role (ESPN roster order is not formation order).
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

function playerMarker(x, y, p, side) {
  const grad = side === "home" ? "url(#ppHomeGrad)" : "url(#ppAwayGrad)";
  const label = p.jersey !== "" && p.jersey != null ? String(p.jersey) : (p.posAbbr || "?");
  return `<g>
    <title>${esc(p.name)}${p.position ? ` — ${esc(p.position)}` : ""}${p.jersey !== "" && p.jersey != null ? ` · #${esc(p.jersey)}` : ""}</title>
    <circle cx="${x}" cy="${y}" r="16" fill="${grad}" stroke="rgba(255,255,255,0.85)" stroke-width="1.4"/>
    <text x="${x}" y="${y + 4.5}" text-anchor="middle" font-size="12" font-weight="700" fill="#04121A">${esc(label)}</text>
    <text x="${x}" y="${y + 30}" text-anchor="middle" font-size="10.5" fill="rgba(230,234,242,0.92)">${esc(p.shortName || p.name)}</text>
  </g>`;
}

function tacticalSide(lineup, side) {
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
      svg += playerMarker(x, y, p, side);
    });
  });
  return svg;
}

function coordinatedEvents(data) {
  return (data.events || []).filter((e) => e.coords && e.kind === "goal")
    .map((e) => ({ ...e, point: mirror(e.coords, e.teamSide) }));
}

function heatmapSvg(data) {
  const pts = coordinatedEvents(data);
  if (!pts.length) return pitchLines();
  const cols = 8, rows = 5, cw = PWID / cols, ch = PHEI / rows;
  const grid = Array.from({ length: cols * rows }, () => 0);
  for (const p of pts) {
    const c = Math.min(cols - 1, Math.max(0, Math.floor((p.point.x / 100) * cols)));
    const r = Math.min(rows - 1, Math.max(0, Math.floor((p.point.y / 100) * rows)));
    grid[r * cols + c] += 1;
  }
  const max = Math.max(...grid, 1);
  let svg = pitchLines();
  grid.forEach((n, i) => {
    if (!n) return;
    const c = i % cols, r = Math.floor(i / cols);
    const t = n / max;
    svg += `<rect x="${PX + c * cw}" y="${PY + r * ch}" width="${cw}" height="${ch}" fill="rgba(255,70,85,${(0.14 + t * 0.4).toFixed(2)})"/>`;
  });
  for (const p of pts) {
    svg += `<circle cx="${plotX(p.point.x)}" cy="${plotY(p.point.y)}" r="40" fill="url(#ppHeatGrad)" opacity="0.75"><title>${esc(p.minute)} ${esc(p.participants?.[0] || "")} — ${esc(p.shortText)}</title></circle>`;
  }
  return svg;
}

function shotMapSvg(data) {
  const pts = coordinatedEvents(data);
  let svg = pitchLines();
  for (const p of pts) {
    const stroke = p.teamSide === "home" ? "#00F0FF" : "#EC4899";
    svg += `<g><title>${esc(p.minute)} ${esc(p.participants?.[0] || "")}${p.penalty ? " (penalty)" : ""}${p.ownGoal ? " (own goal)" : ""} — ${esc(p.shortText)}</title>
      <circle cx="${plotX(p.point.x)}" cy="${plotY(p.point.y)}" r="11" fill="rgba(7,9,15,0.55)" stroke="${stroke}" stroke-width="2.2"/>
      <circle cx="${plotX(p.point.x)}" cy="${plotY(p.point.y)}" r="3.2" fill="${stroke}"/>
      <text x="${plotX(p.point.x)}" y="${plotY(p.point.y) - 16}" text-anchor="middle" font-size="10" font-weight="700" fill="${stroke}">${esc(p.minute)}</text>
    </g>`;
  }
  return svg;
}

function pitchSvg(data, mode) {
  const defs = `<defs>
    <linearGradient id="ppHomeGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00F0FF"/><stop offset="1" stop-color="#0EA5C9"/></linearGradient>
    <linearGradient id="ppAwayGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#EC4899"/><stop offset="1" stop-color="#8B5CF6"/></linearGradient>
    <radialGradient id="ppHeatGrad"><stop offset="0" stop-color="rgba(255,214,64,0.85)"/><stop offset="0.45" stop-color="rgba(255,84,112,0.55)"/><stop offset="1" stop-color="rgba(255,46,99,0)"/></radialGradient>
  </defs>`;
  let body = "";
  if (mode === "heatmap") body = heatmapSvg(data);
  else if (mode === "shots") body = shotMapSvg(data);
  else body = pitchLines() + tacticalSide(data.homeLineup, "home") + tacticalSide(data.awayLineup, "away");
  return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${PW} ${PH}" role="img" aria-label="Interactive football pitch, ${esc(mode)} view">${defs}${body}</svg>`;
}

function noticeFor(data, mode) {
  const hasLineups = (data.homeLineup?.starters?.length || 0) > 0 || (data.awayLineup?.starters?.length || 0) > 0;
  const pts = coordinatedEvents(data).length;
  const shots = data.stats;
  const totalShots = `${shots?.home?.totalShots?.value ?? "–"} – ${shots?.away?.totalShots?.value ?? "–"}`;
  if (mode === "tactical") {
    return hasLineups
      ? null
      : "Lineups not available yet — ESPN publishes formations and starting XIs closer to kickoff.";
  }
  if (mode === "heatmap") {
    return pts
      ? `Derived from ${pts} ESPN events with pitch coordinates (scoring plays). Full player-tracking heatmap data isn't provided in this feed; away events are mirrored to their attacking goal.`
      : "Heatmap data isn't available — ESPN's summary feed doesn't include pitch-coordinate tracking for this match yet.";
  }
  return pts
    ? `Shot map plotted from ${pts} scoring events with coordinates (xG values aren't provided by this feed). Total shots — home: ${totalShots} away. Away events mirrored to their attacking goal.`
    : "Shot coordinates aren't available in this ESPN summary yet — no scoring events with pitch positions have been recorded.";
}

/** Compact pitch with one highlighted natural-position zone (GK 0 / DEF 1 / MID 2 / FWD 3). */
export function zonePitchSvg(groupKey) {
  const zones = {
    0: { x: PX, y: CY - 95, w: 118, h: 190, fill: "rgba(0,240,255,0.28)", stroke: "#00F0FF", dx: PX + 52, dy: CY, label: "GOALKEEPER" },
    1: { x: PX, y: PY, w: 185, h: PHEI, fill: "rgba(0,240,255,0.13)", stroke: "#00F0FF", dx: PX + 105, dy: CY, label: "DEFENCE" },
    2: { x: CX - 118, y: PY, w: 236, h: PHEI, fill: "rgba(139,92,246,0.16)", stroke: "#8B5CF6", dx: CX, dy: CY, label: "MIDFIELD" },
    3: { x: PX + PWID - 185, y: PY, w: 185, h: PHEI, fill: "rgba(236,72,153,0.15)", stroke: "#EC4899", dx: PX + PWID - 105, dy: CY, label: "FORWARD" },
  };
  const z = zones[groupKey] || zones[2];
  return `<svg class="pp-pitch-svg w-full h-auto" viewBox="0 0 ${PW} ${PH}" role="img" aria-label="${esc(z.label)} zone">
    ${pitchLines()}
    <rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" fill="${z.fill}" stroke="${z.stroke}" stroke-width="2" stroke-dasharray="7 5"/>
    <circle cx="${z.dx}" cy="${z.dy}" r="17" fill="${z.stroke}" stroke="rgba(255,255,255,0.9)" stroke-width="1.6"/>
    <circle cx="${z.dx}" cy="${z.dy}" r="42" fill="none" stroke="${z.stroke}" stroke-width="1.4" opacity="0.65"/>
    <text x="${z.dx}" y="${z.dy + 62}" text-anchor="middle" font-size="13" font-weight="700" fill="${z.stroke}" style="font-family:'Chakra Petch',sans-serif">${esc(z.label)}</text>
  </svg>`;
}

export function createPitch(container, data) {
  let mode = "tactical";
  function render() {
    const notice = noticeFor(data, mode);
    container.innerHTML = `
      <div class="flex flex-wrap gap-2 mb-3" role="tablist" aria-label="Pitch view modes">
        ${MODES.map((m) => `<button type="button" role="tab" data-pitch-mode="${m.key}" aria-pressed="${mode === m.key}" class="rounded-full px-3.5 py-1.5 text-sm font-medium border transition ${mode === m.key ? "bg-[#00F0FF] border-[#00F0FF] text-[#04121a] font-semibold" : "border-white/12 text-slate-300 hover:border-white/35 hover:text-white"}">${m.label}</button>`).join("")}
      </div>
      ${pitchSvg(data, mode)}
      <div class="flex items-center gap-4 mt-2 text-[11px] text-slate-400">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" style="background:#00F0FF"></span>${esc(data.homeName || "Home")}${data.homeFormation ? ` · ${esc(data.homeFormation)}` : ""}</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" style="background:#EC4899"></span>${esc(data.awayName || "Away")}${data.awayFormation ? ` · ${esc(data.awayFormation)}` : ""}</span>
      </div>
      ${notice ? `<p class="mt-3 text-sm text-amber-200/90 bg-amber-300/[0.06] border border-amber-300/25 rounded-xl px-3.5 py-2.5 leading-relaxed">${esc(notice)}</p>` : ""}`;
  }
  function onClick(e) {
    const btn = e.target.closest("[data-pitch-mode]");
    if (!btn || btn.dataset.pitchMode === mode) return;
    mode = btn.dataset.pitchMode;
    render();
  }
  container.addEventListener("click", onClick);
  render();
  return {
    setMode(m) { if (MODES.some((x) => x.key === m)) { mode = m; render(); } },
    getMode: () => mode,
    destroy() { container.removeEventListener("click", onClick); container.innerHTML = ""; },
  };
}
