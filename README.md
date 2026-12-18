# MoviePulse

Profit & marketing intelligence for Indian films. MoviePulse helps producers, filmmakers and distributors spend their marketing budget where it moves tickets, find the big markets where hype is still low, and see whether a film will make money.

It tracks upcoming Hindi and regional releases every day using real trailer, audience and search data (buzz score, trailer-reaction curve, city-level interest, opening-weekend forecast), and adds a private workspace per producer for each film: budgets and deals, profit scenarios, budget allocation, campaigns with tracked booking links, conversion, theatres, competitors, partners and an approval-based marketing autopilot.

Built with Next.js 15 (App Router), React 19, TypeScript, Postgres (Drizzle ORM) and the Studio Archive design.

## Features

- **Accounts.** Email and password sign-up and sign-in (bcrypt, server-side sessions, rate limiting). Producers keep a personal watchlist, and admins manage data and users.
- **Release discovery.** Upcoming theatrical releases in Hindi, Tamil, Telugu, Malayalam, Kannada, Marathi, Bengali and Punjabi are pulled from TMDB automatically. Admins can add any film by search.
- **Daily refresh.** A Vercel Cron job refreshes every tracked film:
  - **TMDB:** title, release date (Indian theatrical), genres, poster, official trailer
  - **YouTube Data API:** trailer views, likes, comments and duration, plus the top comments
  - **Google Trends:** search interest in India (indexed against "box office") and the top cities
  - **Wikipedia:** daily human pageviews of the film's article in English and nine Indian-language Wikipedias, matched exactly through Wikidata's TMDB id (P4947). The first run back-fills 30 days.
- **Ticket sales (producer-uploaded).** Release → Ticket sales imports the daily reports producers already get from BookMyShow, District or cinema chains (CSV or .xlsx, common header names, DD/MM dates, Indian number formats, title rows and totals handled). Before release: opening-day booking pace across report snapshots, comparison with the producer's other films at the same point, advance tickets by city, and **buzz vs bookings** (cities where interest isn't turning into tickets). After release: tickets and gross by day with drop-off, occupancy by city with add/hold/cut show advice; days already shown also update the Theatres page. Re-importing a report replaces its rows; each import can be deleted. Private to the uploader.
- **Reddit chatter (beta, optional).** With `MONID_ENABLED=true`, the daily job searches Reddit for each film releasing within 60 days (or released in the last 30) through Monid's free tier, keeps only posts that are really about the film, and reads the mood of the comments on the two busiest threads. It is shown as "On Reddit · Beta" on the film page and is **not** part of Pulse. Only aggregates and thread titles/links are stored, never usernames or comment text.
- **Interest by language.** The film page shows 7-day Wikipedia attention per language with week-on-week change, an early sign of a film travelling beyond its home market.
- **Connected Instagram.** A producer connects the film's own Business or Creator account (Instagram Login OAuth, or a pasted long-lived token). MoviePulse reads 7-day reach, views and interactions, engaged-audience cities and recent posts, and adds "Your Instagram" share per city to Cities & budget. Tokens are AES-256-GCM encrypted at rest, renewed automatically before expiry, and the data stays private to that producer.
- **Pulse score (0–100).** View growth 25%, trailer reach 20%, engagement 15%, comment sentiment 15%, search interest 15%, Wikipedia interest 10%. Each part is stored with the daily snapshot and shown on the film page. A missing source is left out and the others are re-weighted.
- **Comment sentiment.** Likes-weighted sentiment that reads English, Hinglish and emoji.
- **Trailer reaction curve.** Built from the timestamps viewers write in comments ("1:40 goosebumps"). The top three moments are labelled with the most-liked comment at that point and link to that second of the trailer.
- **Opening-weekend forecast.** A transparent model v1 (`lib/analytics/forecast.ts`) based on trailer reach, Pulse and language market. It **recalibrates automatically** from the box-office numbers admins enter, and the range narrows as more films are calibrated.
- **Box-office entry.** Admins record daily all-India gross. The film page compares the opening weekend with the forecast.
- **Campaign ideas.** Claude drafts 4 channel-by-channel moves from the film's real data (cities, trailer moments, sentiment, timing). Each comes with reach, cost and confidence.
- **Admin.** Data-source status, a manual refresh, job history, TMDB search and add, track or hide films, set a trailer by hand, and manage user roles.

### Profit & marketing intelligence (per film, private to each producer)

Every film page has workspace tabs. Budgets, deals, campaigns and plans belong to the signed-in user; the film's public data is shared.

| Tab | What it does |
|---|---|
| **Money** — Profitability Intelligence | Production and marketing budget, cost lines (planned vs actual), revenue streams (OTT, satellite, music, overseas, brand, dubbing) moving from expected → signed → received. Break-even lifetime gross, worst / expected / best scenarios, profit and ROI, the gross → GST → exhibitor share → distributor commission → producer receipts waterfall, collections so far turned into producer receipts, and marketing spend vs revenue. All revenue-share terms are editable. |
| **Markets & budget** — City opportunity + Marketing Budget Optimizer | Ranks ~30 Indian cities by market potential for the film's language (pan-India dubbed releases widen reach) against Google Trends buzz, and segments them: *low hype · big market* (spend here first), *hot market* (convert), *buzzing small market*, *low priority*. The optimizer splits a ₹ budget by channel and city from the objective, genre, language, city tier and your own past campaign results, and can create the split as draft campaigns. |
| **Theatres** — Theatre & Distribution Intelligence | Screens, shows and occupancy per city and show slot (from distributor/exhibitor reports). Flags where to add shows, where shows are wasted, show-timing performance, and cities with strong interest but no shows. |
| **Campaigns** — Campaign management + ROI | Campaigns with budget, spend, partner, deliverables and a tracking link `/go/<code>` that counts clicks by day and visitor city (no IP stored; bots skipped). Logged impressions, bookings and ticket revenue give CTR, cost per click and booking, and ROI in producer receipts. A/B groups with a significance test, and budget-reallocation suggestions. Drafts need approval. |
| **Conversion** — Audience Conversion Intelligence | Trailer views → watched most → engaged → booking-link clicks → booking-page visits → tickets, the biggest drop-off with a fix, awareness vs intent over time, city conversion and retargeting recommendations. |
| **Trailer** — Trailer & content optimizer | Engagement, promotional hooks from the reaction curve, Claude-drafted short-form cuts, thumbnails, titles, description and A/B tests, and best-performing formats from your campaigns. |
| **Competitors** | Suggested competing films (language, genre, release proximity), side-by-side Pulse, views, engagement, sentiment, search, audience and city overlap, a Pulse chart, and a log of competitor moves with the Pulse change that followed and patterns by channel. |
| **Partners** — Influencer marketplace + Sponsorship | Creator shortlist for the film's target cities (city, language, category, engagement quality, cost per 1,000 views, history with you) with fake-engagement warnings; brand matches by audience overlap with an indicative partnership value; Claude-drafted collaboration and sponsorship proposals. |
| **Autopilot** — AI Marketing Autopilot | From a goal, a budget and cities: market segments → budget allocation → creator shortlist → T-minus promotion calendar → Claude strategy, content briefs and risks. Approving creates tracked campaigns; budget-change recommendations follow the results. Nothing is published or paid for automatically. |

Also new: **Release planner** (`/planner`) scores candidate release dates on competing tracked releases, festivals in the opening window (2026–27 list; lunar dates provisional), screen crowding and season, suggests the best Fridays, shows a release calendar and a regional promotion timeline. **Partners** (`/partners`) is the shared directory of creators, agencies and brands (admins verify entries). **My slate** adds investment, break-even, expected profit and low-hype growth cities per film.

Engines are pure and unit-tested in `lib/analytics/` (`finance`, `markets`, `optimizer`, `funnel`, `release`, `partners`, `competitors`). Planning benchmarks (city market sizes, channel costs, revenue-share defaults) are starting points: replace them with your own terms and data.

The original design templates, which use fictional sample data, are still available at `/templates`.

## Training (Learning)

`/learning` shows how the engines learn from real outcomes. The pure fitting and evaluation code is in `lib/analytics/training.ts`, the job in `lib/training.ts`, and it runs daily after the refresh (or via "Train now").

- **Channel benchmarks.** Learned from campaigns with spend, impressions and bookings, using an empirical-Bayes update from the starting values.
- **Impact calibration.** Learned from finished booking tests, by comparing predicted with measured incremental tickets.
- **City Opportunity Score weights.** Re-fitted from finished tests using the score parts saved when each test was set up.
- **Promotion rule.** A new version goes live only with enough samples and if it beats the current one on leave-one-out error. Every version is kept, and earlier ones can be restored.
- **Two scopes.** Each producer gets models trained on their own data. Shared models are pooled from producers who opt in, and use a channel only when at least 3 producers contributed to it. Only parameters are shared.
- **Learned continuously.** Channel weights from campaigns and test wins, plus forecast calibration from entered box office, need no training run.

Migration `0008_model_training`.

## Actor Intelligence (Cast pull)

`/films/[id]/cast` shows where the cast has a following. The billed cast comes from TMDB credits. Each actor's Wikipedia article is matched exactly through Wikidata's TMDB person id (P4985), and the daily job stores 30 days of pageviews per language (fetched once a day per actor, even when the actor appears in several films).

- **Star power** (0–100, log scale) from total views, and **following by language** from Indian-language views adjusted for each edition's approximate readership.
- **Cast pull by city** follows each city's language mix, weighted by billing. Takeaways cover where the cast travels beyond the film's language and where it's little known.
- **Other films** in MoviePulse with the same actor, with their Pulse and opening weekend.
- **Star power against overlapping releases** within two weeks.
- Cast pull feeds the Growth Engine's interest score.

Logic in `lib/analytics/actors.ts` (pure, tested), data in `lib/actorData.ts`, migration `0007_actor_intelligence`.

## Growth Engine (CAGE: Cinema Audience Growth Engine)

`/films/[id]/growth` builds on the Pull Engine and turns it into a decision tool. The logic is in `lib/analytics/cage.ts` (pure, unit-tested) and the data in `lib/growthData.ts`.

1. **City Opportunity Score.** COS = 0.30·A + 0.25·D + 0.15·I + 0.15·C + 0.15·R, where A is addressable audience, D unmet demand, I interest signals, C conversion potential and R reachability. The score is then held back by constraints: too few shows, competing releases (from the release planner) or a weak reception.
2. **Audience gap detection.** Shows which audience isn't responding: young, family, local-language or mass. Each is read from the signal that proxies it, and the page says "not measured" when there's no signal.
3. **Campaign impact prediction.** Expected *incremental* tickets as a range, based on channel benchmarks × audience fit × timing × learned weights. Those tickets are valued at the producer's per-ticket share from the Money terms (after GST, exhibitor and distributor). Options are ranked by return per rupee, and every assumption is shown.
4. **Next ₹50,000.** Marginal return per option given what's already planned, with reach saturation.
5. **Incrementality tests.** Each option can become a test: a draft campaign in the test city plus a similar control city where nothing runs. It waits for producer approval, then is measured by difference-in-differences against the 14 days before. Test outcomes feed back into channel weights (Beta prior).

Benchmarks are conservative starting priors. The producer's own tracked results and tests replace them over time, and that dataset is the moat.

## Audience Pull Engine (low-hype cities)

`/films/[id]/playbook` answers "this city is cold, what pulls people in?" in four steps. The logic is in `lib/analytics/pull.ts` (pure, unit-tested) and the data comes from `lib/pullData.ts`.

1. **Diagnose.** Each city's evidence (search buzz and its week-on-week trend, Instagram share against expected share, campaign clicks and spend, advance-booking share, shows share and occupancy, and Wikipedia momentum in the city's language) is turned into one cause: not on the radar, language barrier, interest fading, aware but not booking, not enough shows, needs word of mouth, weak reception, or momentum. Confidence rises with the number of signals present.
2. **Prescribe.** Seventeen tactics, each scored by how well it fixes that cause, whether there is still time before release, city tier, genre, language and what has worked before.
3. **Plan.** Greedy budget allocation. Each tactic first gets its minimum, then extra money earns less and less. No city takes more than 35%. Every line has dates, a checkpoint, a KPI and a stop rule. One click turns the plan into draft campaigns with tracking links.
4. **Learn.** The producer's own campaign results (clicks per lakh by channel) adjust tactic weights. The adjustment is shrunk toward neutral until there is enough evidence and clamped to 0.6–1.6.

**IP note.** Indian patent law (Patents Act s.3(k)) excludes business methods and algorithms per se, so the engine is protected as a trade secret: the weights, playbook and learned data stay server-side and are never sent to the browser. Talk to a patent attorney before publishing details if you want to explore a claim on a technical implementation.

## Data sources and keys

| Source | What it gives | Key | Cost |
|---|---|---|---|
| TMDB | Films, dates, posters, trailers | `TMDB_API_KEY` ([get one](https://www.themoviedb.org/settings/api)) | Free for non-commercial use with attribution. **Charging producers makes this commercial: get a TMDB commercial licence before launch** |
| YouTube Data API v3 | Views, likes, comments | `YOUTUBE_API_KEY` (Google Cloud console) | Free: 10,000 units/day, about 4 units per film per refresh |
| Google Trends | Search interest, cities | none (unofficial endpoint) | Free, best effort, can be rate-limited |
| Wikipedia (Wikidata + Wikimedia Pageviews) | Interest by language edition | none | Free; data is CC0, fine for commercial use |
| Instagram API with Instagram Login | The producer's own reach, views, audience cities, posts | `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `TOKEN_ENCRYPTION_KEY` | Free; needs a Meta app with `instagram_business_basic` and `instagram_business_manage_insights` |
| Reddit via [Monid](https://monid.ai) (beta) | Reddit posts and comment mood | `MONID_ENABLED`, `MONID_API_KEY` | Free tier: 50 calls/hour, 200/day per workspace; MoviePulse caps itself at `MONID_DAILY_CALLS` (150) and sends `maxCost: 0` so a paid run is refused. Monid doesn't say how it collects social data: check its terms before relying on it commercially |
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
| `npm test` | Unit tests: analytics, Wikipedia and Instagram clients, token encryption, OAuth state |
| `npm run test:e2e` | Playwright end-to-end suite (see below) |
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

## End-to-end tests

Playwright runs the production build against a real Postgres and the mock APIs, so every source (TMDB, YouTube, Wikipedia, Instagram OAuth and insights, Claude) goes through the production code paths with fictional data.

```bash
npx playwright install chromium         # once
createdb moviepulse_e2e                 # the name must contain "e2e" or "test": it's wiped each run
E2E_DATABASE_URL=postgres://user:pass@localhost:5432/moviepulse_e2e npm run test:e2e
npm run test:e2e:report                 # HTML report, traces for failures
```

Covered: the cron endpoint and its secret, sign-up/sign-in/sign-out and validation, every film page rendering without console errors, Pulse and interest by language, Claude ideas, slate, the full Instagram OAuth flow (connect, cancel, forged state, sync, disconnect with confirmation), producer data isolation, the Markets Instagram column, keyboard skip link and labelled fields, and a phone-sized layout with no sideways scrolling.

## Security notes

- Passwords are hashed with bcrypt (cost 12). Sessions are random 256-bit tokens; only their SHA-256 is stored. Cookies are HttpOnly, SameSite=Lax and Secure in production.
- Sign-in and sign-up are rate-limited per email and per IP. Timing doesn't reveal whether an account exists.
- Every page and server action checks the session on the server, and admin actions check the role.
- Instagram tokens are encrypted with AES-256-GCM (key from `TOKEN_ENCRYPTION_KEY`) and never logged. The OAuth `state` is HMAC-signed, bound to the user and film, time-limited and checked against an HttpOnly cookie.
- The cron endpoint uses a constant-time secret comparison. Security headers (HSTS, frame-deny, nosniff) are set in `next.config.mjs`.

## Limitations to know

- Forecasts are model estimates. Until a few films have actual opening-weekend numbers entered, the range is deliberately wide (±30%).
- Google Trends is unofficial and can block cloud IPs. If that happens, Pulse runs on the other signals. Google's official Trends API is an invite-only alpha and gives state-level (not city-level) regions; apply for access and switch when it opens.
- Instagram only covers accounts the producer connects; it never reads other accounts or hashtags. City breakdowns need at least 100 followers or 100 engagements a month (Instagram's rule). Instagram sign-in needs a Meta app in Live mode, which requires Meta's app review.
- BookMyShow and District have no public API and their booking pages may not be crawled, so MoviePulse never scrapes them: ticket data comes only from reports the producer uploads. A data partnership with a ticketing platform or tracker would replace the upload later.
- Reddit comes only through Monid, optional and labelled beta. Reddit's own Data API needs written approval and a contract for commercial use, and Monid's social tools are backed by third-party scrapers, so keep it off for paying customers until Monid confirms commercial use in writing. Monid's MCP server (`https://mcp.monid.ai/v1`) is for AI agents such as Claude: connect it to explore endpoints, but the app itself calls Monid's REST API (`https://api.monid.ai/v1/run`) with the server-side key. X and ticketing data aren't included either, because those APIs are paid or closed. Booking-page visits, tickets, screens, occupancy, campaign impressions and competitor moves are entered by the team until ticketing and exhibitor data partnerships exist.
- City market sizes, channel costs and partnership values are planning benchmarks, not measured data.
- Set `LINK_ALLOWED_HOSTS` in production so tracking links can only redirect to ticketing sites.

## Recording the product video (demo mode)

Everything for recording lives behind `DEMO_MODE=true`. Without it, `/demo` and the demo sign-in return 404, and no other page or setting changes. Use it only on a separate deployment pointed at a separate database whose name contains `demo` (for example a Neon branch called `moviepulse_demo`).

```bash
export DATABASE_URL=postgres://…/moviepulse_demo DEMO_MODE=true
npm run db:migrate
npx tsx scripts/seed-demo.mts          # fictional films, budgets, campaigns, a finished test, a flop
npm run build && npm start
DEMO_BASE_URL=http://localhost:3000 npx tsx scripts/record-demo.mts demo-capture
```

- `scripts/seed-demo.mts` refuses to run without `DEMO_MODE=true` and a `demo` database. It re-creates only the demo user and the fictional films (TMDB ids 9000001+), so every take shows the same numbers.
- `/demo` is the recording console: one-click sign-in as the demo producer and links to the eight storyboard shots (`lib/demo.ts`).
- `scripts/record-demo.mts` signs in, opens each shot in Chrome at 1920×1080 and 2× pixel ratio, and saves full-page JPEG plates plus section positions for zooms in post. Recording styles (no scrollbars) are added by the script, not the app.
