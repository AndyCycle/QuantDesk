const { test } = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/scenario");
const near = (x, y) =>
  assert.ok(Math.abs(x - y) < 1e-7, x + " differs from " + y);
const step = (r, weights = null) => S.advance(r, { weights, prob: 50 });

test("rate shock in bp and weighted terminal prices", () => {
  const c = S.starter();
  c.assets = [S.asset("SPY", 75)];
  c.cases = [
    { weight: 10, name: "base", shocks: [0, 0, 0, 0, 0] },
    { name: "higher rates", weight: 30, shocks: [0, 0, 100, 0, 0] },
  ];
  const p = S.projection(c);
  near(p.expected, 0.75 * 0.75 * (Math.exp(-0.04) - 1));
  for (const period of [1, 3]) {
    c.step = period;
    const r = S.start(c);
    for (let m = 0; m < 12; m += period) {
      const x = step(r);
      near(x.hold, x.total);
      near(x.brier, 0.25);
      near(x.noTrade, x.net);
    }
    near(r.log.at(-1).total, (1 + p.expected) * c.capital);
    assert.throws(() => step(r));
  }
});
test("blind samples respect relative weights and replays preserve unseen path", () => {
  const c = S.starter();
  c.mode = "blind";
  c.cases[0].weight = 0;
  const a = S.start(c, 0),
    b = S.start(c, 0.7);
  assert.equal(a.selected, 1);
  assert.equal(b.selected, 2);
  const before = S.path(a);
  c.cases[1].shocks[0] = 8;
  step(a, [0, 0, 0]);
  step(a);
  assert.deepEqual(S.path(JSON.parse(JSON.stringify(a))), before);
  assert.notDeepEqual(before, S.path(b));
  near(a.log[0].total, 100000 - 80000 * 0.0005);
  near(a.log[1].net, 0);
});
test("decomposing a loss isolates the rate shock and residual noise", () => {
  const c = S.starter();
  c.assets = [S.asset("SPY", 100)];
  c.cases = [{ name: "shock", weight: 1, shocks: [0, 0, 100, 0, 0] }];
  c.step = 3;
  const r = S.start(c),
    x = step(r);
  near(x.signals.shifts[2], 25);
  near(x.signals.without[6][0], Math.exp(-0.01) - 1);
  near((1 + x.net) / (1 + x.signals.without[2][0]), Math.exp(-0.01));
});
test("fee-inclusive trades conserve capital, reject invalid weights", () => {
  const a = S.trade([0, 1000], [100], 100);
  near(a.amounts[0], 1000 / 1.01);
  near(S.sum(a.amounts) + a.cost, 1000);
  for (const w of [[110], [-5], [NaN]])
    assert.throws(() => S.trade([0, 100], w, 10));
  const c = S.starter();
  c.cases.forEach((s) => (s.weight = 0));
  assert.throws(() => S.start(c));
  const d = S.starter();
  d.assets.push(S.asset("000300.SS"));
  assert.throws(() => S.start(d));
});
test("quarterly reviews retain intra-quarter monthly drawdowns", () => {
  const c = S.starter();
  c.step = 3;
  c.limit = 0.1;
  c.noise = 12;
  const r = S.start(c);
  for (let i = 0; i < 4; i++) step(r);
  const all = r.log.flatMap((x) => x.monthly);
  assert.equal(all.length, 12);
  near(Math.min(0, ...all.map((m) => m.drawdown)), r.log.at(-1).worst);
  assert.ok(r.log.some((x) => x.breach));
});
