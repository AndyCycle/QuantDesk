const test = require("node:test"),
  assert = require("node:assert/strict");
const V = require("../src/pricing.js");
global.Scenario = require("../src/scenario.js");
const near = (a, b) =>
  assert.ok(Math.abs(a - b) < 1e-7, a + " differs from " + b);
function config() {
  return { ...V.defaults(), price: 100, eps: 5 };
}
test("single year equals dividend plus exit price discounted, extra shock once", () => {
  const p = config();
  p.years = 1;
  p.payout = 20;
  const s = { rate: 10, pe: 18, g: 5, shock: -10 };
  const x = V.solve(p, s);
  near(x.fair, (5 * 0.9 * 1.05 * (18 + 0.2)) / 1.1);
  near(x.irr, 100 * ((5 * 0.9 * 1.05 * 18.2) / 100 - 1));
});
test("reverse solutions reproduce the quote, including negative growth and zero dividends", () => {
  for (const payout of [0, 25, 100])
    for (const years of [1, 5, 15]) {
      const p = { ...config(), payout, years, price: 65 };
      for (const s of p.cases) {
        const r = V.solve(p, s);
        near(V.price(p, { ...s, g: r.impliedG }).fair, p.price);
        near(V.price(p, { ...s, rate: r.irr }).fair, p.price);
        if (r.impliedPE !== null)
          near(V.price(p, { ...s, pe: r.impliedPE }).fair, p.price);
      }
    }
});
test("weighted present values, bridge, interpolated mix, margins and budget", () => {
  const p = config();
  p.years = 1;
  p.payout = 0;
  p.cases = [
    { name: "a", weight: 1, g: 0, rate: 0, pe: 10, shock: 0 },
    { name: "b", weight: 3, g: 0, rate: 0, pe: 30, shock: 0 },
  ];
  const v = V.analyze(p);
  near(v.fair, 125);
  near(v.marginPrice, 100);
  near(v.switchWeight, 50);
  near(v.cap, 4);
  near(
    v.bridge.reduce((a, b) => a + b.delta, 0),
    100,
  );
  p.price = 200;
  assert.equal(V.analyze(p).switchWeight, null);
  p.eps = -1;
  assert.throws(() => V.analyze(p));
});
test("operating break-even reconciles EPS with revenue, margin and share count", () => {
  const p = { ...config(), shares: -2, revenue: 6 },
    v = V.analyze(p),
    op = V.operating(p, v, 25);
  near(((1.06 / 0.98) ** 5 * op.requiredNetMargin) / 25, op.epsRatio);
  near(((1 + op.requiredRevenue / 100) / 0.98) ** 5, op.epsRatio);
});
test("training rate shock affects discount rate without also moving terminal earnings", () => {
  const c = Scenario.starter();
  c.cases[0].shocks = [0, 0, 100, 50, 0];
  const s = V.trainingCases(c, "^GSPC", config().cases[0])[0];
  near(s.rate, 10.5);
  near(s.shock, 0);
  near(s.pe, 20);
});
