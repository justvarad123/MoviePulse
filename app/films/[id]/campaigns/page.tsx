import { requireUser } from "@/lib/auth";
import { getCampaigns, getFinancials, listPartners } from "@/lib/workspace";
import { CHANNELS } from "@/lib/analytics/optimizer";
import { reallocation } from "@/lib/analytics/optimizer";
import { abTest } from "@/lib/analytics/funnel";
import { producerShareOfGross, bookingsValue } from "@/lib/analytics/finance";
import { CITIES } from "@/lib/analytics/markets";
import ActionForm from "@/components/app/ActionForm";
import { createCampaign, updateCampaign, logMetrics, deleteCampaign, approveDrafts } from "@/app/actions/workspace";
import { env } from "@/lib/env";
import { istDay } from "@/lib/time";
import { lakh, num, pct, rs } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campaigns — MoviePulse" };

const chLabel = (c: string) => (c in CHANNELS ? CHANNELS[c as keyof typeof CHANNELS].label : c);

export default async function CampaignsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const camps = await getCampaigns(user.id, id);
  const { terms } = await getFinancials(user.id, id);
  const share = producerShareOfGross(terms);
  const creators = await listPartners();
  const partnersForCampaign = creators.filter((p) => p.kind !== "brand");

  const rows = camps.map((c) => {
    const grossLakh = c.revenueLakh ?? bookingsValue(c.bookings, terms).grossLakh;
    const producerLakh = grossLakh * share;
    return {
      ...c, grossLakh, producerLakh,
      ctr: c.impressions > 0 ? c.clicks / c.impressions : null,
      cpc: c.clicks > 0 && c.spentLakh > 0 ? (c.spentLakh * 1e5) / c.clicks : null,
      cpb: c.bookings > 0 && c.spentLakh > 0 ? (c.spentLakh * 1e5) / c.bookings : null,
      roi: c.spentLakh > 0 && (c.bookings > 0 || c.revenueLakh) ? producerLakh / c.spentLakh : null,
    };
  });
  const drafts = rows.filter((r) => r.status === "draft");
  const active = rows.filter((r) => r.status !== "draft");
  const tot = (k: "plannedLakh" | "spentLakh" | "clicks" | "bookings" | "producerLakh") => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  const useBookings = active.filter((r) => r.spentLakh > 0).every((r) => r.bookings > 0) && active.some((r) => r.bookings > 0);
  const realloc = reallocation(active.map((r) => ({ id: r.id, name: r.name, channel: r.channel, city: r.city, spentLakh: r.spentLakh, outcomes: useBookings ? r.bookings : r.clicks })));

  // A/B groups: compare every variant against the best click-through rate in its group.
  const groups = new Map<string, typeof rows>();
  for (const r of rows) if (r.variantGroup) groups.set(r.variantGroup, [...(groups.get(r.variantGroup) ?? []), r]);
  const linkFor = (code: string) => `${env.APP_URL.replace(/\/$/, "")}/go/${code}`;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="c-h">
        <div className="mp-section-head">
          <h2 id="c-h">Campaigns</h2>
          <p>Every campaign gets a tracking link. Put it wherever the campaign points people to tickets; MoviePulse counts the clicks by city and day.</p>
        </div>
        <div className="mp-kpis">
          <div className="mp-kpi"><span className="mp-kpi-label">Planned</span><span className="mp-kpi-value">{lakh(tot("plannedLakh"))}</span><span className="mp-kpi-note">{rows.length} campaigns</span></div>
          <div className="mp-kpi"><span className="mp-kpi-label">Spent</span><span className="mp-kpi-value">{lakh(tot("spentLakh"))}</span><span className="mp-kpi-note">{tot("plannedLakh") > 0 ? `${Math.round((tot("spentLakh") / tot("plannedLakh")) * 100)}% of plan` : "—"}</span></div>
          <div className="mp-kpi"><span className="mp-kpi-label">Tracked clicks · bookings</span><span className="mp-kpi-value">{num(tot("clicks"))} · {num(tot("bookings"))}</span><span className="mp-kpi-note">Booking-link clicks and logged tickets</span></div>
          <div className="mp-kpi"><span className="mp-kpi-label">Campaign ROI</span><span className="mp-kpi-value">{tot("spentLakh") > 0 && tot("producerLakh") > 0 ? `₹${(tot("producerLakh") / tot("spentLakh")).toFixed(2)}` : "—"}</span><span className="mp-kpi-note">Producer receipts per ₹1 spent</span></div>
        </div>

        {drafts.length > 0 && (
          <div className="app-callout">
            <h3>{drafts.length} drafts waiting for approval</h3>
            <form action={approveDrafts} className="app-form" style={{ maxWidth: "none" }}>
              <input type="hidden" name="filmId" value={id} />
              <fieldset>
                {drafts.map((d) => (
                  <label key={d.id} className="app-check"><input type="checkbox" name="ids" value={d.id} defaultChecked />{d.name} <small>{lakh(d.plannedLakh)}</small></label>
                ))}
              </fieldset>
              <div className="app-inline"><button className="app-btn">Approve selected</button><span className="app-muted">Approval doesn&apos;t spend money or publish anything — it moves them into your active plan.</span></div>
            </form>
          </div>
        )}

        {active.length > 0 ? (
          <div className="app-scroll">
            <table className="app-table app-table-compact">
              <thead><tr>
                <th scope="col">Campaign</th><th scope="col">Status</th><th scope="col" className="num">Planned / spent</th><th scope="col" className="num">Clicks</th>
                <th scope="col" className="num">CTR</th><th scope="col" className="num">Bookings</th><th scope="col" className="num">Cost / click</th><th scope="col" className="num">Cost / booking</th><th scope="col" className="num">ROI</th>
              </tr></thead>
              <tbody>
                {active.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.name}
                      <small>{chLabel(r.channel)}{r.city ? ` · ${r.city}` : ""}{r.partnerName ? ` · ${r.partnerName}` : ""}{r.deliverablesTotal > 0 ? ` · deliverables ${r.deliverablesDone}/${r.deliverablesTotal}` : ""}</small>
                      <small className="app-code">{linkFor(r.trackingCode)}{!r.destinationUrl && " — add a booking link"}</small>
                      <details className="app-details">
                        <summary>Update or log results</summary>
                        <ActionForm action={updateCampaign} submit="Save" buttonClass="app-btn app-btn-ghost">
                          <input type="hidden" name="id" value={r.id} />
                          <label><span>Status</span><select name="status" defaultValue={r.status}><option value="approved">Approved</option><option value="live">Live</option><option value="done">Done</option><option value="draft">Draft</option></select></label>
                          <label className="app-narrow"><span>Planned ₹L</span><input name="plannedLakh" type="number" step="0.01" min="0" defaultValue={r.plannedLakh} /></label>
                          <label className="app-narrow"><span>Spent ₹L</span><input name="spentLakh" type="number" step="0.01" min="0" defaultValue={r.spentLakh} /></label>
                          <label className="app-narrow"><span>Deliverables done</span><input name="deliverablesDone" type="number" min="0" defaultValue={r.deliverablesDone} /></label>
                          <label className="app-wide"><span>Booking link (destination)</span><input name="destinationUrl" type="url" defaultValue={r.destinationUrl ?? ""} placeholder="https://…" /></label>
                        </ActionForm>
                        <ActionForm action={logMetrics} submit="Log day" buttonClass="app-btn app-btn-ghost" reset>
                          <input type="hidden" name="campaignId" value={r.id} />
                          <label className="app-narrow"><span>Day</span><input type="date" name="day" defaultValue={istDay()} required /></label>
                          <label className="app-narrow"><span>Impressions</span><input name="impressions" type="number" min="0" /></label>
                          <label className="app-narrow"><span>Engagements</span><input name="engagements" type="number" min="0" /></label>
                          <label className="app-narrow"><span>Bookings</span><input name="bookings" type="number" min="0" /></label>
                          <label className="app-narrow"><span>Ticket revenue ₹L</span><input name="ticketRevenueLakh" type="number" step="0.01" min="0" /></label>
                        </ActionForm>
                        <form action={deleteCampaign}><input type="hidden" name="id" value={r.id} /><button className="mp-bracket app-linkbtn">Delete campaign</button></form>
                      </details>
                    </td>
                    <td><span className={`app-badge ${r.status === "live" ? "is-red" : r.status === "done" ? "is-muted" : ""}`}>{r.status}</span></td>
                    <td className="num">{lakh(r.plannedLakh)}<small>{lakh(r.spentLakh)} spent</small></td>
                    <td className="num">{num(r.clicks)}</td>
                    <td className="num">{r.ctr != null ? pct(r.ctr, 2) : "—"}</td>
                    <td className="num">{num(r.bookings)}</td>
                    <td className="num">{rs(r.cpc)}</td>
                    <td className="num">{rs(r.cpb)}</td>
                    <td className={`num ${r.roi != null ? (r.roi >= 1 ? "app-pos" : "app-neg") : ""}`}>{r.roi != null ? `${r.roi.toFixed(2)}×` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="app-empty">No active campaigns yet. Create one below, or generate drafts from the budget optimizer.</p>}
        <p className="mp-note">CTR = tracked clicks ÷ logged impressions. ROI = producer share of ticket revenue ÷ spend (bookings × ₹{terms.avgTicketPrice} when revenue isn&apos;t logged).</p>
      </section>

      {(realloc.moves.length > 0 || groups.size > 0) && (
        <section className="mp-campaign" aria-labelledby="opt2-h">
          <div className="mp-section-head">
            <h2 id="opt2-h">What&apos;s working</h2>
            <p>Budget moves from campaigns that cost far more per {useBookings ? "booking" : "click"} than the median, and A/B results.</p>
          </div>
          {realloc.moves.length > 0 && (
            <div className="app-callout">
              <h3>Budget reallocation</h3>
              <ul className="app-list">
                {realloc.moves.map((m) => <li key={m.from + m.to}>Move about <b>{lakh(m.lakh)}</b> from <b>{m.from}</b> to <b>{m.to}</b>. {m.reason}</li>)}
              </ul>
            </div>
          )}
          {[...groups.entries()].map(([g, vs]) => {
            const best = [...vs].filter((v) => v.ctr != null).sort((a, b) => b.ctr! - a.ctr!)[0];
            return (
              <div key={g} className="mp-panel" style={{ marginTop: 12 }}>
                <h3>A/B · {g}</h3>
                <table className="app-table app-table-compact">
                  <thead><tr><th scope="col">Variant</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Clicks</th><th scope="col" className="num">CTR</th><th scope="col">vs leader</th></tr></thead>
                  <tbody>
                    {vs.map((v) => {
                      const t = best && v.id !== best.id ? abTest({ clicks: best.clicks, impressions: best.impressions }, { clicks: v.clicks, impressions: v.impressions }) : null;
                      return (
                        <tr key={v.id}>
                          <td>{v.creative || v.name}<small>{v.name}</small></td>
                          <td className="num">{num(v.impressions)}</td><td className="num">{num(v.clicks)}</td><td className="num">{v.ctr != null ? pct(v.ctr, 2) : "—"}</td>
                          <td>{best && v.id === best.id ? <span className="app-badge is-ink">Leader</span> : t ? (t.significant ? <span className="app-neg">{t.lift != null ? `${Math.round(t.lift * 100)}%` : ""} · significant (p={t.pValue.toFixed(3)})</span> : <span className="app-muted">not significant yet (p={t.pValue.toFixed(2)})</span>) : <span className="app-muted">log impressions</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </section>
      )}

      <section className="mp-campaign" aria-labelledby="new-h">
        <div className="mp-section-head">
          <h2 id="new-h">Add a campaign</h2>
          <p>Every campaign gets a tracking link. Give two campaigns the same A/B group to compare creatives.</p>
        </div>
        <details className="fr-add">
          <summary>+ New campaign</summary>
          <ActionForm action={createCampaign} submit="Create campaign" reset>
            <input type="hidden" name="filmId" value={id} />
            <label className="app-grow"><span>Name</span><input name="name" required maxLength={120} placeholder="Pune college fest takeover" /></label>
            <label><span>Channel</span><select name="channel">{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}<option value="other">Other</option></select></label>
            <label><span>City</span><input name="city" list="camp-cities" placeholder="All India" /></label>
            <label className="app-narrow"><span>Budget ₹L</span><input name="plannedLakh" type="number" step="0.01" min="0" required /></label>
            {partnersForCampaign.length > 0 && <label><span>Creator / agency</span><select name="partnerId"><option value="">—</option>{partnersForCampaign.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
            <label className="app-wide"><span>Booking link (destination)</span><input name="destinationUrl" type="url" placeholder="https://… ticketing page for this film and city" /></label>
            <label><span>A/B group</span><input name="variantGroup" maxLength={60} placeholder="e.g. thumbnail test" /></label>
            <label className="app-wide"><span>Creative / variant</span><input name="creative" maxLength={300} placeholder="e.g. Thumbnail B: lead actor close-up" /></label>
            <label className="app-narrow"><span>Deliverables</span><input name="deliverablesTotal" type="number" min="0" /></label>
            <label className="app-narrow"><span>Start</span><input name="startDay" type="date" /></label>
            <label className="app-narrow"><span>End</span><input name="endDay" type="date" /></label>
          </ActionForm>
        </details>
        <datalist id="camp-cities">{CITIES.map((c) => <option key={c.city} value={c.city} />)}</datalist>
      </section>
    </>
  );
}
