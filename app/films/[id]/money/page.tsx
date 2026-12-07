import { requireUser } from "@/lib/auth";
import { getFilmDetailCached } from "@/lib/queries";
import { getFinancials, getCampaigns, listPartners } from "@/lib/workspace";
import {
  scenarios, breakEven, toDate, waterfall, producerShareOfGross, lineCost, isMarketing, bookingsValue,
  COST_CATEGORIES, REVENUE_KINDS,
} from "@/lib/analytics/finance";
import ActionForm from "@/components/app/ActionForm";
import { HBars, Waterfall } from "@/components/viz";
import { quickSetup, addCost, setCostActual, deleteCost, addRevenue, setRevenueStatus, deleteRevenue, saveTerms } from "@/app/actions/workspace";
import { cr, lakh } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Money — MoviePulse" };

export default async function MoneyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const d = (await getFilmDetailCached(id))!;
  const fin = await getFinancials(user.id, id);
  const camps = await getCampaigns(user.id, id);
  const brands = await listPartners("brand");
  const { terms, costs, revenue } = fin;
  const forecast = d.latest?.forecastLowCr != null ? { low: d.latest.forecastLowCr, high: d.latest.forecastHighCr! } : null;
  const sc = scenarios({ costs, revenue, terms, forecast, expectedLifetimeCr: fin.expectedLifetimeCr });
  const be = breakEven(costs, revenue, terms);
  const actual = toDate(d.box, d.film.releaseDate, terms);
  const expected = sc.find((s) => s.key === "expected")!;
  const marketingBudget = costs.filter((c) => isMarketing(c.category)).reduce((a, c) => a + lineCost(c), 0);
  const spentLakh = camps.reduce((a, c) => a + c.spentLakh, 0);
  const plannedLakh = camps.reduce((a, c) => a + c.plannedLakh, 0);
  const bookings = camps.reduce((a, c) => a + c.bookings, 0);
  const ticketLakh = camps.reduce((a, c) => a + (c.revenueLakh ?? 0), 0) || bookingsValue(bookings, terms).grossLakh;
  const attributedProducerLakh = ticketLakh * producerShareOfGross(terms);
  const wf = expected.lifetimeGrossCr != null ? waterfall(expected.lifetimeGrossCr, terms) : null;

  return (
    <>
      <section className="mp-campaign" aria-labelledby="money-h">
        <div className="mp-section-head">
          <h2 id="money-h">Profitability</h2>
          <p>Gross, distributor share, producer receipts and profit are different numbers. Everything here works in producer receipts, after GST and exhibitor share.</p>
        </div>

        {!fin.hasSetup ? (
          <div className="app-callout">
            <h3>Start with two numbers</h3>
            <p>Enter the production and marketing budgets. MoviePulse works out the total investment, the gross needed to break even and profit scenarios from this film&apos;s forecast. You can break the budget down later.</p>
            <ActionForm action={quickSetup} submit="Calculate">
              <input type="hidden" name="filmId" value={id} />
              <label><span>Production budget (₹ Cr)</span><input name="production" type="number" step="0.01" min="0" inputMode="decimal" placeholder="15" required /></label>
              <label><span>Marketing budget (₹ Cr)</span><input name="marketing" type="number" step="0.01" min="0" inputMode="decimal" placeholder="3" required /></label>
            </ActionForm>
          </div>
        ) : (
          <>
            <div className="mp-kpis" aria-label="Headline numbers">
              <div className="mp-kpi">
                <span className="mp-kpi-label">Total investment</span>
                <span className="mp-kpi-value">{cr(be.investmentCr, 2)}</span>
                <span className="mp-kpi-note">{costs.length} budget lines · actual where entered</span>
              </div>
              <div className="mp-kpi">
                <span className="mp-kpi-label">Break-even gross</span>
                <span className="mp-kpi-value">{cr(be.grossNeededCr)}</span>
                <span className="mp-kpi-note">Lifetime all-India gross · producer keeps ≈{be.producerSharePct}% of gross</span>
              </div>
              <div className="mp-kpi">
                <span className="mp-kpi-label">Expected profit</span>
                <span className={`mp-kpi-value ${expected.profitCr != null && expected.profitCr < 0 ? "app-neg" : ""}`}>{expected.profitCr != null ? cr(expected.profitCr) : "—"}</span>
                <span className="mp-kpi-note">{expected.roiPct != null ? `${expected.roiPct}% return on investment` : "Needs a forecast or your expected lifetime gross"}</span>
              </div>
              <div className="mp-kpi">
                <span className="mp-kpi-label">Recovered before release</span>
                <span className="mp-kpi-value">{be.recoveredByDealsPct}%</span>
                <span className="mp-kpi-note">{cr(be.recoveredByDealsCr)} from signed or received deals</span>
              </div>
            </div>

            {actual.days > 0 && (
              <div className="app-callout">
                <h3>So far in cinemas</h3>
                <p>{cr(actual.grossCr)} gross over {actual.days} days has returned about <b>{cr(actual.receiptsCr)}</b> to the producer. That is {be.grossNeededCr > 0 ? Math.min(100, Math.round((actual.grossCr / be.grossNeededCr) * 100)) : 100}% of the way to the break-even gross.</p>
              </div>
            )}

            <div className="mp-spot-grid app-grid-2-1">
              <div className="mp-panel">
                <h3>Scenarios</h3>
                <div className="app-scroll">
                  <table className="app-table app-table-compact">
                    <thead><tr><th scope="col">Case</th><th scope="col" className="num">Lifetime gross</th><th scope="col" className="num">Theatrical receipts</th><th scope="col" className="num">Other deals</th><th scope="col" className="num">Profit</th><th scope="col" className="num">ROI</th><th scope="col" className="num">₹ back per ₹1 marketing</th></tr></thead>
                    <tbody>
                      {sc.map((s) => (
                        <tr key={s.key}>
                          <td>{s.label}{s.openingCr != null && <small>opening ₹{s.openingCr} Cr × {terms.lifetimeMultiple[s.key]}</small>}</td>
                          <td className="num">{cr(s.lifetimeGrossCr)}</td>
                          <td className="num">{cr(s.theatricalReceiptsCr)}</td>
                          <td className="num">{cr(s.nonTheatricalCr)}</td>
                          <td className={`num ${s.profitCr != null && s.profitCr < 0 ? "app-neg" : "app-pos"}`}>{cr(s.profitCr)}</td>
                          <td className="num">{s.roiPct != null ? `${s.roiPct}%` : "—"}</td>
                          <td className="num">{s.marketingPerRupee != null ? `₹${s.marketingPerRupee}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mp-note">
                  {fin.expectedLifetimeCr != null ? `Based on your expected lifetime gross of ₹${fin.expectedLifetimeCr} Cr (worst 60%, best 150%).` : forecast ? "Based on the opening-weekend forecast range and lifetime multiples below." : "Add trailer data for a forecast, or enter your own expected lifetime gross in the assumptions."} The worst case only counts signed or received deals.
                </p>
              </div>
              <div className="mp-panel">
                <h3>Profit by case</h3>
                {sc.some((s) => s.profitCr != null) ? (
                  <HBars format={(v) => cr(v)} rows={sc.filter((s) => s.profitCr != null).map((s) => ({ label: s.label, value: s.profitCr!, tone: s.profitCr! < 0 ? "red" : "ink" }))} />
                ) : <p className="app-empty">No revenue estimate yet.</p>}
              </div>
            </div>

            {wf && (
              <div className="mp-panel" style={{ marginTop: 18 }}>
                <h3>Where the expected gross goes</h3>
                <Waterfall steps={wf} />
                <p className="mp-note">GST {terms.gstPct}% · distributor share {terms.distributorSharePct.join(" / ")}% of net in weeks 1, 2, 3 and 4+ · commission {terms.distributorCommissionPct}%.</p>
              </div>
            )}
          </>
        )}
      </section>

      {fin.hasSetup && (
        <section className="mp-campaign" aria-labelledby="mkt-h">
          <div className="mp-section-head">
            <h2 id="mkt-h">Marketing spend vs revenue</h2>
            <p>Campaign spend and the ticket revenue campaigns brought in, from the Campaigns tab.</p>
          </div>
          <dl className="app-kv">
            <dt>Marketing budget</dt><dd>{cr(marketingBudget, 2)}</dd>
            <dt>Planned in campaigns</dt><dd>{lakh(plannedLakh)} {marketingBudget > 0 && <span className="app-muted">({Math.round((plannedLakh / 100 / marketingBudget) * 100)}% of budget)</span>}</dd>
            <dt>Spent so far</dt><dd>{lakh(spentLakh)}</dd>
            <dt>Bookings from campaigns</dt><dd>{bookings.toLocaleString("en-IN")} tickets · {lakh(ticketLakh)} gross</dd>
            <dt>Producer share of that</dt><dd>{lakh(attributedProducerLakh)} {spentLakh > 0 && <span className={attributedProducerLakh >= spentLakh ? "app-pos" : "app-neg"}>· ₹{(attributedProducerLakh / spentLakh).toFixed(2)} back per ₹1 spent</span>}</dd>
            <dt>Expected revenue per ₹1 of marketing</dt><dd>{expected.marketingPerRupee != null ? `₹${expected.marketingPerRupee}` : "—"}</dd>
          </dl>
        </section>
      )}

      <section className="mp-campaign" aria-labelledby="budget-h">
        <div className="mp-section-head">
          <h2 id="budget-h">Budget</h2>
          <p>Planned vs actual cost. Each line counts at its actual once one is entered.</p>
        </div>
        {costs.length > 0 && (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Line</th><th scope="col" className="num">Planned</th><th scope="col">Actual</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {costs.map((c) => (
                <tr key={c.id}>
                  <td>{c.label}<small>{c.category}</small></td>
                  <td className="num">{cr(c.plannedCr, 2)}</td>
                  <td>
                    <ActionForm action={setCostActual} submit="Save" className="app-inline" buttonClass="mp-bracket app-linkbtn" pendingText="…">
                      <input type="hidden" name="id" value={c.id} />
                      <label className="sr-only" htmlFor={`act-${c.id}`}>Actual for {c.label}</label>
                      <input id={`act-${c.id}`} name="actualCr" type="number" step="0.01" min="0" defaultValue={c.actualCr ?? ""} placeholder="₹ Cr" style={{ width: 110 }} />
                    </ActionForm>
                  </td>
                  <td><form action={deleteCost}><input type="hidden" name="id" value={c.id} /><button className="mp-bracket app-linkbtn">Delete</button></form></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>Total investment</td><td className="num">{cr(costs.reduce((a, c) => a + c.plannedCr, 0), 2)}</td><td>{cr(be.investmentCr, 2)} counting actuals</td><td /></tr></tfoot>
          </table>
        )}
        <details className="fr-add">
          <summary>+ Add budget line</summary>
          <ActionForm action={addCost} submit="Add line" reset>
            <input type="hidden" name="filmId" value={id} />
            <label><span>Category</span><select name="category">{COST_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="app-grow"><span>Label</span><input name="label" maxLength={120} placeholder="e.g. VFX, lead cast fees" required /></label>
            <label className="app-narrow"><span>Planned ₹ Cr</span><input name="plannedCr" type="number" step="0.01" min="0" required /></label>
            <label className="app-narrow"><span>Actual ₹ Cr</span><input name="actualCr" type="number" step="0.01" min="0" /></label>
          </ActionForm>
        </details>
      </section>

      <section className="mp-campaign" aria-labelledby="rev-h">
        <div className="mp-section-head">
          <h2 id="rev-h">Revenue streams</h2>
          <p>OTT, satellite, music, overseas and brand deals, as the amount the producer receives. Move each from expected to signed to received.</p>
        </div>
        {revenue.length > 0 && (
          <table className="app-table app-table-compact">
            <thead><tr><th scope="col">Stream</th><th scope="col" className="num">Amount</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {revenue.map((r) => (
                <tr key={r.id}>
                  <td>{r.label}<small>{REVENUE_KINDS[r.kind as keyof typeof REVENUE_KINDS] ?? r.kind}{r.partnerName ? ` · ${r.partnerName}` : ""}</small></td>
                  <td className="num">{cr(r.amountCr, 2)}</td>
                  <td>
                    <div className="app-filters">
                      {(["expected", "signed", "received"] as const).map((s) => (
                        <form key={s} action={setRevenueStatus}>
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value={s} />
                          <button className={`app-chip ${r.status === s ? "is-on" : ""}`} aria-pressed={r.status === s}>{s}</button>
                        </form>
                      ))}
                    </div>
                  </td>
                  <td><form action={deleteRevenue}><input type="hidden" name="id" value={r.id} /><button className="mp-bracket app-linkbtn">Delete</button></form></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>Total</td><td className="num">{cr(revenue.reduce((a, r) => a + r.amountCr, 0), 2)}</td><td>{cr(revenue.filter((r) => r.status !== "expected").reduce((a, r) => a + r.amountCr, 0), 2)} signed or received</td><td /></tr></tfoot>
          </table>
        )}
        <details className="fr-add">
          <summary>+ Add revenue stream</summary>
          <ActionForm action={addRevenue} submit="Add stream" reset>
            <input type="hidden" name="filmId" value={id} />
            <label><span>Type</span><select name="kind">{Object.entries(REVENUE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="app-grow"><span>Label (optional)</span><input name="label" maxLength={120} placeholder="e.g. Streaming platform, 8-week window" /></label>
            <label className="app-narrow"><span>₹ Cr</span><input name="amountCr" type="number" step="0.01" min="0" required /></label>
            <label><span>Status</span><select name="status"><option value="expected">Expected</option><option value="signed">Signed</option><option value="received">Received</option></select></label>
            {brands.length > 0 && <label><span>Brand partner</span><select name="partnerId"><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          </ActionForm>
        </details>
      </section>

      <section className="mp-campaign" aria-labelledby="terms-h">
        <div className="mp-section-head">
          <h2 id="terms-h">Assumptions</h2>
          <p>GST {terms.gstPct}% · distributor share {terms.distributorSharePct.join(" / ")}% in weeks 1–4+ · lifetime = opening × {terms.lifetimeMultiple.worst} / {terms.lifetimeMultiple.expected} / {terms.lifetimeMultiple.best} · ticket ₹{terms.avgTicketPrice}. Replace these with your contract terms.</p>
        </div>
        <details className="fr-add">
          <summary>Edit revenue-share assumptions</summary>
          <ActionForm action={saveTerms} submit="Save assumptions">
            <input type="hidden" name="filmId" value={id} />
            <label className="app-narrow"><span>GST %</span><input name="gstPct" type="number" step="0.1" min="0" max="40" defaultValue={terms.gstPct} required /></label>
            <label className="app-narrow"><span>Dist. share wk 1 %</span><input name="w1" type="number" step="0.5" min="0" max="100" defaultValue={terms.distributorSharePct[0]} required /></label>
            <label className="app-narrow"><span>Wk 2 %</span><input name="w2" type="number" step="0.5" min="0" max="100" defaultValue={terms.distributorSharePct[1]} required /></label>
            <label className="app-narrow"><span>Wk 3 %</span><input name="w3" type="number" step="0.5" min="0" max="100" defaultValue={terms.distributorSharePct[2]} required /></label>
            <label className="app-narrow"><span>Wk 4+ %</span><input name="w4" type="number" step="0.5" min="0" max="100" defaultValue={terms.distributorSharePct[3]} required /></label>
            <label className="app-narrow"><span>Dist. commission %</span><input name="commission" type="number" step="0.5" min="0" max="50" defaultValue={terms.distributorCommissionPct} required /></label>
            <label className="app-narrow"><span>Worst ×</span><input name="worst" type="number" step="0.1" min="1" max="10" defaultValue={terms.lifetimeMultiple.worst} required /></label>
            <label className="app-narrow"><span>Expected ×</span><input name="expected" type="number" step="0.1" min="1" max="10" defaultValue={terms.lifetimeMultiple.expected} required /></label>
            <label className="app-narrow"><span>Best ×</span><input name="best" type="number" step="0.1" min="1" max="15" defaultValue={terms.lifetimeMultiple.best} required /></label>
            <label className="app-narrow"><span>Avg ticket ₹</span><input name="ticket" type="number" step="1" min="30" max="3000" defaultValue={terms.avgTicketPrice} required /></label>
            <label><span>Your expected lifetime gross ₹ Cr (optional)</span><input name="expectedLifetimeCr" type="number" step="0.1" min="0" defaultValue={fin.expectedLifetimeCr ?? ""} /></label>
          </ActionForm>
        </details>
        <p className="mp-note">Multiples turn the opening-weekend forecast into lifetime gross. Distributor share is the part of net collections that goes to the distributor; the exhibitor keeps the rest.</p>
      </section>
    </>
  );
}
