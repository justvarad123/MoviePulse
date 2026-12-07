import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getFilmDetailCached } from "@/lib/queries";
import { latestAi, getCampaigns, getFunnelEntries } from "@/lib/workspace";
import { fmtTime } from "@/lib/analytics/reaction";
import { CHANNELS } from "@/lib/analytics/optimizer";
import ActionForm from "@/components/app/ActionForm";
import { ReactionCurve } from "@/components/charts";
import { HBars } from "@/components/viz";
import { generateTrailerAdvice, type TrailerAdviceT } from "@/app/actions/ai";
import { env } from "@/lib/env";
import { num, pct } from "@/lib/format";
import { fmtViews } from "@/components/app/FilmTable";

export const dynamic = "force-dynamic";
export const metadata = { title: "Trailer — MoviePulse" };

export default async function TrailerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const d = (await getFilmDetailCached(id))!;
  const ai = await latestAi(user.id, id, "trailer");
  const advice = ai?.content as TrailerAdviceT | undefined;
  const camps = await getCampaigns(user.id, id);
  const retention = [...(await getFunnelEntries(user.id, id))].reverse().find((e) => e.stage === "retention" && e.city === "");
  const l = d.latest;
  const er = l?.trailerViews ? ((l.trailerLikes ?? 0) + (l.trailerComments ?? 0)) / l.trailerViews : null;
  const yt = d.film.trailerYoutubeId;

  // Best-performing formats: clicks per ₹1 lakh spent, by channel, from your campaigns.
  const fmt = new Map<string, { spent: number; clicks: number; impressions: number }>();
  for (const c of camps) {
    const x = fmt.get(c.channel) ?? { spent: 0, clicks: 0, impressions: 0 };
    x.spent += c.spentLakh; x.clicks += c.clicks; x.impressions += c.impressions; fmt.set(c.channel, x);
  }
  const formats = [...fmt.entries()].filter(([, v]) => v.spent > 0 && v.clicks > 0)
    .map(([k, v]) => ({ label: k in CHANNELS ? CHANNELS[k as keyof typeof CHANNELS].label : k, value: Math.round(v.clicks / v.spent) }))
    .sort((a, b) => b.value - a.value);
  const abGroups = new Set(camps.filter((c) => c.variantGroup).map((c) => c.variantGroup));

  return (
    <>
      <section className="mp-campaign" aria-labelledby="te-h">
        <div className="mp-section-head"><h2 id="te-h">Trailer engagement</h2><p>From YouTube: reach, reaction and the moments viewers talk about.</p></div>
        <div className="mp-kpis">
          <div className="mp-kpi"><span className="mp-kpi-label">Views</span><span className="mp-kpi-value">{fmtViews(l?.trailerViews)}</span><span className="mp-kpi-note">{l?.trailerLikes != null ? `${fmtViews(l.trailerLikes)} likes · ${fmtViews(l.trailerComments)} comments` : "—"}</span></div>
          <div className="mp-kpi"><span className="mp-kpi-label">Engagement rate</span><span className="mp-kpi-value">{er != null ? pct(er, 2) : "—"}</span><span className="mp-kpi-note">(likes + comments) ÷ views · 3%+ is strong</span></div>
          <div className="mp-kpi"><span className="mp-kpi-label">Positive comments</span><span className="mp-kpi-value">{l?.sentimentPos != null ? `${l.sentimentPos}%` : "—"}</span><span className="mp-kpi-note">{l?.sentimentNeg != null ? `${l.sentimentNeg}% negative` : "—"}</span></div>
          <div className="mp-kpi"><span className="mp-kpi-label">Watch-through at 75%</span><span className="mp-kpi-value">{retention ? `${retention.value}%` : "—"}</span><span className="mp-kpi-note">{retention ? "From YouTube Studio" : <Link href={`/films/${id}/funnel`}>Add from YouTube Studio</Link>}</span></div>
        </div>
      </section>

      <section className="mp-trailer" aria-labelledby="hooks-h">
        <div className="mp-section-head"><h2 id="hooks-h">Promotional hooks</h2><p>The moments viewers mention most are the strongest material for short-form promos.</p></div>
        {d.reaction ? (
          <div className="mp-trailer-body">
            <div className="mp-curve-wrap">
              <ReactionCurve values={d.reaction.curve} durationSec={d.reaction.durationSec}
                moments={d.reaction.moments.map((m) => ({ at: fmtTime(m.atSec), label: m.label, lift: `${m.share}%` }))} />
            </div>
            <ol className="mp-moments">
              {d.reaction.moments.map((m, i) => (
                <li key={m.atSec}>
                  <span className="mp-moment-n">{i + 1}</span>
                  <a className="mp-moment-at" href={`https://www.youtube.com/watch?v=${yt}&t=${m.atSec}s`} target="_blank" rel="noreferrer">{fmtTime(m.atSec)}</a>
                  <span className="mp-moment-label">{m.label}<small className="app-muted" style={{ display: "block" }}>Cut a 10–15s vertical short starting 2s before this beat.</small></span>
                  <span className="mp-moment-lift">{m.share}%</span>
                </li>
              ))}
            </ol>
          </div>
        ) : <p className="app-empty">Appears once enough viewers mention timestamps in the trailer&apos;s comments.</p>}
      </section>

      <section className="mp-campaign" aria-labelledby="ai-h">
        <div className="mp-section-head"><h2 id="ai-h">Content recommendations</h2><p>{ai ? `Generated by Claude on ${ai.createdAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })} from this film's moments, sentiment and cities.` : "Short-form cuts, thumbnails, titles and A/B tests, drafted by Claude from this film's data."}</p></div>
        {advice && (
          <>
            <ul className="mp-ideas">
              {advice.shorts.map((s) => (
                <li key={s.title} className="mp-idea">
                  <span className="mp-idea-channel">{s.platform} · {s.durationSec}s</span>
                  <p><b>{s.title}</b></p>
                  <p>{s.hook}</p>
                </li>
              ))}
            </ul>
            <div className="mp-spot-grid app-grid-2" style={{ marginTop: 18 }}>
              <div className="mp-panel">
                <h3>Thumbnails to test</h3>
                <ul className="app-list">{advice.thumbnails.map((t) => <li key={t.concept}><b>“{t.text}”</b> — {t.concept}</li>)}</ul>
                <h3>Title options</h3>
                <ul className="app-list">{advice.titles.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
              <div className="mp-panel">
                <h3>Description</h3>
                <p style={{ whiteSpace: "pre-wrap" }}>{advice.description}</p>
                <h3>A/B tests</h3>
                <ul className="app-list">{advice.abTests.map((t) => <li key={t.name}><b>{t.name}:</b> A — {t.a}; B — {t.b}. Measure {t.metric}.</li>)}</ul>
                <p className="mp-note">Run each test as two campaigns in the same A/B group on the <Link href={`/films/${id}/campaigns`}>Campaigns</Link> tab.</p>
              </div>
            </div>
          </>
        )}
        <ActionForm action={generateTrailerAdvice} submit={advice ? "Generate fresh recommendations" : "Generate recommendations"} pendingText="Asking Claude…" className="app-inline" buttonClass="app-btn app-btn-ghost">
          <input type="hidden" name="filmId" value={id} />
        </ActionForm>
        {!env.ANTHROPIC_API_KEY && <p className="app-muted">Needs an Anthropic API key (ANTHROPIC_API_KEY).</p>}
      </section>

      <section className="mp-campaign" aria-labelledby="fmt-h">
        <div className="mp-section-head"><h2 id="fmt-h">Best-performing formats</h2><p>Tracked clicks per ₹1 lakh spent, from your campaigns for this film.{abGroups.size > 0 ? ` ${abGroups.size} A/B test${abGroups.size > 1 ? "s" : ""} running.` : ""}</p></div>
        {formats.length ? <HBars format={(v) => `${num(v)} / ₹1L`} rows={formats} /> : <p className="app-empty">Log spend on campaigns with tracking links to compare formats.</p>}
      </section>
    </>
  );
}
