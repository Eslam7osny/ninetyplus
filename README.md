# NinetyPlus (`90+`) — Live Football Analytics

**NinetyPlus** is a zero-backend, client-side single-page application for live football tracking and analytics, powered entirely by the public ESPN JSON APIs. It delivers a Sofascore / FotMob-style experience with a Cyberpunk glassmorphism UI, ready for static hosting on GitHub Pages, Netlify, or Cloudflare Pages.

> No servers, no databases, no API keys — just open the app and follow the live game.

---

## Features

- **8 Live Leagues** — Premier League, La Liga, UEFA Champions League, Serie A, Bundesliga, Ligue 1, UEFA Europa League, and Saudi Pro League (plus UEFA Nations League & International Friendlies).
- **Matches Hub** — Smart match sorting (live → upcoming → finished), date strip + calendar picker, status filters (`All`, `LIVE`, `Upcoming`, `Finished`, `My Favorites`), collapsible league groups, star (`★`) matches, and automatic `Nearest Matchday` fallback.
- **Tabbed Match Center** — Scoreboard with venue/referee and clickable clubs, neon stat comparison bars, official lineups + benches, event timeline (goals, cards, subs, VAR), interactive **3-mode SVG pitch** (Tactical Lineup / Heatmap / xG Shot Map), and **Head-to-Head** history.
- **Leagues & Standings** — Live tables with European/relegation zone coloring and favourite-club highlight, league analytics (Top Attacks, Best Defenses, Title & GD Race), **Season Archive** selector, **League Leaders**, and the **UCL Knockout Bracket**.
- **Club Hub** — Live squad roster grouped by position with current **Head Coach** (Wikidata-backed), Season Stats, club-specific News, and Fixtures & Form (last 5 results + next 5 fixtures).
- **Players Explorer & Profile** — Browse real club rosters with search and position filters (`GK`, `DEF`, `MID`, `FWD`); player profiles with bio, pitch position, **Career Stats / Game Log**, **Chart.js Radar** comparison, and a print/PDF-ready **Cyber Card** export.
- **News & Transfers** — Daily ESPN headlines across leagues with league + smart category filters (`All`, `Transfers`, `Injuries`) and local timestamps.
- **Live Goal Toasts** — Real-time goal alerts while matches are in play, with optional sound and manual `Refresh Live Data`.
- **Dark / Light Mode**, **Bilingual EN / AR with full RTL / LTR** support, and an **Installable PWA** (offline shell via service worker + manifest).

---

## Security & Performance Highlights

### Security
- **Zero-Backend Static SPA** — no server runtime, no credentials, minimal attack surface.
- **Strict CSP** — locked-down `Content-Security-Policy` with **zero `script-src 'unsafe-inline'`**, `object-src 'none'`, `frame-ancestors 'none'`, and explicit allowlists for images/connect/font origins.
- **DOM XSS Escaping** — all dynamic API/interpolated output passes through `escapeHtml` before insertion.
- **`https://`-only URL Sanitization** — external links, images, and logos are validated before rendering.
- **Router Parameter Whitelisting** — hash route params are strictly validated against supported leagues and safe ID formats.
- **Cloudflare `_headers`** — ships `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`, HSTS, and CSP headers at the edge.

### Performance
- **LRU Bounded Storage Caches** — in-memory LRU cache (cap 80) + bounded `sessionStorage` cache with oldest-first eviction and quota recovery; `localStorage` caches for photos/coaches are pruned to strict caps.
- **O(1) Indexed Lookups** — starred matches stored as an in-memory `Set`, precomputed player search/position indexes, and ID-keyed team maps.
- **Debounced Search & Throttled Refresh** — debounced omnibox/roster search, in-flight request deduplication, request timeouts, and a cooldown on manual refresh to prevent request spam.
- **Automatic Live Refresh** — 60-second `Live Pulse` polling only while live matches exist.

---

## Tech Stack

- HTML5, Tailwind CSS (CDN), Vanilla ES Modules
- Chart.js (CDN) for radar comparisons
- Interactive inline SVG (pitch, brackets, icons)
- Public ESPN JSON APIs (+ TheSportsDB / Wikimedia / Wikidata fallbacks for photos & coaches)
- Service Worker + Web App Manifest (PWA)

## Project Structure

```text
index.html            App shell, CSP meta, font/CDN imports
_headers              Cloudflare Pages security headers
manifest.json         PWA manifest
sw.js                 Service worker / offline shell
css/theme.css         Cyberpunk glassmorphism theme, print styles
js/
  api.js              ESPN fetch client, LRU caches, normalizers, helpers
  store.js            localStorage state, O(1) starred set, refresh cooldown
  router.js           Hash-based SPA router with parameter validation
  i18n.js             English / Arabic (RTL/LTR) translations
  playerPhotos.js     Player photo fallback chain with bounded cache
  components/         Sidebar, Header + Ctrl+K Omnibox, Goal Toasts, SVG Pitch, Cyber Card
  views/              Matches, Match Center, Players, Player Profile, Standings, Club Hub, News
```

---

## Local Development

No build step or dependencies are required. Serve the folder with any static server:

```bash
npx serve .
```

Then open the printed local URL in your browser (e.g. `http://localhost:3000`).

## Deployment (Cloudflare Pages)

1. Connect this GitHub repository to **Cloudflare Pages**.
2. Framework preset: **None**; Build command: *(leave empty)*; Output directory: `/`.
3. Deploy — the included `_headers` file automatically applies the production security headers (CSP, HSTS, Permissions-Policy, etc.), and `manifest.json` + `sw.js` enable installable PWA behavior.

---

## License

Personal / portfolio project. Match data and media belong to their respective providers (ESPN, TheSportsDB, Wikimedia).
