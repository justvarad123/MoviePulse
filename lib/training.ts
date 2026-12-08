import "server-only";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { seriesFor } from "@/lib/growthData";
import { diffInDiff, type TrainedModels } from "@/lib/analytics/cage";
import { COS_WEIGHTS } from "@/lib/analytics/cage";
import {
  evaluateBenchmarks, evaluateCos, evaluateImpact, fitBenchmarks, fitCosWeights, fitImpactCalibration, MIN_PRODUCERS_POOLED, MODEL_INFO, pooledOnly,
  type CampaignOutcome, type CosSample, type CosWeights, type Evaluation, type ModelName, type TestOutcome,
} from "@/lib/analytics/training";
import { istDay } from "@/lib/time";

const { campaigns, campaignMetrics, experiments, modelVersions, users } = schema;

/** Every campaign with money spent and impressions logged, with its owner's sharing choice. */
async function campaignOutcomes(): Promise<(CampaignOutcome & { share: boolean })[]> {
  const rows = await db.select({
    campaignId: campaigns.id, userId: campaigns.userId, channel: campaigns.channel, spentLakh: campaigns.spentLakh, share: users.shareLearning,
    impressions: sql<number>`coalesce(sum(${campaignMetrics.impressions}), 0)::float8`,
    bookings: sql<number>`coalesce(sum(${campaignMetrics.bookings}), 0)::int`,
  }).from(campaigns).innerJoin(users, eq(users.id, campaigns.userId)).leftJoin(campaignMetrics, eq(campaignMetrics.campaignId, campaigns.id))
    .groupBy(campaigns.id, users.shareLearning);
  return rows.filter((r) => r.spentLakh > 0 && r.impressions > 0);
}

/** Every approved test that has a measured result, with what it predicted and the city's score parts. */
async function testOutcomes(today: string) {
  const rows = await db.select({ x: experiments, share: users.shareLearning }).from(experiments).innerJoin(users, eq(users.id, experiments.userId))
    .where(and(eq(experiments.status, "approved"), sql`${experiments.startDay} <= ${today}`));
  const out: { userId: string; share: boolean; impact: TestOutcome | null; cos: CosSample | null }[] = [];
  for (const { x, share } of rows) {
    const s = await seriesFor(x.userId, x.filmId, [x.testCity, x.controlCity]);
    const series = x.metric === "buzz" ? s.buzz : s.bookings;
    const r = diffInDiff(series.get(x.testCity) ?? [], series.get(x.controlCity) ?? [], x.startDay, x.endDay, today);
    if (r.lift == null) continue;
    out.push({
      userId: x.userId, share,
      // Incremental tickets over the window = average extra per report day × days measured.
      impact: x.metric === "bookings" && x.predictedTickets ? { id: x.id, userId: x.userId, predictedMid: x.predictedTickets.mid, measuredTickets: r.lift * r.days.post } : null,
      cos: x.features && r.liftPct != null ? { id: x.id, userId: x.userId, parts: x.features, liftPct: r.liftPct } : null,
    });
  }
  return out;
}

type Trained = { name: ModelName; params: Record<string, unknown>; metrics: Evaluation };

function trainSet(c: CampaignOutcome[], t: Awaited<ReturnType<typeof testOutcomes>>): Trained[] {
  const impact = t.flatMap((x) => (x.impact ? [x.impact] : []));
  const cos = t.flatMap((x) => (x.cos ? [x.cos] : []));
  return [
    { name: "channel_benchmarks", params: { benchmarks: fitBenchmarks(c) }, metrics: evaluateBenchmarks(c) },
    { name: "impact_calibration", params: { calibration: fitImpactCalibration(impact) }, metrics: evaluateImpact(impact) },
    { name: "cos_weights", params: { weights: fitCosWeights(cos) }, metrics: evaluateCos(cos) },
  ];
}

/**
 * Save a trained version. It goes live only if it has enough samples and predicts held-out
 * outcomes at least as well as the starting prior; otherwise it is kept as "rejected" so the
 * attempt is visible, and the current version stays in use.
 */
async function save(t: Trained, scope: "global" | "producer", userId: string | null) {
  const where = and(eq(modelVersions.name, t.name), eq(modelVersions.scope, scope), userId ? eq(modelVersions.userId, userId) : isNull(modelVersions.userId));
  const [last] = await db.select({ v: modelVersions.version }).from(modelVersions).where(where).orderBy(desc(modelVersions.version)).limit(1);
  const ok = t.metrics.samples >= MODEL_INFO[t.name].min && t.metrics.improved && t.metrics.before != null
    && (scope === "producer" || t.metrics.producers >= MIN_PRODUCERS_POOLED);
  if (ok) await db.update(modelVersions).set({ status: "retired" }).where(and(where, eq(modelVersions.status, "active")));
  await db.insert(modelVersions).values({ name: t.name, scope, userId, version: (last?.v ?? 0) + 1, params: t.params, metrics: t.metrics, status: ok ? "active" : "rejected" });
  return ok;
}

/**
 * Train every model: once on the pooled data of producers who allow sharing (channels with
 * fewer than three contributing producers are left out), and once per producer on their own
 * data. Skips a model whose data hasn't changed since its last version.
 */
export async function trainAll(opts: { onlyUserId?: string } = {}) {
  const today = istDay();
  const [c, t] = await Promise.all([campaignOutcomes(), testOutcomes(today)]);
  const summary: { scope: string; name: ModelName; samples: number; promoted: boolean; skipped?: boolean }[] = [];

  const run = async (set: Trained[], scope: "global" | "producer", userId: string | null) => {
    for (const m of set) {
      const [prev] = await db.select({ metrics: modelVersions.metrics }).from(modelVersions)
        .where(and(eq(modelVersions.name, m.name), eq(modelVersions.scope, scope), userId ? eq(modelVersions.userId, userId) : isNull(modelVersions.userId)))
        .orderBy(desc(modelVersions.version)).limit(1);
      if (m.metrics.samples === 0 || (prev && prev.metrics.samples === m.metrics.samples && prev.metrics.after === m.metrics.after)) {
        summary.push({ scope, name: m.name, samples: m.metrics.samples, promoted: false, skipped: true });
        continue;
      }
      summary.push({ scope, name: m.name, samples: m.metrics.samples, promoted: await save(m, scope, userId) });
    }
  };

  if (!opts.onlyUserId) {
    const shared = c.filter((x) => x.share);
    await run(trainSet(pooledOnly(shared), t.filter((x) => x.share)), "global", null);
  }
  const producers = new Set([...c.map((x) => x.userId), ...t.map((x) => x.userId)]);
  for (const u of producers) {
    if (opts.onlyUserId && u !== opts.onlyUserId) continue;
    await run(trainSet(c.filter((x) => x.userId === u), t.filter((x) => x.userId === u)), "producer", u);
  }
  return summary;
}

/** The parameters in use for a producer: their own trained version, else the shared one, else the prior. */
export async function activeModels(userId: string): Promise<{ models: TrainedModels; weights: CosWeights; sources: Record<ModelName, "yours" | "shared" | "starting"> }> {
  const rows = await db.select().from(modelVersions).where(and(eq(modelVersions.status, "active"),
    sql`(${modelVersions.scope} = 'global' or ${modelVersions.userId} = ${userId})`));
  const pick = (name: ModelName) => rows.find((r) => r.name === name && r.scope === "producer") ?? rows.find((r) => r.name === name && r.scope === "global") ?? null;
  const b = pick("channel_benchmarks"), i = pick("impact_calibration"), w = pick("cos_weights");
  const src = (r: typeof b) => (r ? (r.scope === "producer" ? "yours" : "shared") : "starting") as "yours" | "shared" | "starting";
  return {
    models: { benchmarks: (b?.params.benchmarks as TrainedModels["benchmarks"]) ?? undefined, calibration: (i?.params.calibration as number) ?? undefined },
    weights: (w?.params.weights as CosWeights) ?? { ...COS_WEIGHTS },
    sources: { channel_benchmarks: src(b), impact_calibration: src(i), cos_weights: src(w) },
  };
}

/** Versions a user may see: the shared ones and their own. */
export async function visibleVersions(userId: string) {
  return db.select().from(modelVersions).where(sql`(${modelVersions.scope} = 'global' or ${modelVersions.userId} = ${userId})`)
    .orderBy(modelVersions.name, modelVersions.scope, desc(modelVersions.version));
}

/** Make an older version active again (owner for producer models; admin for shared). */
export async function rollbackTo(id: number, user: { id: string; role: string }) {
  const [v] = await db.select().from(modelVersions).where(eq(modelVersions.id, id));
  if (!v || v.status !== "retired") return false; // only versions that were live before
  if (v.scope === "producer" ? v.userId !== user.id : user.role !== "admin") return false;
  const scopeWhere = and(eq(modelVersions.name, v.name), eq(modelVersions.scope, v.scope), v.userId ? eq(modelVersions.userId, v.userId) : isNull(modelVersions.userId));
  await db.update(modelVersions).set({ status: "retired" }).where(and(scopeWhere, eq(modelVersions.status, "active"), ne(modelVersions.id, v.id)));
  await db.update(modelVersions).set({ status: "active" }).where(eq(modelVersions.id, v.id));
  return true;
}
