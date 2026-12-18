import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { autopsyInputs, savedAutopsy, upcomingRisk } from "@/lib/autopsyData";
import { autopsy, BUCKETS, type Bucket } from "@/lib/analytics/autopsy";
import { PLAYBOOK } from "@/lib/analytics/pull";
import ActionForm from "@/components/app/ActionForm";
import { HBars } from "@/components/viz";
import { causeFeedback, recomputeAutopsy } from "@/app/actions/autopsy";
import { cr } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Box Office Autopsy — MoviePulse" };

const SOURCE = { yours: "trained on your films", shared: "trained on shared results", starting: "starting values" } as const;
const tacticName = (id?: string) => (id ? PLAYBOOK.find((t) => t.id === id)?.name : undefined);

export default async function AutopsyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const x = await autopsyInputs(user.id, id);
  if (!x) return <p className="app-empty">Film not found.</p>;

  if (!x.released) return <RiskView userId={user.id} filmId={id} />;

  if (!x.hasMoney || !x.input.box.length) {
    return (
      <section className="mp-campaign">
        <div className="mp-section-head"><h2>Box Office Autopsy</h2></div>
        <div className="app-callout">
          <h3>Two things are needed to explain the result</h3>
          <p>The autopsy compares what the film earned with what it cost, then traces the shortfall to its causes.</p>
          <ul>
            {!x.hasMoney && <li>The budget, on <Link href={`/films/${id}/money`}>Profit &amp; budget</Link>.</li>}
            {!x.input.box.length && <li>Daily box office collections, on the Overview tab.</li>}
          </ul>
        </div>
      </section>
    );
  }

  const a = autopsy(x.input, x.models.causeWeights);
  const saved = await savedAutopsy(user.id, id);
  const fb = saved?.feedback ?? {};
  const v = a.verdict;
  const still = v.projected;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="v-h">
        <div className="mp-section-head">
          <h2 id="v-h">Box Office Autopsy</h2>
          <p>What the film recovered against what it cost, where the shortfall came from, and what to do about each cause. {still ? "The film is still running, so the lifetime is projected from a normal run." : "The run is complete."}</p>
        </div>
        <div className="mp-kpis" aria-label="Verdict">
          <div className="mp-kpi">
            <span className="mp-kpi-label">Verdict</span>
            <span className={`mp-kpi-value ${a.isFlop ? "app-neg" : "app-pos"}`}>{v.label}</span>
            <span className="mp-kpi-note">{v.recoveryPct}% of the investment recovered{still ? " (projected)" : ""}</span>
          </div>
          <div className="mp-kpi">
            <span className="mp-kpi-label">{still ? "Projected lifetime gross" : "Lifetime gross"}</span>
            <span className="mp-kpi-value">{cr(v.lifetimeGrossCr)}</span>
            <span className="mp-kpi-note">Break-even needed {cr(v.grossNeededCr)} · {cr(v.grossSoFarCr)} over {v.daysInCinemas} days so far</span>
          </div>
          <div className="mp-kpi">
            <span className="mp-kpi-label">{v.profitCr < 0 ? "Loss" : "Profit"}</span>
            <span className={`mp-kpi-value ${v.profitCr < 0 ? "app-neg" : "app-pos"}`}>{cr(Math.abs(v.profitCr))}</span>
            <span className="mp-kpi-note">{cr(v.receiptsCr)} theatrical receipts + {cr(v.nonTheatricalCr)} from signed deals, against {cr(v.investmentCr)}</span>
          </div>
          <div className="mp-kpi">
            <span className="mp-kpi-label">Opening vs forecast</span>
            <span className="mp-kpi-value">{v.vsForecastPct != null ? `${v.vsForecastPct}%` : "—"}</span>
            <span className="mp-kpi-note">{v.openingCr != null ? `${cr(v.openingCr)} opening weekend · held ${v.multiple}× (normal ${x.expectedMultiple}×)` : "No opening weekend entered"}</span>
          </div>
        </div>
      </section>

      {a.split && (a.isFlop || a.causes.length > 0) && (
        <section className="mp-campaign" aria-labelledby="s-h">
          <div className="mp-section-head">
            <h2 id="s-h">Where the money went missing</h2>
            <p>Box office = opening weekend × how long it held. The gap to break-even splits into three parts, each with different causes.</p>
          </div>
          <div className="mp-spot-grid app-grid-2-1">
            <div className="mp-panel">
              <HBars format={(n) => `${n}%`} max={100} rows={(Object.keys(BUCKETS) as Bucket[]).map((b) => ({ label: BUCKETS[b].label, note: BUCKETS[b].meaning, value: a.split!.sharePct[b], tone: a.split!.sharePct[b] >= 40 ? "red" : "ink" }))} />
            </div>
            <div className="mp-panel">
              <h3>Loss by cause</h3>
              {a.causes.some((c) => c.lossSharePct > 0)
                ? <HBars format={(n) => cr(n)} rows={a.causes.filter((c) => c.lossCr > 0).slice(0, 6).map((c) => ({ label: c.label, value: c.lossCr, tone: "red" }))} />
                : <p className="app-empty">{a.isFlop ? "Not enough evidence to put a number on any cause yet." : "No loss to attribute."}</p>}
              {a.unexplained.map((u) => <p key={u.bucket} className="mp-note">{u.sharePct}% of the shortfall ({BUCKETS[u.bucket].label.toLowerCase()}) isn&apos;t explained by the data MoviePulse has.</p>)}
            </div>
          </div>
        </section>
      )}

      <section className="mp-campaign" aria-labelledby="c-h">
        <div className="mp-section-head">
          <h2 id="c-h">Causes and what to do</h2>
          <p>Ranked by how much of the loss each explains. Tell MoviePulse whether each cause was real: your answers train how future autopsies weigh them ({SOURCE[x.models.sources.cause_weights]} in use now).</p>
        </div>
        {a.causes.length === 0 ? <p className="app-empty">No cause stands out in the data.</p> : (
          <ol className="app-list">
            {a.causes.map((c) => (
              <li key={c.key} className="mp-panel" style={{ marginBottom: 14 }}>
                <h3>{c.label} <span className="app-badge is-muted">{BUCKETS[c.bucket].label}</span> <span className="app-badge">{c.confidence} confidence</span>{c.lossCr > 0 && <span className="app-badge is-ink">{cr(c.lossCr)} · {c.lossSharePct}% of the shortfall</span>}</h3>
                <ul className="app-notes">{c.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
                <div className="app-grid-2-1 mp-spot-grid">
                  {still || c.bucket === "economics" ? (
                    <div><h4>Now, for this film</h4><ul>{c.now.map((f) => <li key={f.text}>{f.text}{tacticName(f.tactic) && <small> Playbook: {tacticName(f.tactic)}</small>}</li>)}</ul></div>
                  ) : null}
                  <div><h4>Next film</h4><ul>{c.next.map((f) => <li key={f.text}>{f.text}{tacticName(f.tactic) && <small> Playbook: {tacticName(f.tactic)}</small>}</li>)}</ul></div>
                </div>
                <div className="app-filters" role="group" aria-label={`Was "${c.label}" a real cause?`}>
                  <span className="app-muted">Was this a real cause?</span>
                  {(["confirmed", "rejected"] as const).map((verdict) => (
                    <form key={verdict} action={causeFeedback}>
                      <input type="hidden" name="filmId" value={id} /><input type="hidden" name="key" value={c.key} />
                      <input type="hidden" name="verdict" value={fb[c.key] === verdict ? "clear" : verdict} />
                      <button className={`app-chip ${fb[c.key] === verdict ? "is-on" : ""}`} aria-pressed={fb[c.key] === verdict}>{verdict === "confirmed" ? "Yes" : "No"}</button>
                    </form>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        )}
        {a.missing.length > 0 && (
          <div className="app-callout">
            <h3>Add these to sharpen the autopsy</h3>
            <ul>{a.missing.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        )}
        <ActionForm action={recomputeAutopsy} submit="Save and update" pendingText="Updating…" className="app-inline">
          <input type="hidden" name="filmId" value={id} />
        </ActionForm>
        <p className="mp-note">{saved ? `Saved for training on ${saved.computedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}.` : "Not saved yet: it is saved automatically each night, or now with the button."} Normal run length: {x.expectedMultiple}× the opening ({SOURCE[x.models.sources.legs_multiple]}).</p>
      </section>
    </>
  );
}

/** Before release: the early warning, from the patterns that preceded past flops. */
async function RiskView({ userId, filmId }: { userId: string; filmId: number }) {
  const r = await upcomingRisk(userId, filmId);
  if (!r) return null;
  const { risk } = r;
  return (
    <section className="mp-campaign" aria-labelledby="r-h">
      <div className="mp-section-head">
        <h2 id="r-h">Flop-risk early warning</h2>
        <p>Before release, MoviePulse checks this film against the signals that came before past flops. After release, this tab becomes the full Box Office Autopsy.</p>
      </div>
      <div className="mp-kpis">
        <div className="mp-kpi">
          <span className="mp-kpi-label">Risk of not recovering the cost</span>
          <span className={`mp-kpi-value ${risk.band === "High" ? "app-neg" : ""}`}>{risk.band} · {Math.round(risk.probability * 100)}%</span>
          <span className="mp-kpi-note">{risk.known} of 7 signals available · {risk.confidence} confidence · {SOURCE[r.source]}</span>
        </div>
      </div>
      {!r.hasMoney && <p className="mp-note">Enter the budget on <Link href={`/films/${filmId}/money`}>Profit &amp; budget</Link> to include the budget and marketing signals.</p>}
      {risk.drivers.length > 0 ? (
        <div className="mp-panel">
          <h3>What is raising the risk</h3>
          <HBars format={(n) => `+${n}`} rows={risk.drivers.map((d) => ({ label: d.label, value: d.contribution, tone: "red" }))} />
          <p className="mp-note">Fix the biggest driver first: <Link href={`/films/${filmId}/growth`}>Growth engine</Link> for reach and cities, the <Link href={`/films/${filmId}/trailer`}>trailer</Link> tab for reaction, and the release planner for date clashes.</p>
        </div>
      ) : <p className="app-empty">No signal points to a flop right now.</p>}
    </section>
  );
}
