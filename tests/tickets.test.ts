import { describe, it, expect } from "vitest";
import {
  parseDate, parseNumber, parseReport, splitDelimited, mapHeaders,
  latestPerShowDay, dailyActuals, advancePace, buzzVsBookings, byCity, showAdvice, type StoredRow,
} from "@/lib/analytics/tickets";

describe("reading reports", () => {
  it("reads Indian date formats day-first", () => {
    expect(parseDate("18/12/2026")).toBe("2026-12-18");
    expect(parseDate("18-12-26")).toBe("2026-12-18");
    expect(parseDate("2026-12-18")).toBe("2026-12-18");
    expect(parseDate("18-Dec-2026")).toBe("2026-12-18");
    expect(parseDate("Fri, 18 Dec 2026")).toBe("2026-12-18");
    expect(parseDate("Dec 18, 2026")).toBe("2026-12-18");
    expect(parseDate(46374)).toBe("2026-12-18"); // Excel serial
    expect(parseDate(new Date(Date.UTC(2026, 11, 18)))).toBe("2026-12-18");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });

  it("reads Indian number formats", () => {
    expect(parseNumber("1,23,456")).toBe(123456);
    expect(parseNumber("₹ 3,01,500")).toBe(301500);
    expect(parseNumber("65.4%")).toBe(65.4);
    expect(parseNumber("12.5 L")).toBe(1_250_000);
    expect(parseNumber("1.2 Cr")).toBe(12_000_000);
    expect(parseNumber("-")).toBeNull();
  });

  it("splits CSV with quotes and TSV pasted from a spreadsheet", () => {
    expect(splitDelimited('a,b\r\n"Pune, MH",2\n')).toEqual([["a", "b"], ["Pune, MH", "2"]]);
    expect(splitDelimited("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("maps the header names partners use; 'seats sold' is tickets, not capacity", () => {
    const c = mapHeaders(["Show Date", "City Name", "Theatre", "Seats Sold", "Total Seats", "Occ %", "Gross Collection (excl GST)"]);
    expect(c).toMatchObject({ showDate: 0, city: 1, cinema: 2, tickets: 3, seats: 4, occupancy: 5, gross: 6 });
  });

  it("finds the header under a title block, skips totals, and derives occupancy", () => {
    const t = [
      ["Daily Sales Report"], ["Film: Example"], [],
      ["Date", "City", "Cinema", "Shows", "Capacity", "Tickets", "Gross"],
      ["18/12/2026", "Bangalore", "A", "4", "1000", "600", "1.5 L"],
      ["18/12/2026", "Pune", "B", "2", "400", "100", "30000"],
      ["Total", "", "", "6", "1400", "700", ""],
      ["bad date", "Pune", "C", "1", "100", "10", ""],
    ];
    const r = parseReport(t, "rupees");
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ showDate: "2026-12-18", city: "Bengaluru", occupancyPct: 60, grossInr: 150000 });
    expect(r.rows[1]).toMatchObject({ grossInr: 30000, occupancyPct: 25 });
    expect(r.skipped).toEqual([{ line: 8, reason: "Unreadable show date" }]);
  });

  it("applies the gross unit to plain numbers only", () => {
    const r = parseReport([["Date", "City", "Tickets", "Gross"], ["18/12/2026", "Pune", "10", "2.5"]], "lakh");
    expect(r.rows[0].grossInr).toBe(250000);
  });

  it("rejects impossible numbers and explains a missing header", () => {
    expect(parseReport([["Date", "City", "Occupancy"], ["18/12/2026", "Pune", "140"]]).skipped[0].reason).toBe("Numbers out of range");
    expect(parseReport([["Name", "Value"], ["a", "1"]]).skipped[0].reason).toMatch(/header row/);
  });
});

const row = (reportDay: string, showDate: string, city: string, tickets: number, seats = 1000, extra: Partial<StoredRow> = {}): StoredRow => ({
  reportDay, showDate, city, cinema: "", screens: null, shows: 4, seats, tickets, grossInr: tickets * 250, occupancyPct: (tickets / seats) * 100, ...extra,
});

describe("analysis", () => {
  const rows: StoredRow[] = [
    // advance snapshots for opening day 2026-12-18
    row("2026-12-15", "2026-12-18", "Pune", 100), row("2026-12-15", "2026-12-18", "Mumbai", 300),
    row("2026-12-16", "2026-12-18", "Pune", 180), row("2026-12-16", "2026-12-18", "Mumbai", 420),
    // actuals
    row("2026-12-18", "2026-12-18", "Pune", 700), row("2026-12-18", "2026-12-18", "Mumbai", 900),
    row("2026-12-19", "2026-12-18", "Pune", 720), // a later, corrected report for day 1
    row("2026-12-19", "2026-12-19", "Pune", 300), row("2026-12-19", "2026-12-19", "Mumbai", 100),
  ];

  it("uses the latest report for each show day", () => {
    const adv = latestPerShowDay(rows, { advanceOnly: true });
    expect(adv.map((r) => r.reportDay)).toEqual(["2026-12-16", "2026-12-16"]);
  });

  it("builds the opening-day pace from each advance snapshot", () => {
    expect(advancePace(rows, "2026-12-18").map((p) => [p.daysBefore, p.tickets])).toEqual([[3, 400], [2, 600]]);
  });

  it("totals actuals per day with day-on-day change", () => {
    const d = dailyActuals(rows);
    expect(d.map((x) => [x.day, x.tickets, x.changePct])).toEqual([["2026-12-18", 720, null], ["2026-12-19", 400, -44]]);
    // Day 1's latest report only has Pune (the corrected file), so occupancy is Pune's
    expect(d[0].occupancyPct).toBe(72);
  });

  it("flags cities where buzz runs ahead of bookings", () => {
    const cities = byCity(latestPerShowDay(rows, { advanceOnly: true }));
    const gaps = buzzVsBookings(cities, [{ city: "Pune", buzz: 90 }, { city: "Mumbai", buzz: 40 }]);
    expect(gaps.find((g) => g.city === "Pune")).toMatchObject({ signal: "push", bookingShare: 30, buzzShare: 69.2 });
    expect(gaps.find((g) => g.city === "Mumbai")?.signal).toBe("strong");
  });

  it("advises on shows from occupancy", () => {
    expect(showAdvice(80).signal).toBe("add");
    expect(showAdvice(10).signal).toBe("cut");
    expect(showAdvice(40).signal).toBe("hold");
  });
});
