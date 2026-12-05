"use strict";
// Release 2 client-side math: position size, risk:reward bar, journal R-multiples, daily loss guard,
// CSV export and setup ordering. Pure functions extracted from index.html (no browser).
const test = require("node:test");
const assert = require("node:assert/strict");
const { readCurrent, load } = require("./helpers/extract");

const M = load(readCurrent(), ["psNum", "psCalc", "rrGeometry", "jResult", "jStats", "dailyGuard", "csvCell", "journalCSV", "setupSort", "setupFilter"]);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test("psNum parses plain and comma numbers, rejects junk", () => {
  assert.equal(M.psNum("1,000.5"), 1000.5);
  assert.equal(M.psNum(" 42 "), 42);
  assert.equal(M.psNum(""), null);
  assert.equal(M.psNum("abc"), null);
  assert.equal(M.psNum(null), null);
  assert.equal(M.psNum(true), null);
});

test("long: 1% of 1000 risked with stop 2% below entry", () => {
  const r = M.psCalc({ capital: "1000", riskPct: "1", entry: "100", stop: "98" });
  assert.equal(r.ok, true);
  assert.equal(r.side, "long");
  near(r.riskAmount, 10);
  near(r.perUnit, 2);
  near(r.qty, 5);
  near(r.positionValue, 500);
  near(r.margin, 500);
  near(r.stopPct, 2);
  assert.deepEqual(r.rTargets.map(x => x.price), [102, 104, 106]);
  assert.deepEqual(r.rTargets.map(x => x.gain), [10, 20, 30]);
  assert.deepEqual(r.warnings, []);
});

test("short: stop above entry, leverage divides margin only", () => {
  const r = M.psCalc({ capital: 2000, riskPct: 0.5, entry: 50, stop: 52.5, leverage: 5 });
  assert.equal(r.side, "short");
  near(r.riskAmount, 10);
  near(r.qty, 4);
  near(r.positionValue, 200);
  near(r.margin, 40);
  near(r.buyingPower, 10000);
  assert.deepEqual(r.rTargets.map(x => x.price), [47.5, 45, 42.5]);
});

test("leverage never changes the quantity or the risk amount", () => {
  const a = M.psCalc({ capital: 1000, riskPct: 1, entry: 100, stop: 95, leverage: 1 });
  const b = M.psCalc({ capital: 1000, riskPct: 1, entry: 100, stop: 95, leverage: 20 });
  near(a.qty, b.qty);
  near(a.riskAmount, b.riskAmount);
  near(b.margin, a.margin / 20);
});

test("plan targets are expressed in R from entry and stop", () => {
  const r = M.psCalc({ capital: 1000, riskPct: 1, entry: 100, stop: 98, targets: [104, 101, "x", -1] });
  assert.deepEqual(r.planTargets.map(x => x.price), [104, 101]);
  near(r.planTargets[0].r, 2);
  near(r.planTargets[1].r, 0.5);
  const s = M.psCalc({ capital: 1000, riskPct: 1, entry: 100, stop: 102, targets: [96] });
  near(s.planTargets[0].r, 2);
});

test("short R targets below zero are dropped", () => {
  const r = M.psCalc({ capital: 1000, riskPct: 1, entry: 1, stop: 1.5 });
  assert.deepEqual(r.rTargets.map(x => x.r), [1]);
});

test("validation errors instead of numbers", () => {
  assert.equal(M.psCalc({}).ok, false);
  assert.equal(M.psCalc({ capital: 0, riskPct: 1, entry: 1, stop: 0.9 }).ok, false);
  assert.equal(M.psCalc({ capital: 100, riskPct: 0, entry: 1, stop: 0.9 }).ok, false);
  assert.equal(M.psCalc({ capital: 100, riskPct: 101, entry: 1, stop: 0.9 }).ok, false);
  assert.equal(M.psCalc({ capital: 100, riskPct: 1, entry: 1, stop: 1 }).ok, false);
  assert.equal(M.psCalc({ capital: 100, riskPct: 1, entry: 1, stop: 0.9, leverage: 0.5 }).ok, false);
  assert.equal(M.psCalc({ capital: 100, riskPct: 1, entry: 1, stop: 0.9, leverage: 200 }).ok, false);
  const e = M.psCalc({ capital: "abc", riskPct: 1, entry: 1, stop: 0.9 });
  assert.ok(e.errors.some(x => /capital/i.test(x)));
});

test("warnings: unaffordable margin, stop beyond leverage buffer, high risk %", () => {
  const a = M.psCalc({ capital: 100, riskPct: 1, entry: 100, stop: 99.9 }); // qty 10 -> value 1000 > 100
  assert.ok(a.warnings.some(w => /not affordable/.test(w)));
  const b = M.psCalc({ capital: 1000, riskPct: 1, entry: 100, stop: 90, leverage: 10 }); // 10% stop vs ~10% buffer
  assert.ok(b.warnings.some(w => /margin/.test(w) && /10x/.test(w)));
  const c = M.psCalc({ capital: 1000, riskPct: 5, entry: 100, stop: 90 });
  assert.ok(c.warnings.some(w => /2%/.test(w)));
  for (const w of a.warnings.concat(b.warnings, c.warnings)) assert.doesNotMatch(w, /buy now|guarantee|profit/i);
});

test("rrGeometry: fractions and ratio, wrong-side target", () => {
  const g = M.rrGeometry(100, 98, 106);
  near(g.ratio, 3);
  near(g.riskFrac, 0.25);
  near(g.rewardFrac, 0.75);
  const s = M.rrGeometry(100, 102, 96);
  near(s.ratio, 2);
  assert.equal(M.rrGeometry(100, 98, 99).ratio, null);
  assert.equal(M.rrGeometry(100, 100, 106), null);
  assert.equal(M.rrGeometry("x", 98, 106), null);
});

test("journal R and PnL for long and short trades", () => {
  const l = M.jResult({ side: "long", entry: 100, stop: 98, exit: 104, qty: 5 });
  near(l.r, 2); near(l.pnl, 20);
  const ls = M.jResult({ side: "long", entry: 100, stop: 98, exit: 98, qty: 5 });
  near(ls.r, -1); near(ls.pnl, -10);
  const s = M.jResult({ side: "short", entry: 50, stop: 52.5, exit: 45, qty: 4 });
  near(s.r, 2); near(s.pnl, 20);
  assert.equal(M.jResult({ side: "long", entry: 100, stop: 98, exit: null }), null);
});

test("journal stats: win rate, total/avg R, today's PnL", () => {
  const day = 1_000_000;
  const T = [
    { side: "long", entry: 100, stop: 98, exit: 104, qty: 5, closedAt: day + 10 },   // +2R, +20
    { side: "long", entry: 100, stop: 98, exit: 98, qty: 5, closedAt: day + 20 },    // -1R, -10
    { side: "short", entry: 50, stop: 52.5, exit: 52.5, qty: 4, closedAt: day - 10 }, // -1R yesterday
    { side: "long", entry: 10, stop: 9, exit: null, qty: 1 },                         // open
  ];
  const st = M.jStats(T, day);
  assert.equal(st.open, 1); assert.equal(st.closed, 3); assert.equal(st.wins, 1); assert.equal(st.losses, 2);
  near(st.winRate, 1 / 3); near(st.totalR, 0); near(st.avgR, 0); near(st.best, 2); near(st.worst, -1);
  near(st.todayR, 1); near(st.todayPnl, 10);
  assert.equal(M.jStats([], day).winRate, null);
});

test("daily guard: limit, used, hit", () => {
  const g = M.dailyGuard(1000, 3, -15);
  near(g.limit, 30); near(g.used, 15); near(g.remaining, 15); near(g.frac, 0.5); assert.equal(g.hit, false);
  const h = M.dailyGuard("1000", "3", -45);
  assert.equal(h.hit, true); near(h.frac, 1); near(h.remaining, 0);
  near(M.dailyGuard(1000, 3, 50).used, 0); // a winning day uses none of the limit
  assert.equal(M.dailyGuard("", 3, -10), null);
  assert.equal(M.dailyGuard(1000, 0, -10), null);
});

test("CSV export escapes quotes, commas and formula prefixes", () => {
  assert.equal(M.csvCell('a,"b"'), '"a,""b"""');
  assert.equal(M.csvCell("=SUM(A1)"), "\"'=SUM(A1)\"");
  assert.equal(M.csvCell(null), "");
  const csv = M.journalCSV([{ sym: "BTC", side: "long", tf: "1h", entry: 100, stop: 98, exit: 104, qty: 5, risk: 10, openedAt: 0, closedAt: 1000, note: "x, y" }]);
  const [head, row] = csv.split("\n");
  assert.match(head, /^opened,closed,coin,side/);
  assert.match(row, /,BTC,long,1h,100,98,104,5,10,2\.00,20\.00,"x, y"$/);
});

test("setup ordering: MTF alignment, then fresh, then score; filters", () => {
  const I = [
    { sym: "AAA", side: "bull", kind: "in", score: 80, fresh: false, mtf: 1, age: 5, dist: 0 },
    { sym: "BBB", side: "bear", kind: "in", score: 50, fresh: true, mtf: 3, age: 9, dist: 0 },
    { sym: "CCC", side: "bull", kind: "in", score: 60, fresh: true, mtf: 1, age: 2, dist: 0 },
    { sym: "DDD", side: "bull", kind: "near", score: 90, fresh: true, mtf: null, age: 1, dist: 1.2 },
  ];
  assert.deepEqual(M.setupSort(I, "best").map(x => x.sym), ["BBB", "CCC", "AAA", "DDD"]);
  assert.deepEqual(M.setupSort(I, "score").map(x => x.sym), ["DDD", "AAA", "CCC", "BBB"]);
  assert.deepEqual(M.setupSort(I, "newest").map(x => x.sym), ["DDD", "CCC", "AAA", "BBB"]);
  assert.deepEqual(M.setupFilter(I, {}).map(x => x.sym), ["AAA", "BBB", "CCC"]);
  assert.deepEqual(M.setupFilter(I, { near: true, side: "bull" }).map(x => x.sym), ["AAA", "CCC", "DDD"]);
  assert.deepEqual(M.setupFilter(I, { freshOnly: true }).map(x => x.sym), ["BBB", "CCC"]);
  assert.deepEqual(M.setupFilter(I, { mtfMin: 2 }).map(x => x.sym), ["BBB"]);
  assert.deepEqual(M.setupFilter(I, { watchOnly: true, watch: ["CCC"] }).map(x => x.sym), ["CCC"]);
  assert.equal(I[0].sym, "AAA", "sort does not mutate input");
});
