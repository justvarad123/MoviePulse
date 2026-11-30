"use client";

import { useState } from "react";
import Link from "next/link";
import {
  films,
  trailerReaction,
  trailerMoments,
  campaignIdeas,
  formatCr,
  formatDate,
  type Film,
} from "@/lib/data";
import type { Theme } from "@/lib/themes";
import { Sparkline, ReactionCurve, SentimentBar, CityBars } from "./charts";

const delta = (n: number) => (n > 0 ? `▲ ${n}` : n < 0 ? `▼ ${Math.abs(n)}` : "— 0");
const deltaClass = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : "flat");

export default function Dashboard({ theme, showSwitcher = true }: { theme: Theme; showSwitcher?: boolean }) {
  const [slug, setSlug] = useState(films[0].slug);
  const [view, setView] = useState<"posters" | "table">("posters");
  const slateStyle = theme.full ? view : theme.slateStyle;
  const film = films.find((f) => f.slug === slug)!;
  const totalOpening = films.reduce(
    (acc, f) => [acc[0] + f.openingForecastCr[0], acc[1] + f.openingForecastCr[1]] as [number, number],
    [0, 0] as [number, number]
  );
  const hottest = [...films].sort((a, b) => b.pulseDelta - a.pulseDelta)[0];
  const dhuaan = films.find((f) => f.slug === "dhuaan")!;

  return (
    <div className={`mp-root theme-${theme.id}`}>
      <div className="mp-sheet">
      <header className="mp-top">
        <div className="mp-brand">
          <span className="mp-logo" aria-hidden>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M2 12h4l2-6 4 12 3-8 2 2h5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <span className="mp-wordmark">MoviePulse</span>
          <span className="mp-brandline">{theme.brandLine}</span>
        </div>
        <nav className="mp-nav" aria-label="Sections">
          <a href="#slate">Slate</a>
          <a href="#spotlight">Spotlight</a>
          <a href="#trailer">Trailer</a>
          <a href="#campaign">Campaign</a>
        </nav>
        {showSwitcher && (
          <Link className="mp-switch" href="/templates">All templates</Link>
        )}
      </header>

      <section className="mp-hero">
        <div className="mp-hero-copy">
          <p className="mp-eyebrow">Week of 30 Nov 2026 · 5 releases tracked across 5 languages</p>
          <h1>Know which film is catching fire before Friday does.</h1>
          <p className="mp-lede">
            Buzz, opening-weekend forecasts and campaign moves for Hindi and regional releases, refreshed daily.
          </p>
        </div>
        {theme.full && <p className="mp-hero-word" aria-hidden>Pulse</p>}
      </section>

      {theme.full && <Premiere film={films[0]} />}

      <section className="mp-kpis" aria-label="Headline numbers">
        <div className="mp-kpi">
          <span className="mp-kpi-label">Slate opening forecast</span>
          <span className="mp-kpi-value">{formatCr(totalOpening)}</span>
          <span className="mp-kpi-note">5 films, opening weekend</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Fastest riser</span>
          <span className="mp-kpi-value">{hottest.title}</span>
          <span className="mp-kpi-note up">Pulse {delta(hottest.pulseDelta)} this week</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Next release</span>
          <span className="mp-kpi-value">{films[0].daysToRelease} days</span>
          <span className="mp-kpi-note">{films[0].title} · {formatDate(films[0].release)}</span>
        </div>
        <div className="mp-kpi">
          <span className="mp-kpi-label">Trailer views tracked</span>
          <span className="mp-kpi-value">{films.reduce((a, f) => a + f.trailerViewsM, 0).toFixed(1)}M</span>
          <span className="mp-kpi-note">YouTube, Instagram, X</span>
        </div>
      </section>

      <section id="slate" className={`mp-slate slate-${slateStyle}`} aria-labelledby="slate-h">
        <div className="mp-section-head">
          <h2 id="slate-h">Release slate</h2>
          <p>Pulse is a 0–100 buzz score from social, search and trailer engagement. Select a film for its spotlight.</p>
          {theme.full && (
            <div className="mp-seg" role="group" aria-label="Slate view">
              <button aria-pressed={view === "posters"} onClick={() => setView("posters")}>Posters</button>
              <button aria-pressed={view === "table"} onClick={() => setView("table")}>List</button>
            </div>
          )}
        </div>
        <div className="mp-slate-head" aria-hidden>
          <span>Film</span><span>Release</span><span>Pulse</span><span>14-day trend</span><span>Opening forecast</span><span className="mp-head-tags">Tags and categories</span>
        </div>
        <ul className="mp-slate-list">
          {films.map((f) => (
            <li key={f.slug}>
              <button
                className={`mp-film ${f.slug === slug ? "is-active" : ""}`}
                onClick={() => setSlug(f.slug)}
                aria-pressed={f.slug === slug}
                style={{ ["--poster" as string]: f.colour }}
              >
                <span className="mp-poster" aria-hidden><span>{f.title}</span></span>
                <span className="mp-film-id">
                  <span className="mp-film-title">{f.title}</span>
                  <span className="mp-film-meta">{f.language} · {f.genre}</span>
                </span>
                <span className="mp-film-release">
                  {formatDate(f.release)}
                  <small>in {f.daysToRelease} days</small>
                </span>
                <span className="mp-film-pulse">
                  <b>{f.pulse}</b>
                  <small className={deltaClass(f.pulseDelta)}>{delta(f.pulseDelta)}</small>
                </span>
                <span className="mp-film-trend"><Sparkline values={f.pulseHistory} label={`${f.title} Pulse over 14 days`} /></span>
                <span className="mp-film-forecast">{formatCr(f.openingForecastCr)}</span>
                <span className="mp-film-tags" aria-hidden>
                  <i className={`mp-dot ${deltaClass(f.pulseDelta)}`} />
                  <em>{f.language}</em><em>{f.genre}</em>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <Spotlight film={film} />

      <section id="trailer" className="mp-trailer" aria-labelledby="trailer-h">
        <div className="mp-section-head">
          <h2 id="trailer-h">Trailer reaction · {dhuaan.title}</h2>
          <p>Second-by-second audience reaction across the 2:24 trailer, from 3,200 viewer panels and comment timing.</p>
        </div>
        <div className="mp-trailer-body">
          <div className="mp-curve-wrap"><ReactionCurve values={trailerReaction} moments={trailerMoments} durationSec={144} /></div>
          <ol className="mp-moments">
            {trailerMoments.map((m, i) => (
              <li key={m.at}>
                <span className="mp-moment-n">{i + 1}</span>
                <span className="mp-moment-at">{m.at}</span>
                <span className="mp-moment-label">{m.label}</span>
                <span className="mp-moment-lift">{m.lift}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="campaign" className="mp-campaign" aria-labelledby="camp-h">
        <div className="mp-section-head">
          <h2 id="camp-h">Campaign ideas · {dhuaan.title}</h2>
          <p>AI-drafted moves for the final 12 days, ranked by expected reach per rupee.</p>
        </div>
        <ul className="mp-ideas">
          {campaignIdeas.map((c) => (
            <li key={c.channel} className="mp-idea">
              <span className="mp-idea-channel">{c.channel}</span>
              <p>{c.idea}</p>
              <dl>
                <div><dt>Reach</dt><dd>{c.reach}</dd></div>
                <div><dt>Cost</dt><dd>{c.cost}</dd></div>
                <div><dt>Confidence</dt><dd className={`conf-${c.confidence.toLowerCase()}`}>{c.confidence}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      </section>

      <footer className="mp-foot">
        <span>MoviePulse demo · {theme.name} template</span>
        <span>All films, figures and quotes are fictional sample data.</span>
      </footer>
      </div>
    </div>
  );
}

function Premiere({ film }: { film: Film }) {
  return (
    <aside className="mp-premiere" style={{ ["--poster" as string]: film.colour }} aria-label={`Next release: ${film.title}`}>
      <span className="mp-poster" aria-hidden><span>{film.title}</span></span>
      <div className="mp-premiere-body">
        <span className="mp-premiere-tag">Next premiere</span>
        <span className="mp-premiere-title">{film.title}</span>
        <span className="mp-premiere-meta">{film.language} · {film.genre} · {formatDate(film.release)}</span>
        <dl>
          <div><dt>Days to go</dt><dd>{film.daysToRelease}</dd></div>
          <div><dt>Pulse</dt><dd>{film.pulse} <small className={deltaClass(film.pulseDelta)}>{delta(film.pulseDelta)}</small></dd></div>
          <div><dt>Opening</dt><dd>{formatCr(film.openingForecastCr)}</dd></div>
        </dl>
        <a className="mp-bracket" href="#spotlight">View details</a>
      </div>
    </aside>
  );
}

function Spotlight({ film }: { film: Film }) {
  return (
    <section id="spotlight" className="mp-spot" aria-labelledby="spot-h" style={{ ["--poster" as string]: film.colour }}>
      <div className="mp-spot-head">
        <span className="mp-poster mp-poster-lg" aria-hidden><span>{film.title}</span></span>
        <div>
          <p className="mp-eyebrow">Spotlight · {film.language} · {film.genre}</p>
          <h2 id="spot-h">{film.title}</h2>
          <p className="mp-spot-sub">Releases {formatDate(film.release)} · {film.daysToRelease} days to go</p>
        </div>
      </div>
      <div className="mp-spot-grid">
        <div className="mp-panel mp-panel-forecast">
          <h3>Opening weekend forecast</h3>
          <p className="mp-big">{formatCr(film.openingForecastCr)}</p>
          <p className="mp-note">80% range, all-India gross. Pulse {film.pulse} <span className={deltaClass(film.pulseDelta)}>{delta(film.pulseDelta)}</span></p>
          <Sparkline values={film.pulseHistory} width={260} height={56} label={`${film.title} Pulse over 14 days`} />
        </div>
        <div className="mp-panel">
          <h3>Audience sentiment</h3>
          <SentimentBar {...film.sentiment} />
          <p className="mp-note">{film.trailerViewsM}M trailer views</p>
        </div>
        <div className="mp-panel">
          <h3>Where the buzz is</h3>
          <CityBars cities={film.topCities} />
        </div>
      </div>
    </section>
  );
}
