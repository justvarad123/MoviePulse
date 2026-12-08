import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// A blank ticket-sales report in the shape MoviePulse reads best. The sample rows are
// illustrative and should be replaced with the real report.
const CSV = [
  "Show Date,City,Cinema,Screens,Shows,Capacity,Tickets Sold,Occupancy %,Gross",
  "18/12/2026,Pune,Example Multiplex Kothrud,2,8,1840,1203,65.4,301500",
  "18/12/2026,Mumbai,Example Cinemas Andheri,3,12,2900,1450,50.0,435000",
  "19/12/2026,Pune,Example Multiplex Kothrud,2,8,1840,980,53.3,245000",
].join("\r\n") + "\r\n";

export async function GET() {
  if (!(await getCurrentUser())) return new Response("Sign in first", { status: 401 });
  return new Response(CSV, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="moviepulse-ticket-sales-template.csv"', "cache-control": "no-store" },
  });
}
