import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { filmWithMarkets, listAi, getCampaigns } from "@/lib/workspace";
import { reallocation } from "@/lib/analytics/optimizer";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import ActionForm from "@/components/app/ActionForm";
import { HBars } from "@/components/viz";
import { runAutopilot, approveAutopilot, type AutopilotPlan } from "@/app/actions/ai";
import { env } from "@/lib/env";
import { formatDay, istDay } from "@/lib/time";
import { lakh } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Autopilot — MoviePulse" };

export default async function AutopilotPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const fm = (await filmWithMarkets(user.id, id))!;
  const plans = await listAi(user.id, id, "autopilot", 6);
  const current = plans[0] ?? null;
  const plan = current?.content as unknown as AutopilotPlan | undefined;
  const camps = (await getCampaigns(user.id, id)).filter((c) => c.source === "autopilot");
  const realloc = reallocation(camps.map((c) => ({ id: c.id, name: c.name, channel: c.channel, city: c.city, spentLakh: c.spentLakh, outcomes: c.clicks })));
  const defaults = [...fm.markets.filter((m) => m.segment === "grow").slice(0, 3), ...fm.markets.filter((m) => m.segment === "convert").slice(0, 2)].map((m) => m.city);
  const lang = LANGUAGE_NAMES[fm.film.language] ?? fm.film.language;
  const today = istDay();

  return (
    <>
      <section className="mp-campaign" aria-labelledby="ap-h">
        <div className="mp-section-head">
          <h2 id="ap-h">Marketing autopilot</h2>
          <p>Give a goal and a budget. MoviePulse analyses the markets, allocates the budget, shortlists creators, builds a promotion calendar and drafts content briefs. Your team approves before anything is published or any money is spent.</p>
        </div>
        <ActionForm action={runAutopilot} submit="Build the plan" pendingText="Analysing markets and drafting… up to a minute" className="app-form" >
          <input type="hidden" name="filmId" value={id} />
          <label><span>Goal</span>
            <textarea name="goal" required maxLength={600} defaultValue={`We have a ${lang} film releasing ${fm.film.releaseDate ? `on ${formatDay(fm.film.releaseDate)}` : "soon"}. We want to improve awareness in ${defaults.slice(0, 3).join(", ") || "our key cities"} and turn it into first-weekend bookings.`} />
          </label>
          <div className="app-form-row" style={{ margin: 0 }}>
            <label className="app-narrow"><span>Budget (₹ lakh)</span><input name="budgetLakh" type="number" min="1" step="0.5" defaultValue={20} required /></label>
            <label><span>Objective</span><select name="objective" defaultValue="balanced"><option value="awareness">Awareness</option><option value="balanced">Balanced</option><option value="conversion">Ticket sales</option></select></label>
          </div>
          <fieldset>
            <legend>Cities</legend>
            {fm.markets.slice(0, 14).map((m) => (
              <label key={m.city} className="app-check"><input type="checkbox" name="cities" value={m.city} defaultChecked={defaults.includes(m.city)} />{m.city} <small>{m.segment === "grow" ? "low hype" : m.segment === "convert" ? "hot" : ""}</small></label>
            ))}
          </fieldset>
        </ActionForm>
        {!env.ANTHROPIC_API_KEY && <p className="app-muted">Without an Anthropic API key the plan is built without the written strategy and content briefs.</p>}
      </section>

      {plan && current && (
        <section className="mp-campaign" aria-labelledby="plan-h">
          <div className="mp-section-head">
            <h2 id="plan-h">Plan · {lakh(plan.budgetLakh)} · {plan.objective}</h2>
            <p>Built {current.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. {current.status === "approved" ? `Approved ${current.approvedAt?.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}.` : "Draft — not approved yet."}</p>
          </div>
          <p className="app-lead">“{plan.goal}”</p>

          {plan.strategy ? (
            <div className="app-callout"><h3>Strategy</h3><p style={{ whiteSpace: "pre-wrap" }}>{plan.strategy.summary}</p></div>
          ) : plan.strategyError ? <p className="app-notice">Written strategy unavailable: {plan.strategyError}</p> : null}

          <div className="mp-spot-grid app-grid-2">
            <div className="mp-panel">
              <h3>1 · Markets</h3>
              <table className="app-table app-table-compact">
                <tbody>{plan.segments.map((s) => <tr key={s.city}><td>{s.city}<small>{s.segment}</small></td><td className="num">{s.potential}<small>potential</small></td><td className="num">{s.buzz ?? "low"}<small>buzz</small></td></tr>)}</tbody>
              </table>
              {plan.strategy?.segments.map((s) => <p key={s.name}><b>{s.name}</b> ({s.cities.join(", ")}): {s.insight}</p>)}
            </div>
            <div className="mp-panel">
              <h3>2 · Budget</h3>
              <HBars format={lakh} rows={plan.allocation.rows.map((r) => ({ label: r.label, value: r.lakh, note: r.cities.map((c) => `${c.city} ${lakh(c.lakh)}`).join(" · ") }))} />
            </div>
          </div>

          <div className="mp-spot-grid app-grid-2" style={{ marginTop: 18 }}>
            <div className="mp-panel">
              <h3>3 · Creator shortlist</h3>
              {plan.shortlist.length ? (
                <ul className="app-list">{plan.shortlist.map((s) => <li key={s.id}><b>{s.name}</b> · fit {s.score} · {s.costLakh}<br /><span className="app-muted">{s.why.join(" · ")}</span>{s.flags.map((f) => <span key={f} className="app-neg" style={{ display: "block" }}>⚠ {f}</span>)}</li>)}</ul>
              ) : <p className="app-empty">No matching creators in the <Link href="/partners">directory</Link> yet.</p>}
            </div>
            <div className="mp-panel">
              <h3>4 · Content briefs</h3>
              {plan.strategy?.briefs.length ? (
                <ul className="app-list">{plan.strategy.briefs.map((b) => <li key={b.channel + b.format}><b>{b.channel} — {b.format}.</b> Hook: {b.hook} <span className="app-muted">{b.message}</span></li>)}</ul>
              ) : <p className="app-empty">Needs the written strategy.</p>}
              {plan.strategy?.risks.length ? <><h3>Risks</h3><ul className="app-list">{plan.strategy.risks.map((r) => <li key={r}>{r}</li>)}</ul></> : null}
            </div>
          </div>

          {plan.timeline.length > 0 && (
            <div className="mp-panel" style={{ marginTop: 18 }}>
              <h3>5 · Promotion calendar</h3>
              <ol className="app-timeline">
                {plan.timeline.map((t) => (
                  <li key={t.offset} className={t.day < today ? "is-past" : ""}>
                    <b>{t.offset === 0 ? "Release" : t.offset < 0 ? `T${t.offset}` : `T+${t.offset}`}</b><span>{formatDay(t.day)}</span><span><b>{t.title}.</b> {t.detail}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="app-callout" style={{ marginTop: 18 }}>
            <h3>6 · Approve and track</h3>
            {current.status === "draft" ? (
              <form action={approveAutopilot} className="app-inline">
                <input type="hidden" name="planId" value={current.id} />
                <button className="app-btn">Approve plan</button>
                <span className="app-muted">Creates {plan.allocation.rows.reduce((a, r) => a + r.cities.length, 0)} campaigns with tracking links. You still book media and publish content yourselves.</span>
              </form>
            ) : (
              <>
                <p>{camps.length} autopilot campaigns are in <Link href={`/films/${id}/campaigns`}>Campaigns</Link>. Log spend and results there; recommendations update here.</p>
                {realloc.moves.length ? (
                  <ul className="app-list">{realloc.moves.map((m) => <li key={m.from + m.to}>Move about <b>{lakh(m.lakh)}</b> from <b>{m.from}</b> to <b>{m.to}</b>. {m.reason}</li>)}</ul>
                ) : <p className="app-muted">Budget-change recommendations appear once at least three campaigns have spend and tracked clicks.</p>}
              </>
            )}
          </div>
        </section>
      )}

      {plans.length > 1 && (
        <section className="mp-campaign" aria-labelledby="prev-h">
          <div className="mp-section-head"><h2 id="prev-h">Earlier plans</h2></div>
          <ul className="app-list">{plans.slice(1).map((p) => { const c = p.content as unknown as AutopilotPlan; return <li key={p.id}>{p.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })} · {lakh(c.budgetLakh)} · {c.cities.join(", ")} · {p.status}</li>; })}</ul>
        </section>
      )}
    </>
  );
}
