/* Scenario lab. All shocks are hypothetical annual EFFECTS in log percentage points.
   Quarterly or monthly decisions share the same underlying monthly path. */
const Scenario = (() => {
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const factors = [
    "增长预期修正",
    "通胀意外",
    "实际利率变化",
    "风险溢价变化",
    "盈利额外修正",
  ];
  const profiles = {
    宽基股票: [1.5, -0.7, -4, -5, 1],
    成长股票: [2, -0.6, -7, -7, 1.2],
    周期股票: [3, -1, -3, -6, 1.1],
    防御股票: [0.6, -0.3, -3, -3, 0.7],
    "长债 ETF": [0, -7, -14, 0, 0],
    "黄金 ETF": [0, 2, -5, 1, 0],
  };
  const indexes = {
    "^GSPC": "标普 500",
    "^NDX": "纳斯达克 100",
    "^IXIC": "纳斯达克综合",
    "^DJI": "道琼斯工业",
    "^RUT": "罗素 2000",
    "000300.SS": "沪深 300",
    "000001.SS": "上证综合",
    "399006.SZ": "创业板指",
  };
  function asset(s, w = 0) {
    const profile = [
      "QQQ",
      "^IXIC",
      "^NDX",
      "NVDA",
      "AAPL",
      "MSFT",
      "399006.SZ",
    ].includes(s)
      ? "成长股票"
      : s === "GLD"
        ? "黄金 ETF"
        : s === "TLT"
          ? "长债 ETF"
          : ["IWM", "^RUT"].includes(s)
            ? "周期股票"
            : "宽基股票";
    return {
      symbol: s,
      weight: w,
      profile,
      load: [...profiles[profile]],
      alpha: 0,
      noise:
        indexes[s] ||
        ["SPY", "QQQ", "TLT", "GLD", "IWM", "510300.SS"].includes(s)
          ? 1
          : 3,
    };
  }
  function starter() {
    return {
      capital: 100000,
      fee: 5,
      limit: 12,
      mode: "blend",
      step: 1,
      noise: 2,
      seed: 42,
      thesis: "利率上行时，盈利改善能否抵消估值收缩？",
      plan: "触及回撤预算后，先核对盈利假设，再决定是否调整仓位。",
      cases: [
        {
          name: "温和扩张",
          weight: 50,
          shocks: [0.5, -0.5, -25, -25, 6],
          shape: "steady",
        },
        {
          name: "通胀反复",
          weight: 30,
          shocks: [-1, 2, 100, 75, -3],
          shape: "front",
        },
        {
          name: "需求衰退",
          weight: 20,
          shocks: [-3, -1, -100, 250, -12],
          shape: "rebound",
        },
      ],
      assets: [asset("^GSPC", 45), asset("QQQ", 25), asset("NVDA", 10)],
    };
  }
  function validate(c) {
    const check = (n, min, max, label) => {
      if (!Number.isFinite(n) || n < min || n > max)
        throw Error(label + "应在 " + min + " 至 " + max + " 之间");
    };
    check(c.capital, 1, 1e10, "资金");
    check(c.limit, 0.1, 100, "回撤预算");
    check(c.fee, 0, 500, "单边成本");
    check(c.noise, 0, 15, "共同波动");
    check(c.seed, 1, 2147483647, "路径编号");
    if (!Number.isInteger(c.seed)) throw Error("路径编号须为整数");
    if (!c.assets.length || c.assets.length > 10)
      throw Error("选择 1 至 10 个标的");
    if (!c.cases.length || c.cases.length > 6)
      throw Error("定义 1 至 6 个情景");
    if (new Set(c.assets.map((a) => a.symbol)).size !== c.assets.length)
      throw Error("请移除重复标的");
    if (new Set(c.assets.map((a) => a.symbol.includes("."))).size > 1)
      throw Error("美元与人民币请分别建盘");
    for (const a of c.assets) {
      check(a.weight, 0, 100, "仓位");
      check(a.alpha, -80, 80, "个体修正");
      check(a.noise, 0, 20, "个体波动");
      a.load.forEach((n) => check(n, -30, 30, "敏感度"));
    }
    if (sum(c.assets.map((a) => a.weight)) > 100 + 1e-9)
      throw Error("仓位总和超过 100%，请调整分配");
    for (const s of c.cases) {
      if (!s.name.trim()) throw Error("请填写情景名称");
      check(s.weight, 0, 100, "情景权重");
      s.shocks.forEach((n, j) =>
        check(
          n,
          -[10, 10, 500, 500, 50][j],
          [10, 10, 500, 500, 50][j],
          factors[j],
        ),
      );
    }
    if (sum(c.cases.map((s) => s.weight)) <= 0)
      throw Error("至少一个情景的权重须大于 0");
    if (new Set(c.cases.map((s) => s.name.trim())).size !== c.cases.length)
      throw Error("请为不同情景分别命名");
  }
  function distribution(c) {
    const total = sum(c.cases.map((s) => s.weight));
    return c.cases.map((s) => s.weight / total);
  }
  function exposure(a, s) {
    return s.shocks.map(
      (v, i) => (v * a.load[i]) / ([2, 3].includes(i) ? 100 : 1),
    );
  }
  function projection(c) {
    validate(c);
    const prob = distribution(c),
      returns = c.assets.map((a) =>
        c.cases.map((s) => Math.expm1((sum(exposure(a, s)) + a.alpha) / 100)),
      );
    const portfolio = c.cases.map((_, j) =>
      sum(c.assets.map((a, i) => (returns[i][j] * a.weight) / 100)),
    );
    const blend = returns.map((row) => sum(row.map((r, i) => r * prob[i])));
    return {
      prob,
      returns,
      blend,
      portfolio,
      expected: sum(portfolio.map((r, i) => r * prob[i])),
    };
  }
  function random(seed) {
    let n = seed >>> 0;
    return () => {
      n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
      return n / 4294967296;
    };
  }
  function start(config, draw) {
    const c = structuredClone(config);
    const prob = projection(c).prob;
    // Independent draw is saved for identical replays. Seed only controls path jitter.
    let selected = null;
    if (c.mode === "blind") {
      let v = draw ?? Math.random();
      selected = prob.findIndex((p) => (v -= p) < 0);
      if (selected < 0) selected = prob.findLastIndex((p) => p > 0);
    }
    const initial = c.assets.map((a) => (a.weight * c.capital) / 100);
    initial.push(Math.max(0, c.capital - sum(initial)));
    return { config: c, selected, initial, log: [] };
  }
  function progress(shape, i) {
    const t = i / 12;
    return shape === "front"
      ? Math.sqrt(t)
      : shape === "late"
        ? t * t
        : shape === "rebound"
          ? t + Math.sin(Math.PI * t)
          : t;
  }
  function path(run, omit = -1) {
    const { config: c, selected } = run,
      rand = random(c.seed),
      prob = distribution(c);
    const normal = () =>
      Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
    // A bridge keeps the chosen terminal assumption while varying the order of losses.
    const bridge = () => {
      const x = Array.from({ length: 12 }, normal),
        mean = sum(x) / 12;
      let v = 0;
      return [0, ...x.map((n, i) => (i === 11 ? 0 : (v += n - mean)))];
    };
    const common = bridge();
    return c.assets.map((a) => {
      const residual = bridge();
      return Array.from({ length: 13 }, (_, i) => {
        const t = i / 12;
        const value = (s) => {
          const f = progress(s.shape, i);
          return Math.exp(
            (sum(exposure(a, s).map((x, j) => (j === omit ? 0 : x))) * f +
              (omit === 5 ? 0 : a.alpha * t)) /
              100,
          );
        };
        const base =
          selected === null
            ? sum(c.cases.map((s, k) => value(s) * prob[k]))
            : value(c.cases[selected]);
        return omit === 6
          ? base
          : base *
              Math.exp((common[i] * c.noise + residual[i] * a.noise) / 100);
      });
    });
  }
  function changes(run, from, to) {
    const c = run.config,
      prob = distribution(c);
    const effect = (s) => progress(s.shape, to) - progress(s.shape, from);
    const shifts = factors.map((_, j) =>
      sum(
        c.cases.map(
          (s, i) =>
            s.shocks[j] *
            effect(s) *
            (run.selected === null ? prob[i] : Number(i === run.selected)),
        ),
      ),
    );
    const without = [...factors, "个体修正", "途中波动"].map((_, j) =>
      path(run, j).map((p) => p[to] / p[from] - 1),
    );
    return { shifts, without };
  }
  function trade(amounts, weights, bp) {
    if (weights == null) return { amounts: [...amounts], cost: 0, turnover: 0 };
    if (
      weights.length !== amounts.length - 1 ||
      weights.some((w) => !Number.isFinite(w) || w < 0) ||
      sum(weights) > 100 + 1e-8
    )
      throw Error("请填写非负仓位，合计最多 100%");
    const nav = sum(amounts);
    let net = nav,
      turnover;
    for (let i = 0; i < 12; i++) {
      turnover = sum(
        weights.map((w, j) => Math.abs((net * w) / 100 - amounts[j])),
      );
      net = nav - (turnover * bp) / 10000;
    }
    return {
      amounts: [
        ...weights.map((w) => (net * w) / 100),
        Math.max(0, net * (1 - sum(weights) / 100)),
      ],
      cost: nav - net,
      turnover,
    };
  }
  function advance(run, decision) {
    const c = run.config,
      last = run.log.at(-1),
      from = last?.month || 0,
      to = from + c.step;
    if (to > 12) throw Error("本轮已结束");
    if (
      !Number.isFinite(decision.prob) ||
      decision.prob < 0 ||
      decision.prob > 100
    )
      throw Error("上涨把握度须为 0 至 100");
    const prev = last?.amounts || run.initial,
      nav = sum(prev),
      deal = trade(prev, decision.weights, c.fee),
      paths = path(run);
    const monthly = [];
    let peak = last?.peak || nav,
      worst = last?.worst || 0;
    for (let m = from + 1; m <= to; m++) {
      const amounts = deal.amounts.map((v, i) =>
        paths[i] ? (v * paths[i][m]) / paths[i][from] : v,
      );
      const total = sum(amounts),
        hold = sum(run.initial.map((v, i) => (paths[i] ? v * paths[i][m] : v)));
      peak = Math.max(peak, total);
      worst = Math.min(worst, total / peak - 1);
      monthly.push({
        month: m,
        total,
        hold,
        drawdown: total / peak - 1,
        amounts,
      });
    }
    const end = monthly.at(-1);
    const market = paths.map((p) => p[to] / p[from] - 1);
    const brier = (decision.prob / 100 - (market[0] > 0 ? 1 : 0)) ** 2;
    const contributions = market.map((r, i) => (r * deal.amounts[i]) / nav);
    const record = {
      ...end,
      ...decision,
      weights: decision.weights ? [...decision.weights] : null,
      monthly,
      peak,
      worst,
      opening: deal.amounts,
      signals: changes(run, from, to),
      cost: deal.cost,
      turnover: deal.turnover,
      market,
      brier,
      contributions,
      net: end.total / nav - 1,
      noTrade: sum(market.map((r, i) => (r * prev[i]) / nav)),
      breach: monthly.some((m) => m.drawdown <= -c.limit / 100),
    };
    run.log.push(record);
    return record;
  }
  return {
    sum,
    asset,
    profiles,
    indexes,
    factors,
    starter,
    validate,
    exposure,
    projection,
    start,
    path,
    trade,
    advance,
  };
})();
if (typeof module !== "undefined") module.exports = Scenario;
