import { requireUser } from "@/lib/auth";
import { filmWithMarkets, getFunnelEntries, clicksByCity, clicksByDay, getCampaigns } from "@/lib/workspace";
import { funnel, biggestLeak, retargeting } from "@/lib/analytics/funnel";
import { normalizeCity, CITIES } from "@/lib/analytics/markets";
import ActionForm from "@/components/app/ActionForm";
import { FunnelBars, HBars } from "@/components/viz";
import PulseChart from "@/components/app/PulseChart";
import { saveFunnelEntry, deleteFunnelEntry } from "@/app/actions/workspace";
import { formatDay, istDay } from "@/lib/time";
import { num } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conversion — MoviePulse" };

const STAGES = { retention: "Watch-through at 75% (%)", visits: "Booking page visits", tickets: "Tickets sold" } as const;

export default async function FunnelPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const fm = (await filmWithMarkets(user.id, id))!;
  const entries = await getFunnelEntries(user.id, id);
  const byCityClicks = await clicksByCity(user.id, id);
  const byDay = await clicksByDay(user.id, id);
  const camps = await getCampaigns(user.id, id);
  const totalClicks = camps.reduce((a, c) => a + c.clicks, 0);
  const campaignBookings = camps.reduce((a, c) => a + c.bookings, 0);

  const sum = (stage: "visits" | "tickets") => {
    const all = entries.filter((e) => e.stage === stage && e.city === "");
    const src = all.length ? all : entries.filter((e) => e.stage === stage);
    return src.length ? src.reduce((a, e) => a + e.value, 0) : null;
  };
  const retention = [...entries].reverse().find((e) => e.stage === "retention" && e.city === "")?.value ?? null;
  const tickets = sum("tickets") ?? (campaignBookings > 0 ? campaignBookings : null);
  const l = fm.latest;
  const stages = funnel({
    views: l?.trailerViews ?? null,
    engaged: l?.trailerLikes != null ? l.trailerLikes + (l.trailerComments ?? 0) : null,
    avgViewPct: retention, clicks: totalClicks, pageVisits: sum("visits"), tickets,
  });
  const leak = biggestLeak(stages);

  // City conversion: tracked clicks by visitor city vs tickets entered per city.
  const cityRows = new Map<string, { city: string; clicks: number; tickets: number | null; buzz: number | null }>();
  for (const c of byCityClicks) {
    const city = c.city ? normalizeCity(c.city) : "Unknown";
    const r = cityRows.get(city) ?? { city, clicks: 0, tickets: null, buzz: null };
    r.clicks += c.n; cityRows.set(city, r);
  }
  for (const e of entries.filter((x) => x.stage === "tickets" && x.city)) {
    const r = cityRows.get(e.city) ?? { city: e.city, clicks: 0, tickets: 0, buzz: null };
    r.tickets = (r.tickets ?? 0) + e.value; cityRows.set(e.city, r);
  }
  for (const m of fm.markets) if (m.buzz != null) {
    const r = cityRows.get(m.city) ?? { city: m.city, clicks: 0, tickets: null, buzz: null };
    r.buzz = m.buzz; cityRows.set(m.city, r);
  }
  const cities = [...cityRows.values()].sort((a, b) => b.clicks - a.clicks || (b.buzz ?? 0) - (a.buzz ?? 0));
  const retarget = retargeting(cities.filter((c) => c.city !== "Unknown"));

  return (
    <>
      <section className="mp-campaign" aria-labelledby="f-h">
        <div className="mp-section-head">
          <h2 id="f-h">From trailer to ticket</h2>
          <p>Views and likes are the top of the funnel. This follows people down to booking wherever there is data: YouTube, MoviePulse tracked links, and reports you enter.</p>
        </div>
        <div className="mp-spot-grid app-grid-2-1">
          <div className="mp-panel">
            <h3>Funnel</h3>
            <FunnelBars stages={stages.map((s) => ({ label: s.label, value: s.value, rate: s.rateFromPrev, source: s.source }))} />
            <p className="mp-note">Red figure = share of the previous counted step. Bars use a square-root scale so small stages stay visible.</p>
          </div>
          <div className="mp-panel">
            <h3>Biggest drop-off</h3>
            {leak ? (
              <>
                <p className="mp-big">{leak.stage.label}</p>
                <p>Only {leak.stage.rateFromPrev! >= 0.01 ? `${(leak.stage.rateFromPrev! * 100).toFixed(1)}%` : `${(leak.stage.rateFromPrev! * 100).toFixed(2)}%`} make it to this step — below a healthy rate.</p>
                <p><b>{leak.fix}</b></p>
              </>
            ) : <p className="app-empty">Every counted step is at or above a healthy rate, or there isn&apos;t enough data yet.</p>}
            <h3 style={{ marginTop: 12 }}>Search interest</h3>
            <p><span className="mp-big">{l?.trendsIndex ?? "—"}</span> <span className="app-muted">Google Trends, 50 ≈ “box office”</span></p>
          </div>
        </div>
      </section>

      <section className="mp-campaign" aria-labelledby="aw-h">
        <div className="mp-section-head"><h2 id="aw-h">Awareness and intent over time</h2><p>Pulse tracks awareness; tracked clicks track intent to book.</p></div>
        <div className="mp-spot-grid app-grid-2">
          <div className="mp-panel">
            <h3>Pulse</h3>
            {fm.history.length > 1 ? <PulseChart points={fm.history.slice(-30).map((s) => ({ day: s.day, pulse: s.pulse }))} /> : <p className="app-empty">Builds up after a few daily refreshes.</p>}
          </div>
          <div className="mp-panel">
            <h3>Booking-link clicks by day</h3>
            {byDay.length ? <HBars format={num} rows={byDay.slice(-10).map((d) => ({ label: formatDay(d.day), value: d.n }))} /> : <p className="app-empty">No tracked clicks yet. Add booking links to campaigns.</p>}
          </div>
        </div>
      </section>

      <section className="mp-campaign" aria-labelledby="cc-h">
        <div className="mp-section-head"><h2 id="cc-h">City conversion</h2><p>Clicks come from the visitor&apos;s city on tracked links; tickets from city-level entries.</p></div>
        {retarget.length > 0 && (
          <div className="app-callout is-red">
            <h3>Retargeting</h3>
            <ul className="app-list">{retarget.map((r) => <li key={r.city}><b>{r.city}: {r.action}.</b> {r.why}</li>)}</ul>
          </div>
        )}
        {cities.length ? (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">City</th><th scope="col" className="num">Buzz</th><th scope="col" className="num">Clicks</th><th scope="col" className="num">Tickets</th><th scope="col" className="num">Click → ticket</th></tr></thead>
            <tbody>
              {cities.slice(0, 15).map((c) => (
                <tr key={c.city}><td>{c.city}</td><td className="num">{c.buzz ?? "—"}</td><td className="num">{num(c.clicks)}</td><td className="num">{c.tickets != null ? num(c.tickets) : "—"}</td>
                  <td className="num">{c.tickets != null && c.clicks > 0 ? `${Math.round((c.tickets / c.clicks) * 100)}%` : "—"}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="app-empty">No city data yet.</p>}
      </section>

      <section className="mp-campaign" aria-labelledby="fe-h">
        <div className="mp-section-head"><h2 id="fe-h">Add funnel data</h2><p>From YouTube Studio (audience retention) and ticketing or distributor reports. Leave city empty for all-India.</p></div>
        <details className="fr-add">
          <summary>+ Add funnel numbers</summary>
          <ActionForm action={saveFunnelEntry} submit="Save" reset>
            <input type="hidden" name="filmId" value={id} />
            <label className="app-narrow"><span>Day</span><input type="date" name="day" defaultValue={istDay()} required /></label>
            <label><span>What</span><select name="stage">{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label><span>City (optional)</span><input name="city" list="f-cities" /></label>
            <label className="app-narrow"><span>Value</span><input name="value" type="number" min="0" step="any" required /></label>
          </ActionForm>
        </details>
        <datalist id="f-cities">{CITIES.map((c) => <option key={c.city} value={c.city} />)}</datalist>
        {entries.length > 0 && (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Day</th><th scope="col">What</th><th scope="col">City</th><th scope="col" className="num">Value</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {[...entries].reverse().slice(0, 40).map((e) => (
                <tr key={e.id}><td>{formatDay(e.day)}</td><td>{STAGES[e.stage]}</td><td>{e.city || "All India"}</td><td className="num">{num(e.value)}</td>
                  <td><form action={deleteFunnelEntry}><input type="hidden" name="id" value={e.id} /><button className="mp-bracket app-linkbtn">Delete</button></form></td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
