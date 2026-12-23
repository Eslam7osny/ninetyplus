\# PitchPulse — Project Instructions



\## Overview

PitchPulse is a Zero-Backend, client-side Single-Page Application (SPA) for live football tracking and analytics (Sofascore / FotMob experience) powered exclusively by ESPN Public JSON APIs. Ready for static hosting on GitHub Pages or Netlify.



\## Tech Stack \& Architecture

\- \*\*Frontend\*\*: HTML5, Tailwind CSS (CDN), Vanilla ES Modules (`<script type="module">`), interactive SVG (pitch, knockout brackets, icons), Chart.js (CDN, for radar comparisons).

\- \*\*Zero-Backend\*\*: No Node server, no database, no API keys required.

\- \*\*Modular Structure\*\* (NEVER dump the entire app into one giant `index.html`):

&#x20; - `index.html` — App shell, Tailwind/fonts/Chart.js imports, semantic layout containers.

&#x20; - `css/theme.css` — Custom Cyberpunk glassmorphism, neon glow utilities, scrollbars, print styles for Cyber Card.

&#x20; - `js/api.js` — ESPN fetch client + `sessionStorage` 5-min TTL cache + manual cache busting.

&#x20; - `js/store.js` — `localStorage` state (favorite club, starred matches, active route/filters).

&#x20; - `js/router.js` — Hash-based SPA router (`#matches`, `#match/:league/:id`, `#players`, `#player/:league/:teamId/:id`, `#standings`, `#club/:league/:teamId`, `#news`).

&#x20; - `js/components/` — Sidebar, Header + `Ctrl+K` Omnibox, My Club Pulse Banner, SVG Pitch, Cyber Card modal.

&#x20; - `js/views/` — `matches.js`, `matchDetail.js`, `players.js`, `playerProfile.js`, `standings.js`, `club.js`, `news.js`.



\## Visual Design System (Strict Contract)

\- \*\*Theme\*\*: Cyberpunk Dark Mode (`#07090F` base, `#0E1320` surface) with Glassmorphism (`backdrop-blur`, subtle `rgba(255,255,255,0.08)` borders).

\- \*\*Neon Accents\*\*: Cyan (`#00F0FF`), Violet (`#8B5CF6`), Fuchsia (`#EC4899`), Live Pulse Red/Emerald (`#FF2E63` / `#10B981`).

\- \*\*Typography\*\*: `Chakra Petch` (headings, scores, timers, badges) + `Space Grotesk` (body, tables, stats). Load both via Google Fonts.

\- \*\*Time Format\*\*: All match times and news timestamps MUST render in the user's local timezone using 12-hour `AM / PM` format.

\- \*\*Responsive\*\*: Fixed collapsible glass sidebar on desktop; slide-over drawer on mobile.



\## Core Views \& Features

1\. \*\*Matches Hub\*\*: Date strip (yesterday, today, tomorrow + surrounding days) + Calendar Picker, status filters (`All`, `LIVE`, `Upcoming`, `Finished`, `My Favorites`), collapsible league groups, `Nearest Matchday` automatic fallback when a league has no matches on the selected date, Star (`★`) button per match, 60-second auto-refresh (`Live Pulse`) while live matches exist + manual `Refresh Live Data` button.

2\. \*\*Match Center Detail\*\*: Scoreboard (status, score, venue, referee, clickable club logos), neon stat comparison bars, Official Lineups + bench, Match Events timeline (goals, cards, subs, VAR), interactive 3-mode SVG pitch (Tactical Lineup / Heatmap / xG Shot Map), and H2H history.

3\. \*\*Players Explorer \& Profile\*\*: Browse real club rosters by league \& club with search and position filter (`GK`, `DEF`, `MID`, `FWD`); Player Profile with bio, pitch position graphic, club rank \& next match, plus `Share / Export Cyber Card` (print/PDF-ready).

4\. \*\*Leagues \& Standings\*\*: Live tables for top 5 leagues + UCL (with qualification/relegation zone colors \& favorite club highlight) + Live League Analytics (`Top Attacks`, `Best Defenses`, `Title \& GD Race`) + UCL knockout bracket \& season archive selector.

5\. \*\*Club Hub\*\*: Two tabs — `Live Squad Roster` (grouped by position + coach, clickable players) and `Fixtures \& Form` (last 5 results + next 5 upcoming fixtures).

6\. \*\*News \& Transfers\*\*: Daily ESPN news across top 5 leagues with league filters + smart category filters (`All`, `Transfers`, `Injuries`), showing image, headline, summary, relative/local timestamp, and external link.



\## Engineering \& QA Rules

\- Always use the `espn-soccer-api` skill before writing or modifying any API call.

\- Never fabricate mock data when real ESPN endpoints can be fetched; show clean empty/unavailable states if a specific match lacks stats or lineups.

\- Verify every Sprint in a real browser (desktop 1280px + mobile 390px) using Playwright and confirm zero console errors and working live API calls.



