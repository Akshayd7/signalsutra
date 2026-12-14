"use strict";
// Release 6: next-candle range. Pure functions extracted from index.html; no browser, no network.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readCurrent, load } = require("./helpers/extract");

const X = load(readCurrent(), ["NC_WIN", "NC_N", "NC_MIN", "NC_SEC", "ncMoves", "ncQuant", "ncBand", "ncProject"], "");
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, a + " != " + b);

// Deterministic pseudo-random walk (same seed -> same candles), so a failure is reproducible.
function walk(n, vol, seed = 7, start = 100) {
  let s = seed, px = start, out = [];
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < n; i++) {
    const c = px * (1 + (rnd() - 0.5) * 2 * vol);
    out.push({ t: 1700000000000 + i * 3600000, o: px, h: Math.max(px, c), l: Math.min(px, c), c, v: 1 });
    px = c;
  }
  return out;
}

test("ncQuant: order statistics with linear interpolation", () => {
  near(X.ncQuant([4, 1, 3, 2], 0), 1);
  near(X.ncQuant([4, 1, 3, 2], 0.5), 2.5);
  near(X.ncQuant([4, 1, 3, 2], 1), 4);
  near(X.ncQuant([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(X.ncQuant([], 0.5), null);
  assert.equal(X.ncQuant([null, NaN, undefined], 0.5), null);
});

test("ncMoves: absolute close-to-close moves, gaps kept as null (never 0)", () => {
  const m = X.ncMoves([{ c: 100 }, { c: 110 }, { c: 99 }, { c: 0 }, { c: 50 }]);
  near(m[0], 0.1);
  near(m[1], 0.1);
  assert.equal(m[2], null); // zero close is not a real move
  assert.equal(m[3], null);
  assert.equal(X.ncMoves([]).length, 0);
});

test("ncBand: a band for candle i never reads candle i or anything after it", () => {
  const c = walk(400, 0.01);
  const m = X.ncMoves(c);
  for (const i of [50, 200, 399]) {
    const full = X.ncBand(m, i, X.NC_WIN);
    const past = X.ncBand(X.ncMoves(c.slice(0, i)), i, X.NC_WIN); // series cut before candle i
    assert.deepEqual(full, past);
  }
  assert.equal(X.ncBand(X.ncMoves(c.slice(0, 20)), 19, X.NC_WIN), null); // not enough history
});

test("ncProject: calibrated range, honest measured hit rate, no direction claim", () => {
  const c = walk(400, 0.01);
  const p = X.ncProject(c, { tf: "1h" });
  assert.equal(p.tf, "1h");
  near(p.px, c[c.length - 1].c);
  assert.ok(p.pct68 > 0 && p.pct90 > p.pct68 && p.pct68 > p.pct50);
  near(p.lo68, p.px * (1 - p.pct68 / 100));
  near(p.hi68, p.px * (1 + p.pct68 / 100));
  assert.equal(p.cases, X.NC_N);
  // Bands are the 68th/90th percentile of past moves, so the realised rate has to land near nominal.
  assert.ok(p.rate68 >= 55 && p.rate68 <= 80, "rate68 " + p.rate68);
  assert.ok(p.rate90 >= p.rate68, "rate90 " + p.rate90);
});

test("ncProject: volatility is what moves the band, and the result is deterministic", () => {
  const calm = X.ncProject(walk(400, 0.002, 11), {});
  const wild = X.ncProject(walk(400, 0.02, 11), {});
  assert.ok(wild.pct68 > calm.pct68 * 5, calm.pct68 + " vs " + wild.pct68);
  assert.deepEqual(X.ncProject(walk(400, 0.01, 3), {}), X.ncProject(walk(400, 0.01, 3), {}));
});

test("ncProject: refuses to invent a range without enough candles or a real last close", () => {
  assert.equal(X.ncProject([], {}), null);
  assert.equal(X.ncProject(walk(10, 0.01), {}), null);
  const c = walk(200, 0.01);
  c[c.length - 1].c = 0;
  assert.equal(X.ncProject(c, {}), null);
  assert.equal(X.ncProject(null, {}), null);
});

test("NC_SEC covers every chart timeframe the pair screen offers", () => {
  for (const tf of ["5m", "15m", "1h", "4h", "1d"]) assert.ok(X.NC_SEC[tf] > 0, tf);
});
