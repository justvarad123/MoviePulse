import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { filmWithMarkets, channelPerformance } from "@/lib/workspace";
import { SEGMENTS, normalizeCity } from "@/lib/analytics/markets";
import { getInstagram } from "@/lib/socialAccounts";
import { igCity } from "@/lib/sources/instagram";
import { optimize, CHANNELS, CHANNEL_KEYS, type Objective } from "@/lib/analytics/optimizer";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import ActionForm from "@/components/app/ActionForm";
import { HBars } from "@/components/viz";
import { setPanIndia, createFromAllocation } from "@/app/actions/workspace";
import { lakh, num } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Markets & budget — MoviePulse" };

type SP = { budget?: string; objective?: string; city?: string | string[] };

export default async function MarketsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const sp = await searchParams;
  const fm = (await filmWithMarkets(user.id, id))!;
  const { markets, film } = fm;
  const grow = markets.filter((m) => m.segment === "grow");
  const defaultCities = [...grow.slice(0, 4), ...markets.filter((m) => m.segment === "convert").slice(0, 2)].map((m) => m.city);
  const picked = sp.city ? (Array.isArray(sp.city) ? sp.city : [sp.city]) : defaultCities;
  const budget = Math.max(1, Math.min(10000, Number(sp.budget) || 50));
  const objective: Objective = sp.objective === "conversion" || sp.objective === "awareness" ? sp.objective : "balanced";
  const perf = await channelPerformance(user.id);
  const chosen = picked.map((c) => markets.find((m) => m.city === c)).filter((x) => !!x);
  const alloc = sp.budget ? optimize({ budgetLakh: budget, objective, genres: film.genres, language: film.language, cities: chosen, performance: perf }) : null;
  const lang = LANGUAGE_NAMES[film.language] ?? film.language;
  // The producer's own Instagram audience by city, as a share of the top cities Instagram returns.
  const ig = await getInstagram(user.id, id);
  const igCities = ig?.latest?.cities ?? [];
  const igTotal = igCities.reduce((a, c) => a + c.value, 0);
  const igShare = new Map<string, number>();
  for (const c of igCities) {
    const k = normalizeCity(igCity(c.city));
    igShare.set(k, (igShare.get(k) ?? 0) + Math.round((c.value / igTotal) * 1000) / 10);
  }

  return (
    <>
      <section className="mp-campaign" aria-labelledby="opp-h">
        <div className="mp-section-head">
          <h2 id="opp-h">Where the hype is low</h2>
          <p>Market potential for a {lang} film vs Google Trends buzz in each city. Big markets with little buzz are where extra spend has the most room.</p>
        </div>
        <form action={setPanIndia} className="app-inline">
          <input type="hidden" name="filmId" value={id} />
          <input type="hidden" name="on" value={fm.panIndia ? "0" : "1"} />
          <button className={`app-chip ${fm.panIndia ? "is-on" : ""}`} aria-pressed={fm.panIndia}>{fm.panIndia ? "Pan-India release (dubbed)" : "Single-language release"}</button>
          <span className="app-muted">{fm.panIndia ? "Hindi-belt cities count at about a third of their size." : "Switch on if the film is dubbed for other markets."}</span>
        </form>

        {grow.length > 0 && (
          <div className="app-callout is-red">
            <h3>Spend here first</h3>
            <p className="app-lead">
              {grow.slice(0, 3).map((g) => g.city).join(", ")} {grow.length === 1 ? "is a big market" : "are big markets"} for this film where buzz is still low
              {fm.cities.length === 0 ? " (no city-level search data yet, so every city is treated as low)" : ""}. Building awareness there is the cheapest way to grow the audience.
            </p>
          </div>
        )}

        <div className="app-scroll">
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">City</th><th scope="col">Segment</th><th scope="col" className="num">Market potential</th><th scope="col" className="num">Buzz</th><th scope="col" className="num">Opportunity</th>{igCities.length > 0 && <th scope="col" className="num">Your Instagram</th>}<th scope="col">What to do</th></tr></thead>
            <tbody>
              {markets.slice(0, 16).map((m) => (
                <tr key={m.city}>
                  <td>{m.city}<small>Tier {m.tier}</small></td>
                  <td><span className={`app-badge seg-${m.segment}`}>{SEGMENTS[m.segment].label}</span></td>
                  <td className="num">{m.potential}</td>
                  <td className="num">{m.buzz ?? <span className="app-muted" title="Not in Google Trends' top cities">low</span>}</td>
                  <td className="num"><b>{m.opportunity}</b></td>
                  {igCities.length > 0 && <td className="num">{igShare.has(m.city) ? `${igShare.get(m.city)}%` : <span className="app-muted" title="Not in your top Instagram cities"><span aria-hidden>—</span><span className="sr-only">Not in your top Instagram cities</span></span>}</td>}
                  <td className="app-notes">{SEGMENTS[m.segment].action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mp-note">Potential: city market size × how much of it a {lang} film reaches (largest = 100). Buzz: Google Trends city interest (top city = 100). Opportunity rises with potential and falls with buzz.{igCities.length > 0
          ? ` Your Instagram: share of @${ig!.account.username}'s ${ig!.latest!.cityBasis === "engaged" ? "engaged audience" : "followers"} from each city.`
          : <> <a href={`/films/${id}/social`}>Connect the film&apos;s Instagram</a> to add your own audience by city.</>}</p>
      </section>

      <section className="mp-campaign" aria-labelledby="opt-h">
        <div className="mp-section-head">
          <h2 id="opt-h">Marketing budget optimizer</h2>
          <p>Where to spend and how much: by channel and by city, from the film&apos;s audience, the cities&apos; buzz and your own campaign results.</p>
        </div>
        <form method="get" className="app-form app-form-row">
          <label className="app-narrow"><span>Budget (₹ lakh)</span><input name="budget" type="number" min="1" max="10000" step="0.5" defaultValue={budget} required /></label>
          <label><span>Objective</span>
            <select name="objective" defaultValue={objective}>
              <option value="awareness">Awareness: reach new people</option>
              <option value="balanced">Balanced</option>
              <option value="conversion">Conversion: sell tickets</option>
            </select>
          </label>
          <fieldset>
            <legend>Target cities</legend>
            {markets.slice(0, 14).map((m) => (
              <label key={m.city} className="app-check">
                <input type="checkbox" name="city" value={m.city} defaultChecked={picked.includes(m.city)} />
                {m.city} <small>{m.segment === "grow" ? "low hype" : m.segment === "convert" ? "hot" : ""}</small>
              </label>
            ))}
          </fieldset>
          <button className="app-btn" type="submit">Optimise</button>
        </form>

        {alloc && (
          <>
            <div className="mp-spot-grid app-grid-2">
              <div className="mp-panel">
                <h3>By channel · {lakh(alloc.totalLakh)}</h3>
                <HBars format={lakh} rows={alloc.rows.map((r) => ({ label: r.label, value: r.lakh, note: `≈${num(r.reachK)}K reached` }))} />
              </div>
              <div className="mp-panel">
                <h3>By city</h3>
                <HBars format={lakh} rows={alloc.cityTotals.map((c) => ({ label: c.city, value: c.lakh, tone: c.segment === "grow" ? "red" : "ink", note: SEGMENTS[c.segment as keyof typeof SEGMENTS].label }))} />
                <p className="mp-note">Orange = low-hype growth city.</p>
              </div>
            </div>
            <div className="app-scroll" style={{ marginTop: 18 }}>
              <table className="app-table app-table-compact">
                <thead><tr><th scope="col">Channel</th>{chosen.map((c) => <th key={c.city} scope="col" className="num">{c.city}</th>)}<th scope="col" className="num">Total</th><th scope="col">Why</th></tr></thead>
                <tbody>
                  {alloc.rows.map((r) => (
                    <tr key={r.channel}>
                      <td>{r.label}</td>
                      {chosen.map((c) => <td key={c.city} className="num">{lakh(r.cities.find((x) => x.city === c.city)?.lakh ?? 0)}</td>)}
                      <td className="num"><b>{lakh(r.lakh)}</b></td>
                      <td className="app-notes">{r.why}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {alloc.notes.map((n) => <p key={n} className="mp-note">{n}</p>)}
            <ActionForm action={createFromAllocation} submit="Create these as draft campaigns" className="app-inline">
              <input type="hidden" name="filmId" value={id} />
              <input type="hidden" name="budgetLakh" value={budget} />
              <input type="hidden" name="objective" value={objective} />
              {picked.map((c) => <input key={c} type="hidden" name="cities" value={c} />)}
            </ActionForm>
            <p className="mp-note">Drafts get tracking links and appear in <Link href={`/films/${id}/campaigns`}>Campaigns</Link>. Nothing is booked or published until you approve it.</p>
          </>
        )}
      </section>

      <section className="mp-campaign" aria-labelledby="cpe-h">
        <div className="mp-section-head">
          <h2 id="cpe-h">Channel costs</h2>
          <p>Planning benchmarks next to what your own campaigns have cost per tracked click.</p>
        </div>
        <table className="app-table app-table-compact">
          <thead><tr><th scope="col">Channel</th><th scope="col" className="num">Benchmark per 1,000 reached</th><th scope="col" className="num">Your spend</th><th scope="col" className="num">Tracked clicks</th><th scope="col" className="num">Your cost per click</th></tr></thead>
          <tbody>
            {CHANNEL_KEYS.map((k) => {
              const p = perf.find((x) => x.channel === k);
              return (
                <tr key={k}>
                  <td>{CHANNELS[k].label}</td>
                  <td className="num">₹{CHANNELS[k].cpmRs}</td>
                  <td className="num">{p ? lakh(p.spentLakh) : "—"}</td>
                  <td className="num">{p ? num(p.outcomes) : "—"}</td>
                  <td className="num">{p && p.outcomes > 0 && p.spentLakh > 0 ? `₹${Math.round((p.spentLakh * 100000) / p.outcomes).toLocaleString("en-IN")}` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
