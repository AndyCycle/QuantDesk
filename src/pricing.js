/* Discounted dividends and an exit multiple on final-year earnings.
   Rates at the UI boundary are percentages. Price differences use the entry quote as denominator. */
const Pricing = (() => {
  const sum = (xs) => xs.reduce((s, x) => s + x, 0);
  const defaults = () => ({
    years: 5,
    payout: 25,
    margin: 20,
    band: 5,
    budget: 2,
    base: 0,
    active: 1,
    cases: [
      { name: "基准延续", weight: 50, g: 8, pe: 20, rate: 9, shock: 0 },
      { name: "盈利承压", weight: 30, g: 4, pe: 16, rate: 10, shock: -10 },
      { name: "增长提速", weight: 20, g: 12, pe: 24, rate: 9, shock: 5 },
    ],
  });
  function requireN(v, lo, hi, label) {
    if (!Number.isFinite(v) || v < lo || v > hi)
      throw Error(label + "须在 " + lo + " 到 " + hi + " 之间");
  }
  function validate(p) {
    requireN(p.price, 0.00001, 1e9, "价格");
    requireN(p.eps, 0.000001, 1e9, "盈利基数");
    requireN(p.years, 1, 15, "年数");
    if (!Number.isInteger(p.years)) throw Error("持有年限需为整数");
    requireN(p.payout, 0, 100, "分红率");
    requireN(p.margin, 0, 95, "安全边际");
    requireN(p.band, 0, 50, "判断缓冲带");
    requireN(p.budget, 0, 100, "亏损预算");
    for (const s of p.cases) {
      if (!s.name.trim()) throw Error("请填写情景名称");
      requireN(s.g, -90, 100, "盈利年增速");
      requireN(s.rate, 0, 80, "要求回报率");
      requireN(s.pe, 0.1, 300, "期末市盈率");
      requireN(s.shock, -95, 300, "首年额外盈利修正");
      requireN(s.weight, 0, 100, "相对权重");
    }
    if (new Set(p.cases.map((x) => x.name.trim())).size !== p.cases.length)
      throw Error("请为不同情景分别命名");
    if (!sum(p.cases.map((s) => s.weight)))
      throw Error("至少一个情景需要正权重");
  }
  function price(p, s) {
    const adjusted = p.eps * (1 + s.shock / 100),
      n = p.years;
    const flows = Array.from({ length: n }, (_, i) => {
      const t = i + 1,
        eps = adjusted * (1 + s.g / 100) ** t,
        div = (eps * p.payout) / 100,
        factor = (1 + s.rate / 100) ** t;
      return { t, eps, div, factor, discounted: div / factor };
    });
    const last = flows.at(-1),
      sale = last.eps * s.pe,
      pvSale = sale / last.factor,
      pvDiv = sum(flows.map((x) => x.discounted));
    return { flows, sale, pvSale, pvDiv, fair: pvSale + pvDiv };
  }
  function solve(p, s) {
    // Present value depends on q = (1+g)/(1+r). Invert the monotone polynomial for positive earnings.
    const target = p.price / (p.eps * (1 + s.shock / 100)),
      payout = p.payout / 100;
    let lo = 0,
      hi = (target / s.pe) ** (1 / p.years);
    for (let j = 0; j < 80; j++) {
      const q = (lo + hi) / 2;
      let y = s.pe;
      for (let t = 0; t < p.years; t++) y = (y + payout) * q;
      if (y < target) lo = q;
      else hi = q;
    }
    const q = (lo + hi) / 2,
      v = price(p, s);
    const impliedG = 100 * (q * (1 + s.rate / 100) - 1);
    const impliedPE =
      ((p.price - v.pvDiv) * v.flows.at(-1).factor) / v.flows.at(-1).eps;
    return {
      ...v,
      impliedG,
      impliedPE: impliedPE > 0 ? impliedPE : null,
      irr: 100 * ((1 + s.g / 100) / q - 1),
      gap: 100 * (v.fair / p.price - 1),
      marginPrice: v.fair * (1 - p.margin / 100),
      requiredEPS: (p.eps * p.price) / v.fair,
      terminalShare: (100 * v.pvSale) / v.fair,
    };
  }
  function bridge(p, a, b) {
    let s = { ...a },
      v = price(p, s).fair;
    return ["shock", "g", "pe", "rate"].map((key) => {
      s[key] = b[key];
      const next = price(p, s).fair,
        delta = next - v;
      v = next;
      return { key, delta, after: next };
    });
  }
  function analyze(p) {
    validate(p);
    const total = sum(p.cases.map((s) => s.weight)),
      rows = p.cases.map((s) => ({ ...solve(p, s), weight: s.weight / total }));
    const fair = sum(rows.map((r) => r.weight * r.fair)),
      gap = (fair / p.price - 1) * 100;
    const closest = rows.reduce(
      (idx, r, i) => (Math.abs(r.gap) < Math.abs(rows[idx].gap) ? i : idx),
      0,
    );
    const a = rows[p.base],
      b = rows[p.active],
      mix = (p.price - a.fair) / (b.fair - a.fair);
    const worst = Math.min(...rows.map((x) => x.gap));
    return {
      currentPE: p.price / p.eps,
      rows,
      closest,
      fair,
      gap,
      marginPrice: fair * (1 - p.margin / 100),
      worst,
      cap: worst < 0 ? Math.min(100, (p.budget / -worst) * 100) : null,
      switchWeight:
        Number.isFinite(mix) &&
        mix >= 0 &&
        mix <= 1 &&
        Math.abs(b.fair - a.fair) > 1e-9
          ? mix * 100
          : null,
      bridge: bridge(p, p.cases[p.base], p.cases[p.active]),
    };
  }
  function trainingCases(config, symbol, base) {
    const a =
      config.assets.find((x) => x.symbol === symbol) || Scenario.asset(symbol);
    return config.cases.map((s) => {
      const exposure = Scenario.exposure(a, s);
      const level = exposure[0] + exposure[1] + exposure[4] + a.alpha;
      return {
        name: s.name,
        weight: s.weight,
        g: base.g,
        pe: base.pe,
        rate:
          Math.round((base.rate + (s.shocks[2] + s.shocks[3]) / 100) * 10000) /
          10000,
        shock: Math.round(Math.expm1(level / 100) * 10000) / 100,
      };
    });
  }
  function operating(p, v, netMargin) {
    const s = p.cases[p.base],
      x = v.rows[p.base];
    const shares = 1 + (p.shares ?? 0) / 100,
      revenue = 1 + (p.revenue ?? 0) / 100;
    const epsRatio = (1 + s.shock / 100) * (1 + x.impliedG / 100) ** p.years;
    const requiredNetMargin =
      netMargin * epsRatio * (shares / revenue) ** p.years;
    const requiredRevenue = (epsRatio ** (1 / p.years) * shares - 1) * 100;
    return { epsRatio, requiredNetMargin, requiredRevenue };
  }
  return { defaults, price, analyze, solve, trainingCases, operating };
})();
if (typeof module !== "undefined") module.exports = Pricing;
