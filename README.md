# MoviePulse

Cinema intelligence for Indian films. MoviePulse tracks upcoming Hindi and regional releases every day, using real trailer, audience and search data, and turns it into a buzz score, a trailer-reaction curve, city-level interest, opening-weekend forecasts and AI campaign ideas.

Built with Next.js 15 (App Router), React 19, TypeScript, Postgres (Drizzle ORM) and the Studio Archive design.

## Features

- **Accounts.** Email and password sign-up and sign-in (bcrypt, server-side sessions, rate limiting). Producers keep a personal watchlist, and admins manage data and users.
- **Release discovery.** Upcoming theatrical releases in Hindi, Tamil, Telugu, Malayalam, Kannada, Marathi, Bengali and Punjabi are pulled from TMDB automatically. Admins can add any film by search.
- **Daily refresh.** A Vercel Cron job refreshes every tracked film:
  - **TMDB:** title, release date (Indian theatrical), genres, poster, official trailer
  - **YouTube Data API:** trailer views, likes, comments and duration, plus the top comments
  - **Google Trends:** search interest in India (indexed against "box office") and the top cities
- **Pulse score (0–100).** View growth 30%, trailer reach 20%, engagement 15%, comment sentiment 15%, search interest 20%. Each part is stored with the daily snapshot and shown on the film page. A missing source is left out and the others are re-weighted.
- **Comment sentiment.** Likes-weighted sentiment that reads English, Hinglish and emoji.
- **Trailer reaction curve.** Built from the timestamps viewers write in comments ("1:40 goosebumps"). The top three moments are labelled with the most-liked comment at that point and link to that second of the trailer.
- **Opening-weekend forecast.** A transparent model v1 (`lib/analytics/forecast.ts`) based on trailer reach, Pulse and language market. It **recalibrates automatically** from the box-office numbers admins enter, and the range narrows as more films are calibrated.
- **Box-office entry.** Admins record daily all-India gross. The film page compares the opening weekend with the forecast.
- **Campaign ideas.** Claude drafts 4 channel-by-channel moves from the film's real data (cities, trailer moments, sentiment, timing). Each comes with reach, cost and confidence.
- **Admin.** Data-source status, a manual refresh, job history, TMDB search and add, track or hide films, set a trailer by hand, and manage user roles.

The original design templates, which use fictional sample data, are still available at `/templates`.

## Data sources and keys

| Source | What it gives | Key | Cost |
|---|---|---|---|
| TMDB | Films, dates, posters, trailers | `TMDB_API_KEY` ([get one](https://www.themoviedb.org/settings/api)) | Free, with attribution |
| YouTube Data API v3 | Views, likes, comments | `YOUTUBE_API_KEY` (Google Cloud console) | Free: 10,000 units/day, about 4 units per film per refresh |
| Google Trends | Search interest, cities | none (unofficial endpoint) | Free, best effort, can be rate-limited |
| Claude API | Campaign ideas | `ANTHROPIC_API_KEY` | Pay per use, only when someone clicks Generate |

Each source fails independently. If one is down or unconfigured, the refresh continues, the reason is recorded on the film and in the admin job log, and the Pulse re-weights.

## Run locally

```bash
npm install
cp .env.example .env.local          # fill in DATABASE_URL at least
npm run db:migrate
npm run dev                          # http://localhost:3000
```

Sign up with an email listed in `ADMIN_EMAILS` to get admin rights, then click **Run refresh now** in Admin.

**No keys yet?** Run the mock APIs, which serve fictional films, trailers and comments, and point the app at them:

```bash
npm run mock-apis                    # in another terminal, :4010
# in .env.local:
TMDB_API_KEY=mock  YOUTUBE_API_KEY=mock  ANTHROPIC_API_KEY=mock  TRENDS_ENABLED=false
TMDB_BASE_URL=http://localhost:4010/tmdb
YOUTUBE_BASE_URL=http://localhost:4010/youtube
ANTHROPIC_BASE_URL=http://localhost:4010/anthropic
npm run refresh                      # or use the admin button
```

## Deploy (Vercel + Neon)

1. **Database.** Create a Neon project and copy the **pooled** connection string (the host contains `-pooler`; keep `sslmode=require`).
2. **Import** the GitHub repo in Vercel. The framework is Next.js. `vercel.json` sets the build command to `npm run vercel-build`, which runs migrations before building.
3. **Environment variables.** Add everything from `.env.example`: `DATABASE_URL`, `APP_URL`, `ADMIN_EMAILS`, `CRON_SECRET` (a long random string), and the API keys.
4. **Deploy.** Then sign up with your admin email and run the first refresh from Admin.
5. **Cron.** The refresh runs daily at 00:30 UTC (6:00 AM IST). Vercel sends `CRON_SECRET` automatically. Hobby plans allow one run a day. On Pro, you can change `vercel.json` to run every few hours. Each run works through films least-recently-updated first, within a 4-minute budget, so a large slate completes over successive runs.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Unit tests for sentiment, reaction curve, Pulse and forecast |
| `npm run typecheck` | TypeScript |
| `npm run db:generate` | Create a migration after editing `lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations |
| `npm run refresh` | Run the daily refresh from the CLI |
| `npm run mock-apis` | Local fake TMDB, YouTube and Claude |

## Project structure

```
app/
  page.tsx                  landing (redirects to /dashboard when signed in)
  (auth)/login, signup      sign-in and sign-up
  dashboard/                my slate (watchlist) with KPIs
  releases/                 all tracked releases, filter by language, sort by Pulse
  films/[id]/               film detail: Pulse, audience, trailer reaction, ideas, box office
  admin/                    sources, refresh, add films, users
  api/cron/refresh/         scheduled job (Bearer CRON_SECRET)
  actions/                  server actions (auth, watchlist, admin)
lib/
  db/                       Drizzle schema, client, migrator
  sources/                  TMDB, YouTube, Google Trends, Claude clients
  analytics/                sentiment, reaction curve, Pulse, forecast (pure, unit-tested)
  pipeline/                 refresh and campaign orchestration
  auth.ts, env.ts, queries.ts, time.ts
drizzle/                    SQL migrations
scripts/                    mock APIs, CLI refresh
tests/                      Vitest
```

## Security notes

- Passwords are hashed with bcrypt (cost 12). Sessions are random 256-bit tokens; only their SHA-256 is stored. Cookies are HttpOnly, SameSite=Lax and Secure in production.
- Sign-in and sign-up are rate-limited per email and per IP. Timing doesn't reveal whether an account exists.
- Every page and server action checks the session on the server, and admin actions check the role.
- The cron endpoint uses a constant-time secret comparison. Security headers (HSTS, frame-deny, nosniff) are set in `next.config.mjs`.

## Limitations to know

- Forecasts are model estimates. Until a few films have actual opening-weekend numbers entered, the range is deliberately wide (±30%).
- Google Trends is unofficial and can block cloud IPs. If that happens, Pulse runs on the other four signals.
- Instagram, X and actual ticketing data aren't included, because those APIs are paid or closed.
