import { and, eq, sql } from "drizzle-orm";
import Shell from "@/components/app/Shell";
import ActionForm from "@/components/app/ActionForm";
import { requireUser } from "@/lib/auth";
import { db, schema } from "@/lib/db";
import { activeAutopsyModels, activeModels, visibleVersions } from "@/lib/training";
import { BENCHMARKS, COS_LABELS, COS_WEIGHTS } from "@/lib/analytics/cage";
import { MIN_PRODUCERS_POOLED, MODEL_INFO, type ModelName } from "@/lib/analytics/training";
import { rollback, setSharing, trainNow } from "@/app/actions/training";

export const dynamic = "force-dynamic";
export const metadata = { title: "Learning — MoviePulse" };

const SOURCE = { yours: "Trained on your results", shared: "Trained on shared results", starting: "Starting values" } as const;
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

export default async function LearningPage() {
  const user = await requireUser();
  const [{ share }] = await db.select({ share: schema.users.shareLearning }).from(schema.users).where(eq(schema.users.id, user.id));
  const [{ models, weights, sources: campaignSources }, autopsyModels] = await Promise.all([activeModels(user.id), activeAutopsyModels(user.id)]);
  const sources: Record<ModelName, "yours" | "shared" | "starting"> = { ...campaignSources, ...autopsyModels.sources };
  const versions = await visibleVersions(user.id);
  const { campaigns, campaignMetrics, experiments, boxOffice } = schema;

  // What this producer has given the engines to learn from.
  const [usable] = await db.select({ n: sql<number>`count(*)::int` }).from(sql`(
    select ${campaigns.id} from ${campaigns} join ${campaignMetrics} on ${campaignMetrics.campaignId} = ${campaigns.id}
    where ${campaigns.userId} = ${user.id} and ${campaigns.spentLakh} > 0 group by ${campaigns.id} having sum(${campaignMetrics.impressions}) > 0) t`);
  const [tests] = await db.select({ n: sql<number>`count(*)::int`, withScore: sql<number>`count(${experiments.features})::int` }).from(experiments)
    .where(and(eq(experiments.userId, user.id), eq(experiments.status, "approved")));
  const [box] = await db.select({ n: sql<number>`count(distinct ${boxOffice.filmId})::int` }).from(boxOffice);

  const names = Object.keys(MODEL_INFO) as ModelName[];
  const latest = (n: ModelName) => versions.find((v) => v.name === n && v.status === "active" && (v.scope === "producer" ? v.userId === user.id : true));
  const channels = Object.entries(BENCHMARKS).filter(([k]) => k !== "distribution");

  return (
    <Shell active="learning">
      <section className="app-pagehead">
        <p className="mp-eyebrow">Training</p>
        <h1>How MoviePulse learns</h1>
        <p className="mp-lede">Every engine starts from careful starting values. As your campaigns, tests and box office come in, it re-trains on what actually happened, and a new version goes live only if it predicts results it hasn&apos;t seen better than the one it replaces.</p>
      </section>

      <section className="mp-campaign" aria-labelledby="m-h">
        <div className="mp-section-head">
          <h2 id="m-h">What the engines use now</h2>
          <p>Your own trained version is used first, then the shared one, then the starting values. Training runs every day after the data refresh.</p>
        </div>
        <div className="app-scroll">
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Model</th><th scope="col">Learns from</th><th scope="col">In use</th><th scope="col" className="num">Samples</th><th scope="col">Held-out check</th></tr></thead>
            <tbody>{names.map((n) => {
              const v = latest(n);
              return (
                <tr key={n}>
                  <td>{MODEL_INFO[n].label}<small>{MODEL_INFO[n].what}</small></td>
                  <td className="app-notes">{MODEL_INFO[n].from}<small>Goes live from {MODEL_INFO[n].min} samples</small></td>
                  <td><span className={`app-badge ${sources[n] === "starting" ? "is-muted" : "is-ink"}`}>{SOURCE[sources[n]]}</span>{v && <small>v{v.version} · {when(v.createdAt)}</small>}</td>
                  <td className="num">{v ? v.metrics.samples : "—"}</td>
                  <td className="app-notes">{v && v.metrics.before != null ? `${v.metrics.before} → ${v.metrics.after}` : "—"}{v && <small>{v.metrics.note}</small>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        <ActionForm action={trainNow} submit={user.role === "admin" ? "Train all models now" : "Train my models now"} pendingText="Training…" className="app-inline" />
      </section>

      <section className="mp-campaign" aria-labelledby="p-h">
        <div className="mp-section-head">
          <h2 id="p-h">The numbers it has learned</h2>
          <p>Starting values next to the values in use. If they match, there isn&apos;t enough evidence yet to move them.</p>
        </div>
        <div className="fr-grid2">
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <caption>Channel benchmarks</caption>
              <thead><tr><th scope="col">Channel</th><th scope="col" className="num">₹ per 1,000 reached</th><th scope="col" className="num">Reached → ticket</th></tr></thead>
              <tbody>{channels.map(([k, b]) => {
                const t = models.benchmarks?.[k];
                return (
                  <tr key={k}><td>{b.label}</td>
                    <td className="num">{t && t.cpmReach !== b.cpmReach ? <><s>{b.cpmReach}</s> <b>{t.cpmReach}</b></> : b.cpmReach}</td>
                    <td className="num">{t && t.toTicket !== b.toTicket ? <><s>{pct(b.toTicket)}</s> <b>{pct(t.toTicket)}</b></> : pct(b.toTicket)}</td></tr>
                );
              })}</tbody>
            </table>
          </div>
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <caption>City Opportunity Score weights</caption>
              <thead><tr><th scope="col">Part</th><th scope="col" className="num">Starting</th><th scope="col" className="num">In use</th></tr></thead>
              <tbody>{(Object.keys(COS_WEIGHTS) as (keyof typeof COS_WEIGHTS)[]).map((k) => (
                <tr key={k}><td>{COS_LABELS[k]}</td><td className="num">{Math.round(COS_WEIGHTS[k] * 100)}%</td><td className="num"><b>{Math.round(weights[k] * 100)}%</b></td></tr>
              ))}</tbody>
            </table>
            <p className="mp-note">Impact calibration in use: ×{models.calibration ?? 1} on predicted extra tickets.</p>
          </div>
        </div>
      </section>

      <section className="mp-campaign" aria-labelledby="f-h">
        <div className="mp-section-head">
          <h2 id="f-h">Help it learn faster</h2>
          <p>Training only uses real outcomes. Each of these feeds a model directly.</p>
        </div>
        <ul className="fr-checklist">
          <li><b>{usable.n}</b> of your campaigns have spend and impressions logged. Log impressions and bookings on each campaign to train the channel benchmarks.</li>
          <li><b>{tests.n}</b> approved tests ({tests.withScore} with a saved city score). Run tests from the Growth engine: they train impact calibration and the score&apos;s weights.</li>
          <li><b>{box.n}</b> films have box office entered. Each one recalibrates the opening-weekend forecast for everyone.</li>
          <li>Learned automatically, no training run needed: channel weights from your campaign clicks and bookings, and test wins by channel, are applied as soon as results arrive.</li>
        </ul>
      </section>

      <section className="mp-campaign" aria-labelledby="s-h">
        <div className="mp-section-head">
          <h2 id="s-h">Shared learning</h2>
          <p>Shared models pool results across producers so a new producer starts from real evidence. Only trained numbers are shared, never your campaigns, budgets or films. A channel is only learned from when at least {MIN_PRODUCERS_POOLED} producers contributed to it.</p>
        </div>
        <ActionForm action={setSharing} submit="Save" pendingText="Saving…" className="app-inline">
          <label className="app-check"><input type="checkbox" name="share" defaultChecked={share} /> Use my anonymised results to train the shared models</label>
        </ActionForm>
      </section>

      <section className="mp-campaign" aria-labelledby="v-h">
        <div className="mp-section-head">
          <h2 id="v-h">Version history</h2>
          <p>Every training run is kept. Rejected versions didn&apos;t beat the version in use on held-out results. You can restore a previous version.</p>
        </div>
        {versions.length ? (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Model</th><th scope="col">Scope</th><th scope="col" className="num">Version</th><th scope="col" className="num">Samples</th><th scope="col">Check</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
              <tbody>{versions.slice(0, 30).map((v) => (
                <tr key={v.id}>
                  <td>{MODEL_INFO[v.name].label}<small>{when(v.createdAt)}</small></td>
                  <td>{v.scope === "global" ? "Shared" : "Yours"}</td>
                  <td className="num">v{v.version}</td>
                  <td className="num">{v.metrics.samples}</td>
                  <td>{v.metrics.before != null ? `${v.metrics.before} → ${v.metrics.after}` : "—"}</td>
                  <td><span className={`app-badge ${v.status === "active" ? "is-ink" : "is-muted"}`}>{v.status === "active" ? "Live" : v.status === "rejected" ? "Not better" : "Earlier"}</span></td>
                  <td>{v.status === "retired" && (v.scope === "producer" || user.role === "admin") && (
                    <ActionForm action={rollback} submit="Restore" pendingText="…" className="app-inline" buttonClass="app-btn app-btn-ghost">
                      <input type="hidden" name="id" value={v.id} />
                    </ActionForm>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="app-empty">No training runs yet. They start once there are campaign or test results to learn from.</p>}
      </section>
    </Shell>
  );
}
