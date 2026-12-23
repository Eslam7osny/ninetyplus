\---

name: espn-soccer-api

description: Verified ESPN Public Soccer JSON API endpoints, league slugs, response handling, caching, and fallback patterns for PitchPulse. Load before implementing or debugging any ESPN API call.

\---



\# ESPN Public Soccer API Reference (PitchPulse)



ESPN's public endpoints require \*\*no API key and no authentication\*\* and support direct browser `fetch()`.



\## League Slugs

\- Premier League: `eng.1`

\- La Liga: `esp.1`

\- UEFA Champions League: `uefa.champions`

\- Serie A: `ita.1`

\- Bundesliga: `ger.1`

\- Ligue 1 (optional): `fra.1`

\- UEFA Nations League: `uefa.nations`

\- International Friendlies: `fifa.friendly`



\## Verified Endpoints (Pay Close Attention to `/apis/site/v2` vs `/apis/v2`)

1\. \*\*Scoreboard (Matches by date)\*\*:

&#x20;  `GET https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/scoreboard?dates=YYYYMMDD`

&#x20;  - Omit `dates` for current/default matchday.

&#x20;  - Date ranges are supported: `dates=YYYYMMDD-YYYYMMDD` (useful for \*\*Nearest Matchday\*\* fallback when a single day returns 0 events).

2\. \*\*Match Summary (Lineups, Stats, Events, Form, H2H)\*\*:

&#x20;  `GET https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/summary?event={eventId}`

&#x20;  - Contains `header`, `boxscore`, `rosters` (lineups \& bench), `keyEvents` (goals, cards, subs, VAR), `gameInfo` (venue, officials), `form`, and `headToHeadGames` (when available).

3\. \*\*Standings (NOTE: uses `/apis/v2/`, NOT `/apis/site/v2/`)\*\*:

&#x20;  `GET https://site.api.espn.com/apis/v2/sports/soccer/{league}/standings`

&#x20;  - Optional past season archive: `?season=YYYY` (e.g., `?season=2025`).

4\. \*\*Teams List\*\*:

&#x20;  `GET https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/teams`

5\. \*\*Team Roster\*\*:

&#x20;  `GET https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/teams/{teamId}/roster`

6\. \*\*Team Schedule / Fixtures \& Results\*\*:

&#x20;  `GET https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/teams/{teamId}/schedule`

&#x20;  - Optional `?season=YYYY`.

7\. \*\*League News\*\*:

&#x20;  `GET https://site.api.espn.com/apis/site/v2/sports/soccer/{league}/news`



\## Mandatory Client Rules

\- \*\*Session Cache (`sessionStorage`)\*\*: Cache every GET response keyed by URL with a \*\*5-minute (300,000 ms) TTL\*\*. Provide a `bypassCache = true` option for the manual `Refresh Live Data` button.

\- \*\*Auto-Refresh (Live Pulse)\*\*: Poll active scoreboard / live match summary every \*\*60 seconds\*\* only while `document.visibilityState === 'visible'` and at least one live match is present.

\- \*\*Defensive Parsing\*\*: ESPN fields can be missing for upcoming matches or smaller competitions (e.g., `rosters`, `keyEvents`, `headToHeadGames`, `boxscore.teams\[].statistics`). Always use optional chaining (`?.`) and render clean "Not available yet" UI states instead of throwing errors.

\- \*\*Nearest Matchday Fallback\*\*: If `scoreboard?dates=YYYYMMDD` returns empty `events` for a league, query a +/-7 day window (`dates=START-END`) or default scoreboard without `dates` to surface the nearest real matchday with its date clearly badged.

\- \*\*News Category Filter\*\*: Filter articles client-side by keywords in `headline` + `description` for `Transfers` (`transfer`, `sign`, `loan`, `deal`, `bid`, `contract`, `move`, `target`) and `Injuries` (`injury`, `injured`, `out`, `hamstring`, `knee`, `ankle`, `fitness`, `doubt`, `miss`, `surgery`).



