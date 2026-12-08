import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { pullInputs, latestCityBriefs } from "@/lib/pullData";
import { buildPlan, DIAGNOSES, scoreTactics, type Diagnosis } from "@/lib/analytics/pull";
import { CHANNELS } from "@/lib/analytics/optimizer";
import ActionForm from "@/components/app/ActionForm";
import { addPlanToCampaigns, generateCityBrief } from "@/app/actions/playbook";
import { formatDay } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata = { title: "Low-hype cities — MoviePulse" };

const TONE: Record<Diagnosis, string> = {
  unaware: "is-red", language_gap: "is-red", fading: "is-red", not_converting: "is-red", short_on_shows: "is-ink",
  word_of_mouth: "is-red", weak_reception: "is-muted", momentum: "is-ink",
};
const channelLabel = (k: string) => (k in CHANNELS ? CHANNELS[k as keyof typeof CHANNELS].label : "Distribution");
const lakh = (v: number) => `₹${v % 1 ? v.toFixed(1) : v}L`;
const range = ([a, b]: [number, number]) => (a === 0 && b === 0 ? "No media cost" : `₹${a}–${b}L`);

export default async function PlaybookPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ budget?: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const sp = await searchParams;
  const budget = Math.min(5000, Math.max(1, Number(sp.budget) || 25));
  const [inputs, briefs] = await Promise.all([pullInputs(user.id, id), latestCityBriefs(user.id, id)]);
  if (!inputs) return null;
  const { diagnosed, context, learned, sources } = inputs;

  const low = diagnosed.filter((c) => c.diagnosis !== "momentum" && c.diagnosis !== "weak_reception" && c.pullScore >= 10).slice(0, 6);
  const hot = diagnosed.filter((c) => c.diagnosis === "momentum").map((c) => c.city);
  const stop = diagnosed.filter((c) => c.diagnosis === "weak_reception").map((c) => c.city);
  const plan = buildPlan({ budgetLakh: budget, cities: low, film: context, learned });

  const SIGNALS: [keyof typeof sources, string, string | null][] = [
    ["trends", "Search buzz", null], ["trendHistory", "Buzz trend", null], ["wikipedia", "Language momentum", null],
    ["instagram", "Your Instagram", `/films/${id}/social`], ["campaigns", "Campaign results", `/films/${id}/campaigns`],
    ["tickets", "Advance bookings", `/films/${id}/tickets`], ["theatres", "Shows & occupancy", `/films/${id}/theatres`],
  ];
  const on = SIGNALS.filter(([k]) => sources[k]).length;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="pb-h">
        <div className="mp-section-head">
          <h2 id="pb-h">Pull audiences in low-hype cities</h2>
          <p>MoviePulse reads every signal it has for each city, works out <b>why</b> the city is cold, and recommends the tactics most likely to fix that problem for this film, at this point before release.</p>
        </div>
        <ul className="fr-signals" aria-label="Signals used">
          {SIGNALS.map(([k, label, href]) => (
            <li key={k} className={sources[k] ? "is-on" : ""}>
              {sources[k] ? "✓ " : ""}{label}{!sources[k] && href ? <> · <Link href={href}>add</Link></> : null}
            </li>
          ))}
        </ul>
        <p className="mp-note">{on} of {SIGNALS.length} signals in use. Each one you add sharpens the diagnosis and moves cities from low to high confidence.</p>
      </section>

      {stop.length > 0 && (
        <p className="app-notice is-warn" role="status">Audiences aren&apos;t responding in {stop.join(", ")}. Stop spending there and move the money to the cities below.</p>
      )}

      <section aria-label="City diagnoses" className="fr-citygrid">
        {low.length === 0 && <p className="app-empty">No low-hype cities with room to grow right now.</p>}
        {low.map((c) => {
          const tactics = scoreTactics(c, context, learned).slice(0, 3);
          const brief = briefs.get(c.city);
          return (
            <article key={c.city} className="fr-citycard" aria-labelledby={`city-${c.city}`}>
              <header>
                <div>
                  <h3 id={`city-${c.city}`}>{c.city}</h3>
                  <span className={`app-badge ${TONE[c.diagnosis]}`}>{DIAGNOSES[c.diagnosis].label}</span>
                  <span className={`fr-conf is-${c.confidence}`}>{c.confidence} confidence</span>
                </div>
                <div className="fr-pull" aria-label={`Pull score ${c.pullScore} of 100`}><b>{c.pullScore}</b><small>Pull score</small></div>
              </header>
              <p className="fr-meaning">{DIAGNOSES[c.diagnosis].meaning}</p>
              <ul className="fr-evidence">{c.evidence.slice(0, 4).map((e) => <li key={e}>{e}</li>)}</ul>
              <h4>What to do</h4>
              <ol className="fr-tactics">
                {tactics.map((t) => (
                  <li key={t.tactic.id}>
                    <b>{t.tactic.name}</b>
                    <span className="meta">{range(t.costLakh)} · {t.tactic.leadDays ? `start ${t.tactic.leadDays}+ days before release` : "any time"} · {channelLabel(t.tactic.channel)}</span>
                    <span>{t.tactic.how}</span>
                    {t.reasons.length > 0 && <span className="why">{t.reasons.join(" · ")}</span>}
                  </li>
                ))}
              </ol>
              {brief ? (
                <div className="fr-brief">
                  <h4>City brief</h4>
                  <p>{brief.angle}</p>
                  <ul>{brief.hooks.map((h) => <li key={h.line}><q>{h.line}</q> <span className="meta">{h.language} · {h.where}</span></li>)}</ul>
                  <p><b>Creators:</b> {brief.creatorBrief}</p>
                  <p><b>Offer:</b> {brief.offer}</p>
                  {brief.avoid.length > 0 && <p><b>Avoid:</b> {brief.avoid.join("; ")}</p>}
                </div>
              ) : null}
              <ActionForm action={generateCityBrief} submit={brief ? "Rewrite the city brief" : "Write the city brief"} pendingText="Writing…" className="app-inline" buttonClass="app-btn app-btn-ghost">
                <input type="hidden" name="filmId" value={id} />
                <input type="hidden" name="city" value={c.city} />
              </ActionForm>
            </article>
          );
        })}
      </section>

      {hot.length > 0 && <p className="mp-note">Already hot, not part of this plan: {hot.join(", ")}. Keep them fed with booking reminders from <Link href={`/films/${id}/markets`}>Cities &amp; budget</Link>.</p>}

      <section className="mp-campaign" aria-labelledby="plan-h">
        <div className="mp-section-head">
          <h2 id="plan-h">The plan for ₹{budget} lakh</h2>
          <p>Money goes where it pulls the most people per rupee: each tactic gets at least its minimum, extra money earns less and less, and no city takes more than a third. Every line has a checkpoint and a rule for when to move the money.</p>
        </div>
        <form className="app-form app-form-row" method="get">
          <label className="app-narrow"><span>Budget (₹ lakh)</span><input type="number" name="budget" min={1} max={5000} step={1} defaultValue={budget} /></label>
          <button className="app-btn app-btn-ghost">Re-plan</button>
        </form>

        {plan.lines.length > 0 ? (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">City</th><th scope="col">Tactic</th><th scope="col" className="num">Budget</th><th scope="col">When</th><th scope="col">Watch, and when to stop</th></tr></thead>
              <tbody>
                {plan.lines.map((l) => (
                  <tr key={`${l.city}-${l.tacticId}`}>
                    <td>{l.city}<small>{DIAGNOSES[l.diagnosis].label}</small></td>
                    <td>{l.tactic}<small>{channelLabel(l.channel)}</small></td>
                    <td className="num">{lakh(l.lakh)}</td>
                    <td>{l.start ? `${formatDay(l.start)} → ${formatDay(l.end!)}` : "—"}</td>
                    <td className="app-notes">{l.kpi}<small>{l.stopRule}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="app-empty">No paid tactics fit right now.</p>}
        {plan.unspentLakh > 0 && <p className="mp-note">₹{plan.unspentLakh} lakh is left unallocated: the remaining tactics would add little. Keep it for the cities that respond first.</p>}

        {plan.freeActions.length > 0 && (
          <>
            <h3 className="fr-subhead">Do these first (no media cost)</h3>
            <ul className="fr-checklist">{plan.freeActions.map((f) => <li key={`${f.city}-${f.tactic}`}><b>{f.city}:</b> {f.tactic}. {f.how}</li>)}</ul>
          </>
        )}

        {plan.lines.length > 0 && (
          <ActionForm action={addPlanToCampaigns} submit="Add plan to campaigns" pendingText="Adding…" className="app-inline">
            <input type="hidden" name="filmId" value={id} />
            <input type="hidden" name="budgetLakh" value={budget} />
          </ActionForm>
        )}
      </section>

      <section className="mp-campaign" aria-labelledby="learn-h">
        <div className="mp-section-head">
          <h2 id="learn-h">How the engine learns</h2>
          <p>Every campaign you run through MoviePulse feeds back in: bookings and link clicks per ₹1 lakh, by channel, across all your films. Channels that beat your average get more weight; channels that miss get less. A few campaigns move the weights a little; many move them a lot.</p>
        </div>
        {learned.size > 0 ? (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Channel</th><th scope="col" className="num">Campaigns</th><th scope="col" className="num">Results per ₹1L</th><th scope="col" className="num">Weight</th></tr></thead>
            <tbody>
              {[...learned.values()].sort((a, b) => b.multiplier - a.multiplier).map((l) => (
                <tr key={l.channel}><td>{channelLabel(l.channel)}</td><td className="num">{l.campaigns}</td><td className="num">{l.outcomesPerLakh}</td><td className="num">{l.multiplier}×</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="app-empty">No campaign results yet. Once campaigns have spend and tracked clicks or bookings, the weights adapt to what works for you.</p>}
      </section>
    </>
  );
}
