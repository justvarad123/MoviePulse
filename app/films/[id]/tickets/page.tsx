import { requireUser } from "@/lib/auth";
import { filmWithMarkets, getTicketData, otherOpeningPaces } from "@/lib/workspace";
import {
  advancePace, buzzVsBookings, byCity, cityTotalsFor, dailyActuals, latestPerShowDay, showAdvice, type StoredRow,
} from "@/lib/analytics/tickets";
import ActionForm from "@/components/app/ActionForm";
import { HBars, MultiLine } from "@/components/viz";
import { importTicketReport, deleteTicketImport } from "@/app/actions/tickets";
import { num } from "@/lib/format";
import { formatDay, istDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ticket sales — MoviePulse" };

const SOURCES = { bookmyshow: "BookMyShow", district: "District", exhibitor: "Cinema chain / exhibitor", other: "Other" } as const;

/** ₹ in lakh or crore, the way the trade reads it. */
const inr = (v: number | null | undefined) => {
  if (v == null || v === 0) return "—";
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
  return `₹${Math.round(v).toLocaleString("en-IN")}`;
};
const occ = (v: number | null) => (v == null ? "—" : `${Math.round(v)}%`);

export default async function TicketsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const [fm, data, others] = await Promise.all([filmWithMarkets(user.id, id), getTicketData(user.id, id), otherOpeningPaces(user.id, id)]);
  const film = fm!.film;
  const rows: StoredRow[] = data.rows.map((r) => ({ ...r, cinema: r.cinema ?? "" }));
  const today = istDay();
  const opening = film.releaseDate;

  // Before release: the latest advance snapshot for every show day on sale.
  const advance = latestPerShowDay(rows, { advanceOnly: true });
  const pace = opening ? advancePace(rows, opening) : [];
  const lastPace = pace.at(-1), prevPace = pace.at(-2);
  const advanceAll = advance.reduce((a, r) => ({ tickets: a.tickets + (r.tickets ?? 0), gross: a.gross + (r.grossInr ?? 0) }), { tickets: 0, gross: 0 });
  const advanceCities = byCity(advance);
  const gaps = buzzVsBookings(advanceCities, fm!.markets.map((m) => ({ city: m.city, buzz: m.buzz })));

  // Compare with the producer's other films at the same point before release.
  const comparisons = lastPace ? [...new Map(others.map((o) => [o.filmId, o])).keys()].map((fid) => {
    const mine = others.filter((o) => o.filmId === fid);
    const closest = mine.reduce((best, o) => (Math.abs(o.daysBefore - lastPace.daysBefore) < Math.abs(best.daysBefore - lastPace.daysBefore) ? o : best));
    return Math.abs(closest.daysBefore - lastPace.daysBefore) <= 1 ? closest : null;
  }).filter((x) => x != null) : [];

  // After release: totals per show day and cities on the latest day shown.
  const actual = dailyActuals(rows);
  const lastDay = actual.at(-1);
  const actualTotals = actual.reduce((a, d) => ({ tickets: a.tickets + d.tickets, gross: a.gross + d.gross }), { tickets: 0, gross: 0 });
  const occDays = actual.filter((d) => d.occupancyPct != null);
  const avgOcc = occDays.length ? occDays.reduce((a, d) => a + d.occupancyPct!, 0) / occDays.length : null;
  const best = actual.reduce<(typeof actual)[number] | null>((b, d) => (!b || d.tickets > b.tickets ? d : b), null);
  const lastDayCities = lastDay ? cityTotalsFor(rows, lastDay.day, { actualOnly: true }) : [];

  const hasData = rows.length > 0;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="tk-h">
        <div className="mp-section-head">
          <h2 id="tk-h">Ticket sales</h2>
          <p>Upload the daily sales reports you already get from BookMyShow, District or the cinema chains. MoviePulse reads advance bookings before release, and occupancy and drop-off after it. Your numbers stay private to you.</p>
        </div>

        <div className="fr-import">
          <h3>{hasData ? "Import another report" : "Import a report"}</h3>
          <ActionForm action={importTicketReport} submit="Import report" pendingText="Reading report…" className="app-form" reset>
            <input type="hidden" name="filmId" value={id} />
            <label><span>Report file (.csv or .xlsx)</span><input type="file" name="file" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required /></label>
            <div className="app-form-row">
              <label><span>From</span><select name="source" defaultValue="bookmyshow">{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label className="app-narrow"><span>Report taken on</span><input type="date" name="reportDay" defaultValue={today} max={today} required /></label>
              <label><span>Gross column is in</span><select name="unit" defaultValue="rupees"><option value="rupees">Rupees</option><option value="lakh">Lakh</option><option value="crore">Crore</option></select></label>
            </div>
          </ActionForm>
          <p className="mp-note">
            Needs columns for <b>show date</b>, <b>city</b>, and <b>tickets sold</b> or <b>occupancy %</b>. Cinema, screens, shows, capacity and gross are used when present. Common header names are recognised and dates can be in DD/MM/YYYY.{" "}
            <a href="/api/tickets/template">Download a template</a>.
          </p>
        </div>
      </section>

      {!hasData && (
        <section className="mp-campaign">
          <p className="app-empty">No reports yet. Before release, import the advance-booking report every day or two to see the pace. After release, import the daily report to track occupancy by city.</p>
        </section>
      )}

      {advance.length > 0 && (
        <section className="mp-campaign" aria-labelledby="adv-h">
          <div className="mp-section-head">
            <h2 id="adv-h">Before release: advance bookings</h2>
            <p>{lastPace ? `As of ${formatDay(lastPace.reportDay)}, ${lastPace.daysBefore} ${lastPace.daysBefore === 1 ? "day" : "days"} before release.` : "Shows on sale, from the latest report."}</p>
          </div>
          <div className="mp-kpis">
            <div className="mp-kpi"><span className="mp-kpi-label">Opening-day tickets</span><span className="mp-kpi-value">{num(lastPace?.tickets)}</span>
              <span className="mp-kpi-note">{lastPace && prevPace ? `${lastPace.tickets >= prevPace.tickets ? "+" : ""}${num(lastPace.tickets - prevPace.tickets)} since ${formatDay(prevPace.reportDay)}` : opening ? `For ${formatDay(opening)}` : "Release date not set"}</span></div>
            <div className="mp-kpi"><span className="mp-kpi-label">Opening-day occupancy</span><span className="mp-kpi-value">{occ(lastPace?.occupancyPct ?? null)}</span><span className="mp-kpi-note">{lastPace?.shows ? `${num(lastPace.shows)} shows` : "Of seats on sale"}</span></div>
            <div className="mp-kpi"><span className="mp-kpi-label">All days on sale</span><span className="mp-kpi-value">{num(advanceAll.tickets)}</span><span className="mp-kpi-note">{advanceAll.gross ? `${inr(advanceAll.gross)} gross` : "Tickets sold"}</span></div>
            <div className="mp-kpi"><span className="mp-kpi-label">Cities selling</span><span className="mp-kpi-value">{num(advanceCities.length)}</span><span className="mp-kpi-note">{advanceCities[0] ? `Top: ${advanceCities[0].city}` : ""}</span></div>
          </div>

          <div className="mp-spot-grid app-grid-2-1">
            <div className="mp-panel">
              <h3>Opening-day booking pace</h3>
              {pace.length >= 2
                ? <MultiLine label="Opening-day tickets sold, by report date" series={[{ name: "Opening-day tickets", strong: true, points: pace.map((p) => ({ day: p.reportDay, v: p.tickets })) }]} />
                : <p className="app-empty">Import the advance report again tomorrow to see the pace.</p>}
              {comparisons.length > 0 && (
                <p className="mp-note">At the same point ({lastPace!.daysBefore} days out), your other films had sold: {comparisons.map((c) => `${c!.title} ${num(c!.tickets)}`).join(", ")}.</p>
              )}
            </div>
            <div className="mp-panel">
              <h3>Advance tickets by city</h3>
              <HBars rows={advanceCities.slice(0, 8).map((c) => ({ label: c.city, value: c.tickets, note: occ(c.occupancyPct) }))} format={(v) => num(v)} />
            </div>
          </div>

          {gaps.length > 0 && (
            <>
              <h3 className="fr-subhead">Buzz vs bookings</h3>
              <p className="mp-note">Each city&apos;s share of buzz compared with its share of advance tickets. Where buzz runs ahead of bookings, interest isn&apos;t turning into tickets yet: push booking-link ads there, and check the film has enough shows.</p>
              <div className="app-scroll">
                <table className="app-table app-table-compact">
                  <thead><tr><th scope="col">City</th><th scope="col" className="num">Buzz</th><th scope="col" className="num">Share of buzz</th><th scope="col" className="num">Share of tickets</th><th scope="col">Signal</th></tr></thead>
                  <tbody>
                    {gaps.map((g) => (
                      <tr key={g.city}>
                        <td>{g.city}</td><td className="num">{g.buzz}</td><td className="num">{g.buzzShare}%</td><td className="num">{g.bookingShare}%</td>
                        <td><span className={`app-badge ${g.signal === "push" ? "is-red" : g.signal === "strong" ? "is-ink" : "is-muted"}`}>{g.signal === "push" ? "Push ads here" : g.signal === "strong" ? "Converting well" : "In line"}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {actual.length > 0 && (
        <section className="mp-campaign" aria-labelledby="act-h">
          <div className="mp-section-head">
            <h2 id="act-h">After release: tickets and occupancy</h2>
            <p>From reports taken on or after each show day. These figures cover only the channels in your reports, not all-India box office.</p>
          </div>
          <div className="mp-kpis">
            <div className="mp-kpi"><span className="mp-kpi-label">Tickets so far</span><span className="mp-kpi-value">{num(actualTotals.tickets)}</span><span className="mp-kpi-note">{actual.length} {actual.length === 1 ? "day" : "days"} reported</span></div>
            <div className="mp-kpi"><span className="mp-kpi-label">Gross so far</span><span className="mp-kpi-value">{inr(actualTotals.gross)}</span><span className="mp-kpi-note">In these reports</span></div>
            <div className="mp-kpi"><span className="mp-kpi-label">Average occupancy</span><span className="mp-kpi-value">{occ(avgOcc)}</span><span className="mp-kpi-note">{lastDay?.occupancyPct != null ? `${occ(lastDay.occupancyPct)} on ${formatDay(lastDay.day)}` : "Across days reported"}</span></div>
            <div className="mp-kpi"><span className="mp-kpi-label">Best day</span><span className="mp-kpi-value">{best ? formatDay(best.day) : "—"}</span><span className="mp-kpi-note">{best ? `${num(best.tickets)} tickets` : ""}</span></div>
          </div>

          <div className="mp-spot-grid app-grid-2-1">
            <div className="mp-panel">
              <h3>Tickets by day</h3>
              {actual.length >= 2
                ? <MultiLine label="Tickets sold by show day" series={[{ name: "Tickets", strong: true, points: actual.map((d) => ({ day: d.day, v: d.tickets })) }]} />
                : <p className="app-empty">The trend appears with a second day of data.</p>}
            </div>
            <div className="app-scroll">
              <table className="app-table app-table-compact">
                <thead><tr><th scope="col">Day</th><th scope="col" className="num">Tickets</th><th scope="col" className="num">Change</th><th scope="col" className="num">Occupancy</th></tr></thead>
                <tbody>
                  {actual.map((d) => (
                    <tr key={d.day}>
                      <td>{formatDay(d.day)}</td><td className="num">{num(d.tickets)}</td>
                      <td className={`num ${d.changePct != null && d.changePct < -40 ? "app-error" : ""}`}>{d.changePct == null ? "—" : `${d.changePct > 0 ? "+" : ""}${d.changePct}%`}</td>
                      <td className="num">{occ(d.occupancyPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {lastDayCities.length > 0 && (
            <>
              <h3 className="fr-subhead">Cities on {formatDay(lastDay!.day)}</h3>
              <div className="app-scroll">
                <table className="app-table app-table-compact">
                  <thead><tr><th scope="col">City</th><th scope="col" className="num">Cinemas</th><th scope="col" className="num">Shows</th><th scope="col" className="num">Tickets</th><th scope="col" className="num">Occupancy</th><th scope="col">Shows advice</th></tr></thead>
                  <tbody>
                    {lastDayCities.map((c) => {
                      const a = showAdvice(c.occupancyPct);
                      return (
                        <tr key={c.city}>
                          <td>{c.city}</td><td className="num">{c.cinemas || "—"}</td><td className="num">{num(c.shows || null)}</td><td className="num">{num(c.tickets)}</td><td className="num">{occ(c.occupancyPct)}</td>
                          <td><span className={`app-badge ${a.signal === "add" ? "is-ink" : a.signal === "cut" ? "is-red" : "is-muted"}`}>{a.signal === "add" ? "Add shows" : a.signal === "cut" ? "Cut / move shows" : "Hold"}</span><small>{a.reason}</small></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mp-note">City figures for days already shown also update the <a href={`/films/${id}/theatres`}>Theatres</a> page.</p>
            </>
          )}
        </section>
      )}

      {data.imports.length > 0 && (
        <section className="mp-campaign" aria-labelledby="imp-h">
          <div className="mp-section-head"><h2 id="imp-h">Imported reports</h2><p>Importing the same report again replaces its rows, so nothing is counted twice.</p></div>
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">File</th><th scope="col">From</th><th scope="col">Report date</th><th scope="col" className="num">Rows</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {data.imports.map((i) => (
                <tr key={i.id}>
                  <td className="app-notes">{i.fileName}</td><td>{SOURCES[i.source]}</td><td>{formatDay(i.reportDay)}</td>
                  <td className="num">{num(i.rows)}{i.skipped ? <small>{i.skipped} skipped</small> : null}</td>
                  <td><form action={deleteTicketImport}><input type="hidden" name="id" value={i.id} /><button className="mp-bracket app-linkbtn" aria-label={`Delete ${i.fileName}`}>Delete</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
