import "server-only";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { seriesFor } from "@/lib/growthData";
import { diffInDiff, type TrainedModels } from "@/lib/analytics/cage";
import { COS_WEIGHTS } from "@/lib/analytics/cage";
import {
  evaluateBenchmarks, evaluateCauseWeights, evaluateCos, evaluateImpact, evaluateLegs, evaluateRisk, fitBenchmarks, fitCauses, fitCosWeights, fitFlopRisk,
  fitImpactCalibration, fitLegs, MIN_PRODUCERS_POOLED, MODEL_INFO, pooledOnly,
  type CampaignOutcome, type CosSample, type CosWeights, type Evaluation, type ModelName, type RunSample, type TestOutcome,
} from "@/lib/analytics/training";
import { RISK_PRIOR, type CauseFeedback, type CauseKey, type CauseWeights, type RiskFeatures, type RiskModel, type RiskSample } from "@/lib/analytics/autopsy";
import { DEFAULT_TERMS } from "@/lib/analytics/finance";
import { istDay } from "@/lib/time";

const { campaigns, campaignMetrics, experiments, filmAutopsies, modelVersions, users } = schema;

type AutopsyData = { userId: string; share: boolean; feedback: CauseFeedback[]; risk: RiskSample | null; run: RunSample | null };

/** Every saved autopsy: the producer's verdicts on its causes, its pre-release signals and outcome, and its run length. */
async function autopsyOutcomes(): Promise<AutopsyData[]> {
  const rows = await db.select({ a: filmAutopsies, share: users.shareLearning }).from(filmAutopsies).innerJoin(users, eq(users.id, filmAutopsies.userId));
  return rows.map(({ a, share }) => ({
    userId: a.userId, share,
    feedback: a.causes.filter((c) => a.feedback[c.key]).map((c) => ({ autopsyId: a.id, userId: a.userId, key: c.key as CauseKey, strength: c.strength, confirmed: a.feedback[c.key] === "confirmed" })),
    // Only finished runs teach the risk model, so a projection can't train it.
    risk: a.runFinished ? { id: a.id, userId: a.userId, features: a.features as RiskFeatures, flop: a.isFlop } : null,
    run: a.runFinished && a.multiple ? { id: a.id, userId: a.userId, language: a.language, multiple: a.multiple } : null,
  }));
}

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

function trainSet(c: CampaignOutcome[], t: Awaited<ReturnType<typeof testOutcomes>>, a: AutopsyData[]): Trained[] {
  const impact = t.flatMap((x) => (x.impact ? [x.impact] : []));
  const cos = t.flatMap((x) => (x.cos ? [x.cos] : []));
  const feedback = a.flatMap((x) => x.feedback);
  const risk = a.flatMap((x) => (x.risk ? [x.risk] : []));
  const runs = a.flatMap((x) => (x.run ? [x.run] : []));
  const prior = DEFAULT_TERMS.lifetimeMultiple.expected;
  return [
    { name: "cause_weights", params: { weights: fitCauses(feedback) }, metrics: evaluateCauseWeights(feedback) },
    { name: "flop_risk", params: { model: fitFlopRisk(risk) }, metrics: evaluateRisk(risk) },
    { name: "legs_multiple", params: { byLanguage: fitLegs(runs, prior) }, metrics: evaluateLegs(runs, prior) },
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
  const [c, t, a] = await Promise.all([campaignOutcomes(), testOutcomes(today), autopsyOutcomes()]);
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
    // Pooled autopsy models need films from several producers, like the other pooled models.
    const sharedA = a.filter((x) => x.share);
    const pooledA = new Set(sharedA.map((x) => x.userId)).size >= MIN_PRODUCERS_POOLED ? sharedA : [];
    await run(trainSet(pooledOnly(shared), t.filter((x) => x.share), pooledA), "global", null);
  }
  const producers = new Set([...c.map((x) => x.userId), ...t.map((x) => x.userId), ...a.map((x) => x.userId)]);
  for (const u of producers) {
    if (opts.onlyUserId && u !== opts.onlyUserId) continue;
    await run(trainSet(c.filter((x) => x.userId === u), t.filter((x) => x.userId === u), a.filter((x) => x.userId === u)), "producer", u);
  }
  return summary;
}

/** The parameters in use for a producer: their own trained version, else the shared one, else the prior. */
export async function activeModels(userId: string): Promise<{ models: TrainedModels; weights: CosWeights; sources: Record<"channel_benchmarks" | "impact_calibration" | "cos_weights", "yours" | "shared" | "starting"> }> {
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

/** Autopsy models in use for a producer: their own, else shared, else the starting values. */
export async function activeAutopsyModels(userId: string): Promise<{ causeWeights: CauseWeights; risk: RiskModel; legs: Record<string, number>; sources: Record<"cause_weights" | "flop_risk" | "legs_multiple", "yours" | "shared" | "starting"> }> {
  const rows = await db.select().from(modelVersions).where(and(eq(modelVersions.status, "active"),
    sql`(${modelVersions.scope} = 'global' or ${modelVersions.userId} = ${userId})`));
  const pick = (name: ModelName) => rows.find((r) => r.name === name && r.scope === "producer") ?? rows.find((r) => r.name === name && r.scope === "global") ?? null;
  const w = pick("cause_weights"), r = pick("flop_risk"), l = pick("legs_multiple");
  const src = (x: typeof w) => (x ? (x.scope === "producer" ? "yours" : "shared") : "starting") as "yours" | "shared" | "starting";
  return {
    causeWeights: (w?.params.weights as CauseWeights) ?? {},
    risk: (r?.params.model as RiskModel) ?? RISK_PRIOR,
    legs: (l?.params.byLanguage as Record<string, number>) ?? {},
    sources: { cause_weights: src(w), flop_risk: src(r), legs_multiple: src(l) },
  };
}
