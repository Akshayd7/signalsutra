"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readCurrent, load } = require("./helpers/extract");

// Exercise the exact production REST parser and grid validator without browser/network state.
const X = load(readCurrent(), ["numOrNull", "parseKline", "contiguous"],
  'let dataTF = "1h"; const setTF = v => { dataTF = v; };', ["setTF"]);

const H = 3600000;
function row(overrides = {}) {
  const base = [H, "100", "105", "98", "102", "12.5", 2 * H - 1, "1275", 42, "7.5"];
  for (const [key, value] of Object.entries(overrides)) base[Number(key)] = value;
  return base;
}

test("strict numeric parser never turns missing, blank, boolean or malformed values into zero", () => {
  assert.equal(X.numOrNull(null), null);
  assert.equal(X.numOrNull(undefined), null);
  assert.equal(X.numOrNull(""), null);
  assert.equal(X.numOrNull("   "), null);
  assert.equal(X.numOrNull(true), null);
  assert.equal(X.numOrNull(false), null);
  assert.equal(X.numOrNull("not-a-number"), null);
  assert.equal(X.numOrNull("12.5"), 12.5);
  assert.equal(X.numOrNull(0), 0);
});

test("REST kline parser accepts a valid row and preserves numeric fields", () => {
  assert.deepEqual(X.parseKline(row()), {
    t: H, o: 100, h: 105, l: 98, c: 102, v: 12.5,
    ct: 2 * H - 1, q: 1275, n: 42, tb: 7.5,
  });
});

test("REST kline parser rejects malformed required fields and impossible OHLC ranges", () => {
  for (const bad of [
    row({ 0: "" }), row({ 1: " " }), row({ 2: true }), row({ 3: "NaN" }),
    row({ 4: "Infinity" }), row({ 5: -1 }), row({ 6: H }),
    row({ 2: 97 }), row({ 1: 106 }), row({ 4: 106 }),
    row({ 7: -1 }), row({ 8: -1 }), row({ 9: -0.1 }), row({ 9: 13 }),
    row({ 7: "bad" }), row({ 8: "" }), row({ 9: false }),
  ]) assert.equal(X.parseKline(bad), null);
  assert.equal(X.parseKline(null), null);
  assert.equal(X.parseKline([]), null);
  assert.equal(X.parseKline(row().slice(0, 9)), null);
});

test("REST parser permits genuinely absent optional tail values without fabricating numbers", () => {
  const k = row();
  k[7] = undefined; k[8] = undefined; k[9] = undefined;
  assert.deepEqual(X.parseKline(k), {
    t: H, o: 100, h: 105, l: 98, c: 102, v: 12.5,
    ct: 2 * H - 1, q: null, n: null, tb: null,
  });
});

test("timeframe continuity requires aligned opens and exact adjacent intervals", () => {
  const mk = (t) => ({ t });
  X.setTF("1h");
  assert.equal(X.contiguous([mk(H), mk(2 * H), mk(3 * H)]), true);
  assert.equal(X.contiguous([mk(H), mk(3 * H)]), false);
  assert.equal(X.contiguous([mk(H), mk(H + 1)]), false);
  assert.equal(X.contiguous([mk(2 * H), mk(H)]), false);
  X.setTF("15m");
  assert.equal(X.contiguous([mk(900000), mk(1800000)]), true);
  assert.equal(X.contiguous([mk(900000), mk(2700000)]), false);
  X.setTF("5m");
  assert.equal(X.contiguous([mk(300000), mk(600000)]), true);
  assert.equal(X.contiguous([mk(300000), mk(900000)]), false);
});
