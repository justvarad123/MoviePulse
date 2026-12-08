import { requireUser } from "@/lib/auth";
import { filmWithMarkets, getTheatreStats } from "@/lib/workspace";
import { screenSignals, CITIES } from "@/lib/analytics/markets";
import ActionForm from "@/components/app/ActionForm";
import { HBars } from "@/components/viz";
import { saveTheatreStat, deleteTheatreStat } from "@/app/actions/workspace";
import { formatDay, istDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Theatres — MoviePulse" };

const SLOTS = { all: "Whole day", morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" } as const;

export default async function TheatresPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const fm = (await filmWithMarkets(user.id, id))!;
  const stats = await getTheatreStats(user.id, id);

  // Latest whole-day entry per city.
  const latest = new Map<string, (typeof stats)[number]>();
  for (const s of stats) if (s.slot === "all" && !latest.has(s.city)) latest.set(s.city, s);
  const signals = screenSignals([...latest.values()], fm.markets).sort((a, b) => (a.signal === "add" ? -1 : 0) - (b.signal === "add" ? -1 : 0));

  // Show-timing performance: average occupancy by slot across entries.
  const bySlot = new Map<string, number[]>();
  for (const s of stats) if (s.slot !== "all") bySlot.set(s.slot, [...(bySlot.get(s.slot) ?? []), s.occupancyPct]);
  const slotRows = (["morning", "afternoon", "evening", "night"] as const).filter((k) => bySlot.has(k)).map((k) => {
    const v = bySlot.get(k)!;
    return { label: SLOTS[k], value: Math.round(v.reduce((a, b) => a + b, 0) / v.length) };
  });

  // Interest with no shows recorded: possible distribution gaps.
  const gaps = fm.markets.filter((m) => (m.buzz ?? 0) >= 50 && !latest.has(m.city)).slice(0, 5);

  return (
    <>
      <section className="mp-campaign" aria-labelledby="th-h">
        <div className="mp-section-head">
          <h2 id="th-h">Screens vs demand</h2>
          <p>Marketing can&apos;t sell tickets where the film isn&apos;t showing. Enter screens, shows and occupancy from distributor or exhibitor reports; MoviePulse compares them with interest in each city.</p>
        </div>

        {gaps.length > 0 && (
          <div className="app-callout is-red">
            <h3>Possible distribution opportunity</h3>
            <p>Strong search interest but no shows recorded in {gaps.map((g) => `${g.city} (${g.buzz})`).join(", ")}. Check screen coverage with the distributor.</p>
          </div>
        )}

        {signals.length > 0 ? (
          <div className="mp-spot-grid app-grid-2-1">
            <div className="app-scroll">
              <table className="app-table app-table-compact">
                <thead><tr><th scope="col">City</th><th scope="col" className="num">Screens</th><th scope="col" className="num">Shows</th><th scope="col" className="num">Occupancy</th><th scope="col" className="num">Demand</th><th scope="col">Signal</th></tr></thead>
                <tbody>
                  {signals.map((s) => (
                    <tr key={s.city}>
                      <td>{s.city}<small>{formatDay(s.day)}</small></td>
                      <td className="num">{s.screens}</td>
                      <td className="num">{s.shows}</td>
                      <td className="num">{s.occupancyPct}%</td>
                      <td className="num">{s.demand}</td>
                      <td><span className={`app-badge ${s.signal === "add" ? "is-ink" : s.signal === "cut" ? "is-red" : "is-muted"}`}>{s.signal === "add" ? "Add shows" : s.signal === "cut" ? "Cut / move shows" : "Hold"}</span><small>{s.reason}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mp-panel">
              <h3>Occupancy by city</h3>
              <HBars max={100} format={(v) => `${v}%`} rows={signals.map((s) => ({ label: s.city, value: s.occupancyPct, tone: s.signal === "cut" ? "red" : "ink" }))} />
              {slotRows.length > 0 && (
                <>
                  <h3 style={{ marginTop: 12 }}>Show timing</h3>
                  <HBars max={100} format={(v) => `${v}%`} rows={slotRows} />
                </>
              )}
            </div>
          </div>
        ) : <p className="app-empty">No theatre data yet. Add a city below once bookings open.</p>}

        <details className="fr-add">
          <summary>+ Add city numbers</summary>
          <ActionForm action={saveTheatreStat} submit="Save city" reset>
            <input type="hidden" name="filmId" value={id} />
            <label className="app-narrow"><span>Day</span><input type="date" name="day" defaultValue={istDay()} required /></label>
            <label><span>City</span><input name="city" list="city-list" required placeholder="Pune" /></label>
            <label><span>Slot</span><select name="slot">{Object.entries(SLOTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="app-narrow"><span>Screens</span><input name="screens" type="number" min="0" required /></label>
            <label className="app-narrow"><span>Shows</span><input name="shows" type="number" min="0" required /></label>
            <label className="app-narrow"><span>Occupancy %</span><input name="occupancyPct" type="number" min="0" max="100" step="0.1" required /></label>
          </ActionForm>
        </details>
        <datalist id="city-list">{CITIES.map((c) => <option key={c.city} value={c.city} />)}</datalist>
        <p className="mp-note">Live screen and occupancy feeds need ticketing or exhibitor data partnerships; until then this works from the daily reports your distributor already shares.</p>
      </section>

      {stats.length > 0 && (
        <section className="mp-campaign" aria-labelledby="thlog-h">
          <div className="mp-section-head"><h2 id="thlog-h">All entries</h2></div>
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Day</th><th scope="col">City</th><th scope="col">Slot</th><th scope="col" className="num">Screens</th><th scope="col" className="num">Shows</th><th scope="col" className="num">Occupancy</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {stats.slice(0, 60).map((s) => (
                <tr key={s.id}>
                  <td>{formatDay(s.day)}</td><td>{s.city}</td><td>{SLOTS[s.slot]}</td>
                  <td className="num">{s.screens}</td><td className="num">{s.shows}</td><td className="num">{s.occupancyPct}%</td>
                  <td><form action={deleteTheatreStat}><input type="hidden" name="id" value={s.id} /><button className="mp-bracket app-linkbtn">Delete</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
