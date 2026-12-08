import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { filmWithMarkets, listPartners, getCampaigns, listAi } from "@/lib/workspace";
import { shortlistCreators, matchBrands, filmAudienceTags, type Creator } from "@/lib/analytics/partners";
import ActionForm from "@/components/app/ActionForm";
import { ScoreDial } from "@/components/viz";
import { generateProposal } from "@/app/actions/ai";
import { env } from "@/lib/env";
import { lakh, num } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Partners — MoviePulse" };

type CreatorP = { subject: string; message: string; deliverables: string[]; suggestedFee: string };
type BrandP = { subject: string; pitch: string; activations: string[]; valueExchange: string };

export default async function FilmPartnersPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ city?: string | string[] }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const sp = await searchParams;
  const fm = (await filmWithMarkets(user.id, id))!;
  const defaults = fm.markets.filter((m) => m.segment !== "skip").slice(0, 6).map((m) => m.city);
  const target = sp.city ? (Array.isArray(sp.city) ? sp.city : [sp.city]) : defaults;
  const all = await listPartners();
  const creators = all.filter((p) => p.kind !== "brand") as unknown as Creator[];
  const brands = all.filter((p) => p.kind === "brand");
  const shortlist = shortlistCreators(creators, fm.film, target).slice(0, 12);
  const brandMatches = matchBrands(brands, fm.film, target, fm.latest?.trailerViews ?? null).slice(0, 10);
  const camps = await getCampaigns(user.id);
  const history = new Map<number, { spent: number; clicks: number; n: number }>();
  for (const c of camps) if (c.partnerId) {
    const h = history.get(c.partnerId) ?? { spent: 0, clicks: 0, n: 0 };
    h.spent += c.spentLakh; h.clicks += c.clicks; h.n++; history.set(c.partnerId, h);
  }
  const proposals = [...(await listAi(user.id, id, "creator_proposal", 3)), ...(await listAi(user.id, id, "brand_proposal", 3))]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 4);
  const noKey = !env.ANTHROPIC_API_KEY;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="cr-h">
        <div className="mp-section-head">
          <h2 id="cr-h">Creators for this film</h2>
          <p>Ranked on audience city, language, content category, engagement quality and price. Warning signs of bought engagement are flagged.</p>
        </div>
        <form method="get" className="app-form app-form-row">
          <fieldset>
            <legend>Target cities</legend>
            {fm.markets.slice(0, 14).map((m) => (
              <label key={m.city} className="app-check"><input type="checkbox" name="city" value={m.city} defaultChecked={target.includes(m.city)} />{m.city}</label>
            ))}
          </fieldset>
          <button className="app-btn app-btn-ghost" type="submit">Update shortlist</button>
        </form>
        {creators.length === 0 ? (
          <p className="app-empty">The partner directory is empty. <Link href="/partners">Add creators and agencies</Link> to get a shortlist.</p>
        ) : (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr><th scope="col">Creator</th><th scope="col">Fit</th><th scope="col" className="num">Followers · avg views</th><th scope="col" className="num">Cost</th><th scope="col">With you</th><th scope="col"><span className="sr-only">Proposal</span></th></tr></thead>
              <tbody>
                {shortlist.map((s) => {
                  const h = history.get(s.creator.id);
                  return (
                    <tr key={s.creator.id}>
                      <td>{s.creator.name}{s.creator.verified && <> <span className="app-badge is-ink">Verified</span></>}<small>{s.why.join(" · ") || "weak match"}</small>{s.flags.map((f) => <small key={f} className="app-neg">⚠ {f}</small>)}</td>
                      <td><ScoreDial value={s.score} label="Fit score" /></td>
                      <td className="num">{num(s.creator.followers)}<small>{num(s.creator.avgViews)} views</small></td>
                      <td className="num">{s.creator.costLakhMin != null ? `₹${s.creator.costLakhMin}${s.creator.costLakhMax ? `–${s.creator.costLakhMax}` : ""}L` : "—"}{s.costPerKViews != null && <small>₹{Math.round(s.costPerKViews)}/1K views</small>}</td>
                      <td>{h ? <>{h.n} campaign{h.n > 1 ? "s" : ""}<small>{h.spent > 0 && h.clicks > 0 ? `${Math.round(h.clicks / h.spent)} clicks per ₹1L` : `${lakh(h.spent)} spent`}</small></> : <span className="app-muted">new</span>}</td>
                      <td>{!noKey && (
                        <ActionForm action={generateProposal} submit="Draft proposal" pendingText="Drafting…" className="app-inline" buttonClass="mp-bracket app-linkbtn">
                          <input type="hidden" name="filmId" value={id} /><input type="hidden" name="partnerId" value={s.creator.id} />
                        </ActionForm>
                      )}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mp-campaign" aria-labelledby="br-h">
        <div className="mp-section-head">
          <h2 id="br-h">Brand partnerships</h2>
          <p>This film&apos;s audience reads as: {filmAudienceTags(fm.film).join(", ")}. Brands that share it can co-fund promotion; signed deals go into Money as revenue.</p>
        </div>
        {brands.length === 0 ? <p className="app-empty"><Link href="/partners">Add brands</Link> with their audience tags to see matches.</p> : (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Brand</th><th scope="col">Fit</th><th scope="col" className="num">Indicative value</th><th scope="col"><span className="sr-only">Proposal</span></th></tr></thead>
            <tbody>
              {brandMatches.map((b) => (
                <tr key={b.brand.id}>
                  <td>{b.brand.name}<small>{b.why.join(" · ") || "little overlap"}</small></td>
                  <td><ScoreDial value={b.score} label="Fit score" /></td>
                  <td className="num">₹{b.valueLakh.low}–{b.valueLakh.high}L<small>rough planning range</small></td>
                  <td>{!noKey && (
                    <ActionForm action={generateProposal} submit="Draft proposal" pendingText="Drafting…" className="app-inline" buttonClass="mp-bracket app-linkbtn">
                      <input type="hidden" name="filmId" value={id} /><input type="hidden" name="partnerId" value={b.brand.id} />
                    </ActionForm>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mp-note">Value is a starting point for negotiation based on the film&apos;s trailer reach and fit, not a quote. Product placement, co-branded content and regional events are typical formats.</p>
      </section>

      {proposals.length > 0 && (
        <section className="mp-campaign" aria-labelledby="pr-h">
          <div className="mp-section-head"><h2 id="pr-h">Draft proposals</h2><p>Written by Claude from the film&apos;s data. Edit before sending.</p></div>
          <ul className="app-cards">
            {proposals.map((p) => {
              const c = p.content as unknown as CreatorP & BrandP;
              return (
                <li key={p.id}>
                  <span className="app-kicker">{p.kind === "brand_proposal" ? "Brand" : "Creator"} · {String((p.inputs as { partnerName?: string }).partnerName ?? "")}</span>
                  <h3>{c.subject}</h3>
                  <p style={{ whiteSpace: "pre-wrap" }}>{c.message ?? c.pitch}</p>
                  {(c.deliverables ?? c.activations)?.length > 0 && <ul className="app-list">{(c.deliverables ?? c.activations).map((x) => <li key={x}>{x}</li>)}</ul>}
                  <p className="mp-note">{c.suggestedFee ? `Suggested fee: ${c.suggestedFee}` : c.valueExchange}</p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
