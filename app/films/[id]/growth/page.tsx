import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { growthInputs } from "@/lib/growthData";
import { BENCHMARKS, COS_LABELS, COS_WEIGHTS, GAP_LABEL, SEGMENT_INFO, type GapStatus } from "@/lib/analytics/cage";
import { DIAGNOSES } from "@/lib/analytics/pull";
import { CITIES } from "@/lib/analytics/markets";
import ActionForm from "@/components/app/ActionForm";
import { addTest, decideTest, proposeTest } from "@/app/actions/growth";
import { formatDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Growth engine — MoviePulse" };

const num = (v: number) => v.toLocaleString("en-IN");
const lakh = (v: number) => `₹${v % 1 ? v.toFixed(1) : v}L`;
const GAP_TONE: Record<GapStatus, string> = { engaged: "is-ink", low_awareness: "is-red", low_engagement: "is-red", not_measured: "is-muted" };
const VERDICT: Record<string, { label: string; tone: string }> = {
  worked: { label: "Worked", tone: "is-ink" }, no_effect: { label: "No clear effect", tone: "is-muted" }, hurt: { label: "Fell behind", tone: "is-red" },
  too_early: { label: "Measuring", tone: "is-muted" }, no_data: { label: "Waiting for data", tone: "is-muted" },
};
const chan = (c: string) => (c in BENCHMARKS ? BENCHMARKS[c as keyof typeof BENCHMARKS].label : c);

export default async function GrowthPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const g = await growthInputs(user.id, id);
  if (!g) return null;
  const { strategy, cities, options, next, tests, testLearning } = g;
  const pending = tests.filter((t) => t.status === "pending");
  const keyOf = (o: (typeof options)[number]) => `${o.tactic.id}|${o.city}|${o.segment}`;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="gs-h">
        <div className="mp-section-head">
          <h2 id="gs-h">Growth strategy</h2>
          <p>Where to create demand, who to target, what to run, and how we&apos;ll know it worked. Estimates show ranges and their assumptions; nothing runs or spends until you approve it.</p>
        </div>
        {strategy ? (
          <div className="fr-strategy">
            <div className="fr-stat"><small>Priority city</small><b>{strategy.lead.d.city}</b><span className="app-badge is-red">{strategy.lead.cos.band} opportunity · {strategy.lead.cos.score}</span></div>
            <div className="fr-stat"><small>Main audience gap</small><b>{SEGMENT_INFO[strategy.top.segment].label}</b><span className="app-badge is-muted">{GAP_LABEL[strategy.lead.gaps.find((x) => x.segment === strategy.top.segment)?.status ?? "not_measured"]}</span></div>
            <div className="fr-stat"><small>Diagnosis</small><b>{DIAGNOSES[strategy.lead.d.diagnosis].label}</b><span className={`fr-conf is-${strategy.lead.d.confidence}`}>{strategy.lead.d.confidence} confidence</span></div>
            <div className="fr-stat"><small>Suggested test</small><b>{lakh(strategy.top.spendLakh)}</b><span className="meta">{strategy.top.tactic.name}{strategy.control ? ` · control: ${strategy.control.city}` : ""}</span></div>
            <p className="fr-strategy-why">{strategy.lead.cos.why.join(". ")}{strategy.lead.cos.why.length ? ". " : ""}{DIAGNOSES[strategy.lead.d.diagnosis].meaning} Start with a small controlled test; increase spending only if it moves {strategy.top.metric.toLowerCase()}.</p>
          </div>
        ) : <p className="app-empty">No city has room to grow right now: interest is already high or audiences aren&apos;t responding. Check <Link href={`/films/${id}/playbook`}>Low-hype cities</Link>.</p>}
      </section>

      {pending.length > 0 && (
        <section className="mp-campaign fr-approve" aria-labelledby="ap-h">
          <h2 id="ap-h">Waiting for your approval</h2>
          {pending.map((t) => (
            <article key={t.id} className="fr-approve-item">
              <p><b>{t.name}</b> · {lakh(t.budgetLakh)} · {formatDay(t.startDay)} → {formatDay(t.endDay)}</p>
              <p className="meta">Test {t.testCity} against {t.controlCity} on {t.metric === "buzz" ? "search buzz" : "bookings"}. {t.hypothesis}{t.predictedTickets ? ` Expected ${num(t.predictedTickets.low)}–${num(t.predictedTickets.high)} extra tickets.` : ""}</p>
              <div className="app-inline">
                <ActionForm action={decideTest} submit="Approve test" pendingText="Approving…" className="app-inline">
                  <input type="hidden" name="filmId" value={id} /><input type="hidden" name="id" value={t.id} /><input type="hidden" name="decision" value="approve" />
                </ActionForm>
                <ActionForm action={decideTest} submit="Don't run it" pendingText="…" className="app-inline" buttonClass="app-btn app-btn-ghost">
                  <input type="hidden" name="filmId" value={id} /><input type="hidden" name="id" value={t.id} /><input type="hidden" name="decision" value="stop" />
                </ActionForm>
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="mp-campaign" aria-labelledby="opt-h">
        <div className="mp-section-head">
          <h2 id="opt-h">Campaign options, ranked by expected return</h2>
          <p>Each option targets one audience gap in one city. Tickets are <b>extra</b> tickets the campaign is expected to cause, as a range; value is what those tickets are worth to you after GST and the exhibitor and distributor shares (₹{Math.round(g.contributionPerTicket)} a ticket).</p>
        </div>
        {options.length === 0 ? <p className="app-empty">No options yet: add a release date and city signals.</p> : (
          <ol className="fr-options">
            {options.slice(0, 8).map((o) => (
              <li key={keyOf(o)} className="fr-option">
                <header>
                  <div>
                    <h3>{o.tactic.name} · {o.city}</h3>
                    <span className="app-badge is-muted">{o.objective}</span> <span className="meta">{SEGMENT_INFO[o.segment].label} · {chan(o.tactic.channel)} · {o.confidence} confidence</span>
                  </div>
                  <div className="fr-pull" aria-label={`Returns ₹${o.impact.returnPerRupee} per rupee`}><b>{o.impact.returnPerRupee}×</b><small>back per ₹1</small></div>
                </header>
                <dl className="fr-dl">
                  <div><dt>Problem</dt><dd>{o.problem}</dd></div>
                  <div><dt>Why this</dt><dd>{o.why}</dd></div>
                  <div><dt>Spend</dt><dd>{lakh(o.spendLakh)} (the minimum that works)</dd></div>
                  <div><dt>Expected</dt><dd>{num(o.impact.tickets.low)}–{num(o.impact.tickets.high)} extra tickets · reach ~{num(o.impact.reach)} people · worth {lakh(o.impact.valueLakh.low)}–{lakh(o.impact.valueLakh.high)} to you</dd></div>
                  <div><dt>Success metric</dt><dd>{o.metric}</dd></div>
                  <div><dt>How we&apos;ll know</dt><dd>{o.measure}</dd></div>
                </dl>
                <details><summary>Assumptions</summary><ul>{o.impact.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></details>
                <ActionForm action={proposeTest} submit="Set up as a test" pendingText="Setting up…" className="app-inline" buttonClass="app-btn app-btn-ghost">
                  <input type="hidden" name="filmId" value={id} /><input type="hidden" name="option" value={keyOf(o)} />
                </ActionForm>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="mp-campaign" aria-labelledby="nr-h">
        <div className="mp-section-head">
          <h2 id="nr-h">Where would the next ₹50,000 go?</h2>
          <p>Given what you&apos;ve already planned, the extra tickets each option would add for another ₹50,000. Money already in a channel earns less from the next rupee, because the same people start seeing it twice.</p>
        </div>
        {next.length ? (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Option</th><th scope="col" className="num">Planned</th><th scope="col" className="num">Extra tickets</th><th scope="col" className="num">Worth</th><th scope="col" className="num">Back per ₹1</th></tr></thead>
              <tbody>{next.slice(0, 6).map((n, i) => (
                <tr key={n.key}><td>{i === 0 ? <b>{n.key}</b> : n.key}</td><td className="num">{n.plannedLakh ? lakh(n.plannedLakh) : "—"}</td><td className="num">{num(n.extraTickets)}</td><td className="num">₹{num(Math.round(n.extraValueLakh * 100_000))}</td><td className="num">{n.returnPerRupee}×</td></tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="app-empty">Nothing to compare yet.</p>}
      </section>

      <section className="mp-campaign" aria-labelledby="cos-h">
        <div className="mp-section-head">
          <h2 id="cos-h">City Opportunity Score</h2>
          <p>Low buzz is not the same as opportunity. Each city is scored on five parts ({(Object.keys(COS_WEIGHTS) as (keyof typeof COS_WEIGHTS)[]).map((k) => `${COS_LABELS[k].toLowerCase()} ${Math.round(COS_WEIGHTS[k] * 100)}%`).join(", ")}), then held back by anything that stops marketing turning into tickets: too few shows, competing releases or a weak reception.</p>
        </div>
        <div className="app-scroll">
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">City</th><th scope="col" className="num">Score</th>{(Object.keys(COS_LABELS) as (keyof typeof COS_LABELS)[]).map((k) => <th key={k} scope="col" className="num" title={COS_LABELS[k]}>{COS_LABELS[k]}</th>)}<th scope="col">Held back by</th></tr></thead>
            <tbody>{cities.slice(0, 12).map((c) => (
              <tr key={c.d.city}>
                <td>{c.d.city}<small>{DIAGNOSES[c.d.diagnosis].label}</small></td>
                <td className="num"><b>{c.cos.score}</b><small>{c.cos.band}</small></td>
                {(Object.keys(COS_LABELS) as (keyof typeof COS_LABELS)[]).map((k) => <td key={k} className="num">{c.cos.parts[k]}</td>)}
                <td className="app-notes">{c.cos.constraints.join("; ") || "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section className="mp-campaign" aria-labelledby="gap-h">
        <div className="mp-section-head">
          <h2 id="gap-h">Which audience isn&apos;t responding</h2>
          <p>Each audience is read from the signal that best stands in for it: Instagram skews young, search reaches everyone, Wikipedia views track the local-language audience, and occupancy tracks the mass audience. Where there&apos;s no signal yet, it says so.</p>
        </div>
        <div className="fr-citygrid">
          {cities.filter((c) => c.d.diagnosis !== "momentum" && c.d.diagnosis !== "weak_reception").slice(0, 4).map((c) => (
            <article key={c.d.city} className="fr-citycard" aria-labelledby={`gap-${c.d.city}`}>
              <h3 id={`gap-${c.d.city}`}>{c.d.city}</h3>
              <ul className="fr-gaps">{c.gaps.map((x) => (
                <li key={x.segment}>
                  <span><b>{SEGMENT_INFO[x.segment].label}</b><small>{x.evidence}</small></span>
                  <span className={`app-badge ${GAP_TONE[x.status]}`}>{GAP_LABEL[x.status]}</span>
                </li>
              ))}</ul>
            </article>
          ))}
        </div>
      </section>

      <section className="mp-campaign" aria-labelledby="t-h">
        <div className="mp-section-head">
          <h2 id="t-h">Tests: did it actually work?</h2>
          <p>A rise in buzz after a campaign doesn&apos;t prove the campaign caused it: a trailer drop or a rival release can do the same. So each campaign runs against a similar control city where nothing runs, and we compare how much each moved from the 14 days before.</p>
        </div>
        {tests.filter((t) => t.status !== "pending").length ? (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Test</th><th scope="col">Cities</th><th scope="col">Dates</th><th scope="col">Result</th></tr></thead>
              <tbody>{tests.filter((t) => t.status !== "pending").map((t) => {
                const v = t.status === "stopped" ? { label: "Stopped", tone: "is-muted" } : VERDICT[t.result?.verdict ?? "no_data"];
                return (
                  <tr key={t.id}>
                    <td>{t.name}<small>{chan(t.channel)} · {lakh(t.budgetLakh)}</small></td>
                    <td>{t.testCity} vs {t.controlCity}<small>{t.metric === "buzz" ? "Search buzz" : "Bookings"}</small></td>
                    <td>{formatDay(t.startDay)} → {formatDay(t.endDay)}</td>
                    <td className="app-notes"><span className={`app-badge ${v.tone}`}>{v.label}</span>{t.result && t.status !== "stopped" ? <small>{t.result.explain}{t.result.liftPct != null && t.result.verdict === "worked" ? ` (+${t.result.liftPct}%)` : ""}</small> : null}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        ) : <p className="app-empty">No tests running yet. Set one up from an option above, or add one you&apos;re running yourself.</p>}
        {testLearning.size > 0 && (
          <p className="mp-note">What your tests say so far: {[...testLearning.values()].map((l) => `${chan(l.channel)} worked in ${l.wins} of ${l.tests}`).join("; ")}.</p>
        )}
        <details className="fr-add">
          <summary>Add a test you&apos;re running yourself</summary>
          <ActionForm action={addTest} submit="Add test" pendingText="Adding…" reset>
            <input type="hidden" name="filmId" value={id} />
            <label><span>Name</span><input name="name" required maxLength={120} placeholder="Pune college drive" /></label>
            <label><span>Channel</span><select name="channel">{Object.entries(BENCHMARKS).filter(([k]) => k !== "distribution").map(([k, b]) => <option key={k} value={k}>{b.label}</option>)}</select></label>
            <label><span>Test city</span><select name="testCity">{CITIES.map((c) => <option key={c.city}>{c.city}</option>)}</select></label>
            <label><span>Control city</span><select name="controlCity" defaultValue={CITIES[1].city}>{CITIES.map((c) => <option key={c.city}>{c.city}</option>)}</select></label>
            <label><span>Measure</span><select name="metric"><option value="buzz">Search buzz</option><option value="bookings">Bookings</option></select></label>
            <label className="app-narrow"><span>Budget (₹ lakh)</span><input type="number" name="budgetLakh" min={0} step={0.5} defaultValue={1} /></label>
            <label><span>Start</span><input type="date" name="startDay" required defaultValue={g.today} /></label>
            <label><span>End</span><input type="date" name="endDay" required /></label>
          </ActionForm>
        </details>
      </section>

      <p className="mp-note">MoviePulse improves decisions and marketing efficiency; it can&apos;t guarantee a hit. It only recommends genuine promotion: no fake reviews, bots or bought engagement.</p>
    </>
  );
}
