# MoviePulse

AI-powered cinema intelligence and marketing platform for Indian films. This repo holds the first demo version for producers: a Next.js dashboard with a main design and four alternative design templates.

> All films, figures and quotes in the demo are fictional sample data (`lib/data.ts`).

## Features in this version

- **Release slate**: every tracked film with language, genre, release date and countdown, plus a poster view and a list view
- **Pulse score**: a 0–100 buzz score with week-on-week change and a 14-day trend line
- **Opening-weekend forecast**: low–high range in ₹ crore per film and for the whole slate
- **Next premiere strip**: days to go, Pulse and opening forecast for the next release
- **Film spotlight**: select any film to see its forecast, audience sentiment split (positive / neutral / negative) and top cities by buzz
- **Trailer reaction curve**: second-by-second audience reaction with the three key moments and their lift
- **AI campaign ideas**: channel-by-channel moves with expected reach, cost and confidence
- **Headline KPIs**: slate forecast, fastest riser, next release and total trailer views
- **Template switcher**: every design is reachable from `/templates`

## Designs

| Route | Template | Look |
|---|---|---|
| `/` and `/templates/studio-archive` | **Studio Archive** (main) | Swiss editorial: paper sheet, giant grotesk type, hairline rules, monochrome posters, one red signal |
| `/templates/marquee` | Marquee | Dark premiere night, amber, condensed poster titles |
| `/templates/control-room` | Control Room | Dense dark terminal, monospace numbers |
| `/templates/akhbaar` | Akhbaar | Trade-paper newsprint, red ink, Devanagari masthead |
| `/templates/studio` | Studio | Light, clean SaaS cards |

All templates render the same `components/Dashboard.tsx`. Each one is a set of CSS variables and overrides in `app/themes.css`, and its metadata lives in `lib/themes.ts`.

## Run locally

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm start
```

## Stack

Next.js 15 (App Router), React 19, TypeScript, and plain CSS with no UI library. Charts are dependency-free SVG components (`components/charts.tsx`). Fonts are self-hosted through Fontsource.

## Project structure

```
app/
  page.tsx                 # home → Studio Archive
  templates/page.tsx       # template gallery
  templates/[id]/page.tsx  # one route per template
  dashboard.css            # shared layout
  themes.css               # the five themes
components/
  Dashboard.tsx            # all dashboard sections
  charts.tsx               # Sparkline, ReactionCurve, SentimentBar, CityBars
  TemplateGallery.tsx
lib/
  data.ts                  # demo data
  themes.ts                # template registry
```
