"use strict";
// Release 5: chart-level targets, risk checks, setup read, paper/replay fill maths and the auto backtest.
// Pure functions extracted from index.html; engine functions are loaded unchanged and only called.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readCurrent, load } = require("./helpers/extract");
const { ENGINE } = require("./helpers/engine");
const { FIXTURES } = require("./helpers/fixtures");

const R5 = ["TA_EXT", "TA_MIN_RR", "RK_DEF_FEE", "RK_DEF_SLIP", "taLevels", "taPlanCore", "taPlan", "taShort", "rkEma", "rkTrend", "rkRoundNear", "RK_ATR_HI", "rkUsd", "rkChecks", "rkCount",
  "wyStrength", "wyExplain", "ptDir", "ptPnl", "ptHitPrice", "ptFillPrice", "ptFillBar", "ptHitBar", "ptLeg", "ptManageBar", "ptFinal", "ptOpenPnl", "ptStreak", "ptStats", "ptReview",
  "PT_MAX_OPEN", "PT_DAY_LIMIT_R", "ptRules", "btInit", "btClose", "btStep", "btRun"];
const X = load(readCurrent(), ENGINE.concat(["positionCandidates"], R5), "");
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + " != " + b);

test("TA targets: next unbroken levels beyond the zone, 0.5 ATR apart, then ATR extensions", () => {
  const zone = { bot: 98, top: 100 }, stop = 96; // mid 99, risk 3
  const levels = [{ p: 99.2, src: "swing high" }, { p: 103, src: "swing high" }, { p: 103.3, src: "equal highs", eq: true }, { p: 108, src: "swing high" }];
  const T = X.taPlanCore({ side: "bull", zone, stop, atr: 2, levels, costPct: 0 });
  // 99.2 is within 0.5 ATR of the mid and inside the zone; 103.3 is within 0.5 ATR of 103; the ATR fill (4.5x = 108) is not
  // 0.5 ATR beyond 108, so the next multiple (6x = 111) is used
  assert.deepEqual(T.targets.map(t => [t.price, t.src]), [[103, "swing high"], [108, "swing high"], [111, "ATR extension"]]);
  near(T.targets[0].rr, (103 - 99) / 3);
  assert.equal(T.lowRR, true); // 1.33R < 1.5
});

test("TA targets: short mirror, fill with ATR extensions when no levels exist, R:R after fees", () => {
  const T = X.taPlanCore({ side: "bear", zone: { bot: 100, top: 102 }, stop: 104, atr: 1, levels: [], costPct: 0.3 });
  assert.deepEqual(T.targets.map(t => t.price), [101 - 2, 101 - 3, 101 - 4.5]);
  assert.ok(T.targets.every(t => t.src === "ATR extension"));
  near(T.targets[0].rr, 2 / 3);
  const c = 101 * 0.003;
  near(T.targets[2].rrNet, (4.5 - c) / (3 + c));
  assert.equal(X.taPlanCore({ side: "bull", zone: { bot: 1, top: 2 }, stop: 3, atr: 1, levels: [] }), null); // stop on the wrong side
});

test("taPlan uses the engine's own stop (planCore) on a real fixture, never the fixed ladder", () => {
  for (const name of Object.keys(FIXTURES)) {
    const r = X.analyse(name, null, FIXTURES[name].map(k => ({ ...k })));
    for (const side of ["bull", "bear"]) {
      const z = r[side].ob; if (!z) continue;
      const T = X.taPlan(r, side, z, 0), pc = X.planCore(r, side, z);
      if (!T) continue;
      assert.equal(T.stop, pc.slp);
      const k = side === "bull" ? 1 : -1;
      T.targets.forEach((t, i) => { assert.ok((t.price - T.mid) * k > 0); if (i) assert.ok((t.price - T.targets[i - 1].price) * k > 0); });
    }
  }
});

test("risk checks: pass / caution / fail / unavailable from mocked inputs", () => {
  const plan = X.taPlanCore({ side: "bull", zone: { bot: 98, top: 100 }, stop: 95.3, atr: 2, levels: [{ p: 106, src: "swing high" }], costPct: 0.3 });
  const base = { sym: "ETH", side: "bull", plan, price: 99, atr: 2, tf: "1h", ageMs: 30000, scanOk: true };
  const by = ch => Object.fromEntries(ch.map(c => [c.id, c.st]));
  let s = by(X.rkChecks(base));
  assert.equal(s.regime, "na"); assert.equal(s.depth, "na"); assert.equal(s.fund, "na"); assert.equal(s.fresh, "pass"); assert.equal(s.fees, "pass");
  s = by(X.rkChecks({ ...base, btc: { h1: { dir: "down" }, h4: { dir: "down" } }, htf: { h4: { dir: "down" }, d1: { dir: "up" } }, depth: { bid: 99, ask: 99.3, askDepth: 1e6, bidDepth: 1e6 },
    vol24: 3e6, fund: { rate: 0.0008 }, ageMs: 900000, days: 40, pools: [95.4] }));
  assert.deepEqual([s.regime, s.htf, s.depth, s.vol, s.fund, s.fresh, s.age, s.stop], ["caution", "caution", "caution", "caution", "caution", "fail", "caution", "caution"]);
  s = by(X.rkChecks({ ...base, depth: { bid: 99, ask: 100, askDepth: 1e6, bidDepth: 1e6 }, vol24: 5e5, scanOk: false }));
  assert.deepEqual([s.depth, s.vol, s.fresh], ["fail", "fail", "fail"]);
  s = by(X.rkChecks({ ...base, depth: { bid: 99, ask: 99.01, askDepth: 4000, bidDepth: 4000 }, posValue: 2000 }));
  assert.equal(s.depth, "caution"); // thin vs planned size
  assert.equal(X.rkRoundNear(60000), true); assert.equal(X.rkRoundNear(61234), false);
  assert.equal(X.rkTrend(Array.from({ length: 250 }, (_, i) => 100 + i)).dir, "up");
  assert.equal(X.rkTrend(Array.from({ length: 250 }, (_, i) => 400 - i)).dir, "down");
  assert.equal(X.rkTrend([1, 2, 3]), null);
});

test("setup read: deterministic bullets, summary and strength from the same input", () => {
  const plan = X.taPlanCore({ side: "bull", zone: { bot: 98, top: 100 }, stop: 95, atr: 2, levels: [{ p: 110, src: "equal highs", eq: true }], costPct: 0.3 });
  const checks = X.rkChecks({ sym: "SOL", side: "bull", plan, price: 99, atr: 2, tf: "1h", ageMs: 1000, scanOk: true, btc: { h1: { dir: "down" }, h4: { dir: "down" } } });
  const inp = { sym: "SOL", side: "bull", kind: "in", dist: 0, zone: { bot: 98, top: 100 }, tf: "1h", bos: true, tapped: false, age: 7, mtf: { aligned: 2, known: 3 }, chg24: 2.345, volRatio: 1.4, atrPct: 2.02, plan, checks };
  const a = X.wyExplain(inp), b = X.wyExplain(JSON.parse(JSON.stringify(inp)));
  assert.deepEqual(a, b);
  assert.ok(a.bullets.length >= 3 && a.bullets.length <= 5);
  assert.match(a.bullets[0], /order-block zone 98\.00–100\.0 on 1h, price in zone/);
  assert.match(a.bullets[1], /BOS/); assert.match(a.bullets[1], /2\/3 timeframes/);
  assert.match(a.bullets[2], /T1 110\.0 equal highs/);
  assert.match(a.risk, /BTC is trending down/);
  assert.match(a.summary, /^Long zone, price in zone · T1 equal highs/);
  const s = X.wyStrength({ score: 72, mtf: { aligned: 3, known: 3 }, rrNet1: 2.8, tapped: false, checks: [] });
  assert.equal(s.level, "Strong"); assert.equal(s.pts, 7);
  assert.equal(X.wyStrength({ score: 72, mtf: { aligned: 3, known: 3 }, rrNet1: 2.8, tapped: false, checks: [{ st: "fail" }] }).level, "Medium");
  assert.equal(X.wyStrength({ score: 30, rrNet1: 1.1, tapped: true, checks: [] }).level, "Weak");
  for (const w of [].concat(a.bullets, a.summary)) assert.doesNotMatch(w, /buy now|guarantee|profit/i);
});

test("replay fills: stop first when both hit in one candle, gaps, pending limit fills", () => {
  const L = { side: "long", entry: 100, stop: 95, target: 110, qty: 2 };
  assert.deepEqual(X.ptHitBar(L, { o: 100, h: 111, l: 94, c: 100 }, false), { reason: "stop (stop and target in one candle: stop assumed first)", exit: 95, both: true });
  assert.equal(X.ptHitBar(L, { o: 93, h: 96, l: 92, c: 94 }, false).exit, 93); // gap past stop exits at the open
  assert.equal(X.ptHitBar(L, { o: 93, h: 96, l: 92, c: 94 }, true).exit, 95); // filled in this candle: no gap
  assert.deepEqual(X.ptHitBar(L, { o: 101, h: 110.5, l: 99, c: 110 }, false), { reason: "target", exit: 110, both: false });
  assert.equal(X.ptHitBar(L, { o: 101, h: 105, l: 96, c: 104 }, false), null);
  const S = { side: "short", entry: 100, stop: 105, target: 90, qty: 1 };
  assert.equal(X.ptHitBar(S, { o: 100, h: 106, l: 89, c: 100 }).exit, 105);
  assert.equal(X.ptHitBar(S, { o: 99, h: 101, l: 89.5, c: 90 }).exit, 90);
  assert.equal(X.ptFillBar({ entry: 98, trig: "below" }, { o: 100, h: 101, l: 97.5, c: 99 }), 98);
  assert.equal(X.ptFillBar({ entry: 98, trig: "below" }, { o: 97, h: 97.5, l: 96, c: 97 }), 97);
  assert.equal(X.ptFillBar({ entry: 98, trig: "below" }, { o: 100, h: 101, l: 98.5, c: 99 }), null);
  assert.equal(X.ptFillPrice({ entry: 98, trig: "below" }, 97.9), true);
  assert.equal(X.ptFillPrice({ entry: 98, trig: "below" }, 98.1), false);
  assert.deepEqual(X.ptHitPrice(L, 94.9), { reason: "stop", exit: 95 });
  assert.deepEqual(X.ptHitPrice(L, 110), { reason: "target", exit: 110 });
});

test("trade management: 50% at T1, breakeven stop, ATR trail, R vs initial risk net of fees", () => {
  const p = { side: "long", entry: 100, stop: 95, stop0: 95, target: 120, t1: 110, scale: 0.5, be: true, trail: 0, qty: 2, qty0: 2, legs: [] };
  assert.equal(X.ptManageBar(p, { o: 101, h: 111, l: 100, c: 110 }, false), false);
  assert.equal(p.qty, 1); assert.equal(p.stop, 100); assert.equal(p.t1Done, true);
  assert.equal(X.ptManageBar(p, { o: 105, h: 106, l: 99, c: 100 }, false), true); // breakeven stop
  const f = X.ptFinal(p, 0);
  near(f.pnl, 10); near(f.r, 1); assert.match(f.reason, /T1 scale-out 50% → breakeven stop/);
  const g = X.ptFinal(p, 0.2); near(g.pnl, 10 - 2 * 100 * 0.002);
  const t = { side: "short", entry: 100, stop: 104, stop0: 104, target: 80, trail: 2, atr: 1, qty: 1, qty0: 1, legs: [] };
  X.ptManageBar(t, { o: 99, h: 99, l: 95, c: 96 }, false); assert.equal(t.stop, 97); assert.equal(t.stopTag, "trailing stop");
  X.ptManageBar(t, { o: 96, h: 96.5, l: 96, c: 96 }, false); assert.equal(t.stop, 97); // never loosens
  assert.equal(X.ptManageBar(t, { o: 96, h: 97.5, l: 96, c: 97 }, false), true);
  near(X.ptFinal(t, 0).r, 0.75);
  near(X.ptPnl({ side: "short", entry: 100, stop: 104, qty: 3 }, 98).pnl, 6);
  near(X.ptOpenPnl({ side: "long", entry: 100, stop0: 95, stop: 100, qty: 1, qty0: 2, legs: [{ qty: 1, exit: 110 }] }, 105).r, 1.5);
});

test("stats, review and discipline rules", () => {
  const h = [{ r: 2, pnl: 200, emo: "calm", src: "setup" }, { r: -1, pnl: -100, emo: "FOMO", src: "manual", mistake: true }, { r: -1, pnl: -100, emo: "calm", src: "setup" }, { r: 3, pnl: 300, emo: "calm", src: "setup" }];
  const s = X.ptStats(h);
  assert.equal(s.n, 4); assert.equal(s.winRate, 0.5); near(s.totalR, 3); near(s.avgR, 0.75); near(s.maxDD, 2); near(s.totalPnl, 300);
  const R = X.ptReview(h);
  near(R.expectancyR, 0.75); near(R.expectancyUsd, 75); assert.equal(R.mistakes, 1); assert.equal(R.impulse, 1);
  assert.equal(R.byEmotion[0].tag, "calm"); assert.equal(R.bySetup[R.bySetup.length - 1].tag, "manual");
  assert.equal(X.ptStreak([{ r: 1 }, { r: -1 }, { r: -0.5 }]), 2);
  const day = 1000;
  const book = { open: [{ sym: "ETH", side: "long" }, { sym: "SOL", side: "long" }], hist: [{ r: -2, closedAt: 2000 }, { r: -1.5, closedAt: 3000 }] };
  const ru = X.ptRules(book, { side: "long", sym: "ADA", dayStart: day });
  assert.ok(ru.block.some(b => /Daily paper loss limit/.test(b)));
  assert.ok(ru.warn.some(w => /3 long positions/.test(w)));
  assert.equal(ru.cooldown, true);
  assert.ok(X.ptRules({ open: [1, 2, 3].map(i => ({ sym: "X" + i, side: "short" })), hist: [] }, { side: "long", sym: "BTC", dayStart: 0 }).block.some(b => /Max 3/.test(b)));
  assert.equal(X.ptRules(book, { side: "long", sym: "ADA", dayStart: day, daily: false }).block.length, 0);
});

test("auto backtest is deterministic, uses only past candles and obeys stop/T1", () => {
  // deterministic synthetic 1h candles (seeded LCG) with alternating drifts, so zones form and get traded
  const c = []; let p = 100, s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, t0 = 1767225600000;
  for (let i = 0; i < 1000; i++) { const o = p; p = o * (1 + (rnd() - 0.5) * 0.03 + (i % 60 < 30 ? 0.002 : -0.002)); const h = Math.max(o, p) * (1 + rnd() * 0.004), l = Math.min(o, p) * (1 - rnd() * 0.004);
    c.push({ t: t0 + i * 36e5, o, h, l, c: p, v: 100, ct: t0 + i * 36e5 + 36e5 - 1, q: 1e4, n: 5, tb: 50 }); }
  const a = X.btRun(c, "MOCK", { includeLow: true, costPct: 0 }), b = X.btRun(c.map(k => ({ ...k })), "MOCK", { includeLow: true, costPct: 0 });
  assert.deepEqual(a, b);
  assert.ok(a.trades.length > 5, "synthetic data produces trades");
  assert.ok(X.btRun(c, "MOCK", { costPct: 0 }).trades.every(t => !t.lowRR), "low R:R setups skipped by default");
  for (const t of a.trades) {
    const k = t.side === "long" ? 1 : -1;
    assert.ok(t.closeT > t.openT);
    assert.ok(t.exit === t.target || (t.exit - t.stop) * k <= 0, "exit at T1 or at/through the stop");
    assert.ok((t.target - t.entry) * k > 0 && (t.entry - t.stop) * k > 0);
  }
  // truncating future candles never changes trades already closed before the cut
  const cut = Math.floor(c.length * 0.8), part = X.btRun(c.slice(0, cut), "MOCK", { includeLow: true, costPct: 0 });
  const done = a.trades.filter(t => t.closeT < c[cut - 1].t);
  assert.deepEqual(part.trades.slice(0, done.length), done);
});
