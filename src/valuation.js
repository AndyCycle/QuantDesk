"use strict";
const valuationKey = "quantdesk.valuation.v1";
const valuations = JSON.parse(localStorage.getItem(valuationKey) || "null") || {
  items: {},
  notes: [],
};
const storeValues = () =>
  localStorage.setItem(valuationKey, JSON.stringify(valuations));
const vb = (text, k, cls = "soft mini", v = "") =>
  btn(text, "val-" + k, cls, v);
let valSource = null,
  valInputs = null,
  valResult = null;
const terms = {
  shock: "首年修正",
  g: "盈利年增速",
  pe: "期末市盈率",
  rate: "要求回报率",
};
const valuationKinds = {
  company: "个股 · 近 12 月 EPS",
  proxy: "指数 · ETF 倍数代理",
  fund: "股票 ETF · 等效盈利",
  manual: "手工核实",
  unsupported: "盈利法不适用",
};
function valuationIdeas() {
  return [
    [
      "search",
      "现价需要多快的盈利增长？",
      "按当前快照解释现价需要的增长、估值和回报率。指出其中哪些条件最值得质疑。",
    ],
    [
      "factor",
      "拆开看情景切换后的差异",
      "解释从基准切换后的重估过程，哪个参数贡献最大？哪些冲击有重复计算的风险？",
    ],
    [
      "train",
      "反驳我的估值判断",
      "从对立角度检验当前估值结论，列出最重要的反证和下次财报需要检查的变量。",
    ],
  ];
}
function valuationContext() {
  if (!valResult || !valInputs)
    throw Error("先核实价格和盈利基数，完成一组有效估值后再提问。");
  const { rows, ...rest } = valResult;
  return {
    source: valSource,
    parameters: valRead(),
    results: {
      ...rest,
      rows: rows.map(({ flows, ...x }) => ({
        ...x,
        finalEPS: flows.at(-1).eps,
      })),
    },
    model:
      "EPS按首年修正后每年复合增长，固定比例分红，期末按当年盈利乘退出PE出售，所有现金流折现。三个反推分别固定其余参数。gap为现值/报价-1的百分数，irr为现价买入情景现金流IRR，权重为主观设定。base和active是从0开始的情景编号。参数均为用户假设或教学模板，不是分析师预测。",
  };
}
function valuationVerdict(gap, p = valInputs) {
  return gap > p.band ? "报价偏低" : gap < -p.band ? "报价偏高" : "接近估值";
}
function valControl(key, value, label = "", type = "number") {
  return (
    '<input data-param="' +
    key +
    '" type="' +
    type +
    '" ' +
    (type === "number" ? 'step="any"' : 'maxlength="24"') +
    ' aria-label="' +
    esc(label || key) +
    '" value="' +
    esc(value) +
    '">'
  );
}
function valHint(s) {
  return '<p class="label gap">' + s + "</p>";
}
function valRead() {
  const d = valuations.items[state.s],
    m = valSource;
  const price = d.manualPrice ? d.price : m.price;
  const eps =
    d.method === "pe" ? price / d.pe : d.method === "eps" ? d.eps : m.eps;
  if (d.method === "pe" && !(d.pe > 0)) throw Error("请输入正的市盈率。");
  if (!(price > 0 && eps > 0))
    throw Error("请填写已核实的正价格和正盈利基数。负盈利不适用此模型。");
  if (!d.manualPrice && m.kind === "unsupported")
    throw Error("该标的不适用股票盈利估值。");
  return { ...d, price, eps };
}
function valSourceLine() {
  const m = valSource,
    f = m.financial;
  return (
    '<div class="sourceLine"><span class="tag">' +
    valuationKinds[m.kind] +
    "</span>" +
    (m.market_url
      ? '<a target="_blank" href="' +
        esc(m.market_url) +
        '">Yahoo 收盘 · ' +
        m.date +
        " ↗</a>"
      : "行情未取得") +
    (f
      ? '<a href="' +
        esc(f.url) +
        '" target="_blank">' +
        esc(f.symbol) +
        " · 基本面 " +
        f.asof +
        " ↗</a>"
      : "") +
    "</div>" +
    (m.date && Date.parse(dateNow()) - Date.parse(m.date) > 4 * 86400000
      ? '<p class="warn small">该收盘记录已超过 4 天，请刷新并核对行情日期。</p>'
      : "") +
    (m.warnings.length
      ? '<p class="label warn">' + esc(m.warnings.join(" ")) + "</p>"
      : "") +
    (m.kind === "manual" && f?.eps > 0
      ? '<div class="row wrap gap"><span class="small">待核实 · ' +
        esc(f.asof) +
        " 数据源报价 " +
        fmt(f.close) +
        "，EPS " +
        fmt(f.eps, 4) +
        "</span>" +
        vb("按此快照试算", "snapshot") +
        "</div>"
      : "")
  );
}
async function valuationPage(ticket, options = {}) {
  valInputs = valResult = valSource = null;
  const s = state.s;
  $("main").innerHTML =
    '<section class="page" id="valuation"><div class="row wrap"><h2>估值推演</h2>' +
    vb(ico("search") + " " + esc(s), "search", "soft") +
    '<div class="fill"></div>' +
    vb("刷新价格与盈利", "refresh") +
    vb("判断记录", "notes") +
    '</div><div id="vBody" class="gap">' +
    show("正在核对 " + s + " 的收盘与盈利口径…") +
    "</div></section>";
  try {
    const data = await call("valuation", {
      symbol: s,
      refresh: !!options.refresh,
      fund: !!valuations.items[s]?.fund,
    });
    if (renderId !== ticket) return;
    valSource = data;
    const d = (valuations.items[s] ??= {
      ...Pricing.defaults(),
      method: "auto",
      price: null,
      pe: null,
      eps: null,
      manualPrice: false,
    });
    d.shares ??= 0;
    d.revenue ??= 8;
    if (!data.eps && d.method === "auto") d.method = "eps";
    if (!data.price) d.manualPrice = true;
    valLayout();
    if (options.fromTrain && data.kind !== "unsupported") importAssumptions();
  } catch (e) {
    if (renderId === ticket) {
      if (valSource) fail(e);
      else
        $("vBody").innerHTML =
          show(e.message, "warn") + vb("重新加载", "refresh");
    }
  }
}
function valLayout() {
  const d = valuations.items[state.s],
    m = valSource;
  const selector = (k) =>
    '<select id="v' +
    k +
    '" aria-label="' +
    k +
    '">' +
    opt(
      d.cases.map((s, i) => [i, s.name]),
      d[k],
    ) +
    "</select>";
  const input = (k, n) => tagged(n, valControl(k, d[k], n));
  const unsupported = m.kind === "unsupported";
  $("vBody").innerHTML =
    valSourceLine() +
    (unsupported
      ? '<div class="panel">债券、黄金、杠杆及反向产品的价格需要单独的分析方法。' +
        btn("转到情景训练", "nav", "soft gap", "train") +
        "</div>"
      : '<div id="vTop"></div>' +
        '<details id="vData" ' +
        (!m.eps || d.manualPrice || d.method !== "auto" ? "open" : "") +
        "><summary>计价依据与输入来源</summary>" +
        '<div class="grid gap"><div>' +
        select(
          "priceKind",
          "价格口径",
          [
            ["market", "最近收盘 " + fmt(m.price)],
            ["custom", "自设成交价"],
          ],
          d.manualPrice ? "custom" : "market",
        ) +
        "</div>" +
        (d.manualPrice ? input("price", "自设成交价") : "") +
        select(
          "earnKind",
          "盈利基数",
          [
            [
              ...(m.eps
                ? ["auto", "数据源 · " + fmt(m.eps, 4)]
                : ["auto", "自动 · 缺少同日盈利"]),
            ],
            ["eps", "手工每股收益"],
            ["pe", "手工市盈率"],
          ],
          d.method,
        ) +
        (d.method === "eps"
          ? input("eps", "近 12 月每股收益")
          : d.method === "pe"
            ? input("pe", "市盈率 · 倍")
            : "") +
        '<div class="full">' +
        tagged(
          "手工输入依据或日期",
          valControl("basis", d.basis || "", "手工依据", "text"),
        ) +
        "</div></div>" +
        valHint(
          "自动模式取个股近 12 月每股收益，基金与指数以原收盘除以组合市盈率折算。手工市盈率模式以本次输入价格折算。自设数值会保留至切回自动模式。",
        ) +
        '<div class="row gap wrap">' +
        vb("恢复数据源", "auto") +
        (!m.symbol.includes(".") && !m.symbol.startsWith("^")
          ? vb(d.fund ? "按个股查找" : "按股票 ETF 查找", "fund")
          : "") +
        "</div></details>" +
        '<div class="row wrap gap"><h3>从现价反推条件</h3><div class="fill"></div>' +
        vb("计算原理", "method") +
        '</div><div id="vReverse"></div>' +
        (m.financial?.margin > 0 && m.financial?.eps > 0
          ? '<details id="vOperating"><summary>经营核对 · 这个增速需要多少收入和利润？</summary><div class="grid gap">' +
            input("revenue", "设想收入年增 %") +
            input("shares", "年股数变动 % · 回购为负") +
            '</div><div id="vOpResult"></div></details>'
          : "") +
        '<div class="row wrap gap"><h3>切换情景</h3><div class="fill"></div>' +
        vb("载入训练假设", "import") +
        vb("＋ 情景", "add") +
        "</div>" +
        '<div class="label" id="vMapping">' +
        esc(
          d.mapping ||
            "初始数值为可修改的教学模板。先核实增长、估值倍数和要求回报率。",
        ) +
        "</div>" +
        '<div class="vCases">' +
        table(
          [
            "假设名称",
            "权重",
            "首年修正 %",
            "年增速 %",
            "期末 PE",
            "回报要求 %",
            "",
          ],
          d.cases.map((s, i) => [
            ...["name", "weight", "shock", "g", "pe", "rate"].map((k) =>
              valControl(
                "cases." + i + "." + k,
                s[k],
                terms[k] || k,
                k === "name" ? "text" : "number",
              ),
            ),
            vb("×", "drop", "mini", i),
          ]),
        ) +
        "</div>" +
        '<div class="grid gap">' +
        input("years", "持有年数 · 1 至 15 年") +
        input("payout", "盈利分红率 %") +
        input("band", "判断缓冲带 ± %") +
        "</div>" +
        '<div class="vSelect"><label>基准情景' +
        selector("base") +
        "</label>" +
        ico("arrow") +
        "<label>切换到" +
        selector("active") +
        "</label></div>" +
        '<div id="vSwitch"></div><div id="vMatrix"></div>' +
        '<details id="vFlow"><summary>逐年拆解分红、卖出价与折现</summary><div id="vSteps"></div></details>' +
        '<details id="vStress"><summary>增长率与期末倍数敏感度</summary><div id="vHeat"></div></details>' +
        '<div class="row gap"><h3>决策前检查</h3></div>' +
        '<div class="grid gap">' +
        input("margin", "要求安全边际 %") +
        input("budget", "单项亏损预算 · 占总资产 %") +
        '</div><div id="vDecision"></div>' +
        '<div class="grid gap">' +
        tagged(
          "我的判断与证据",
          '<textarea id="vThesis" maxlength="500" rows="3" placeholder="增长依赖什么业务变化？">' +
            esc(d.thesis) +
            "</textarea>",
        ) +
        tagged(
          "哪些事实将推翻判断",
          '<textarea id="vFalsify" maxlength="500" rows="3" placeholder="例如，下次财报毛利率低于某一水平">' +
            esc(d.falsify) +
            "</textarea>",
        ) +
        tagged(
          "复查日期",
          '<input id="vReview" type="date" value="' + esc(d.review) + '">',
        ) +
        "</div>" +
        '<div class="row gap wrap">' +
        vb("冻结本次判断", "save", "primary") +
        vb("导出 JSON", "export") +
        vb("请 GPT 反驳", "coach") +
        vb("重置模板", "reset") +
        "</div>");
  if (unsupported) return;
  for (const k of ["base", "active"])
    $("v" + k).onchange = (e) => {
      d[k] = +e.target.value;
      valUpdate();
    };
  $("priceKind").onchange = (e) => {
    d.manualPrice = e.target.value === "custom";
    if (d.manualPrice) d.price ??= m.price;
    valLayout();
  };
  $("earnKind").onchange = (e) => {
    d.method = e.target.value;
    valLayout();
  };
  $("vBody").oninput = (e) => {
    const el = e.target,
      key = el.dataset.param;
    if (!key) return;
    const path = key.split("."),
      field = path.pop(),
      obj = path.reduce((o, k) => o[k], d);
    obj[field] =
      el.type === "number"
        ? el.value === ""
          ? null
          : el.valueAsNumber
        : el.value;
    if (field === "name")
      for (const x of ["vbase", "vactive"])
        $(x).options[path[1]].textContent = el.value;
    valUpdate();
  };
  for (const k of ["thesis", "falsify", "review"])
    $("v" + k[0].toUpperCase() + k.slice(1)).oninput = (e) => {
      d[k] = e.target.value;
      storeValues();
    };
  valUpdate();
}
function valUpdate() {
  storeValues();
  const out = [
    "vTop",
    "vReverse",
    "vMatrix",
    "vSwitch",
    "vHeat",
    "vSteps",
    "vDecision",
  ];
  if ($("vOpResult")) out.push("vOpResult");
  let p, v;
  try {
    p = valRead();
    v = Pricing.analyze(p);
  } catch (e) {
    valResult = valInputs = null;
    out.forEach((id) => ($(id).innerHTML = ""));
    $("vTop").innerHTML = show(e.message, "warn gap");
    return;
  }
  valInputs = p;
  valResult = v;
  const m = valSource,
    unit = m.symbol.startsWith("^") ? "点" : m.currency;
  const a = p.cases[p.base],
    b = p.cases[p.active],
    x = v.rows[p.base],
    y = v.rows[p.active];
  const mark = p.manualPrice
    ? "自设价格"
    : p.method !== "auto"
      ? "收盘 · 手工盈利"
      : "收盘价";
  const max = Math.max(...v.rows.map((r) => r.fair)),
    min = Math.min(...v.rows.map((r) => r.fair));
  const coverage =
    p.price > max
      ? "报价高于全部情景现值，最接近的一项仍低于报价 " +
        fmt(-v.rows[v.closest].gap) +
        "%。"
      : p.price < min
        ? "报价低于全部情景现值，最接近的一项仍高于报价 " +
          fmt(v.rows[v.closest].gap) +
          "%。"
        : "报价位于情景现值范围内。";
  $("source").textContent =
    "估值推演 · " + m.symbol + " · " + (m.date || "手工");
  $("vTop").innerHTML =
    '<div class="vSummary">' +
    metrics([
      [mark + " · " + unit, fmt(p.price)],
      ["盈利基数", fmt(p.eps, 3)],
      ["当前市盈率", fmt(v.currentPE) + "×"],
      ["最接近报价的情景", esc(p.cases[v.closest].name)],
    ]) +
    '<p class="label">' +
    fmt(p.eps, 4) +
    " × " +
    fmt(v.currentPE, 2) +
    " ≈ " +
    fmt(p.price) +
    "。市盈率把报价与盈利联系起来。实际报价由交易形成，反推条件随模型输入改变。</p>" +
    '<div class="vRange">' +
    show(coverage + " 以下为假设估值，最接近仅指价格距离。", "small") +
    [[mark, p.price], ...p.cases.map((s, i) => [s.name, v.rows[i].fair])]
      .map(
        ([name, value], i) =>
          "<div><span>" +
          esc(name) +
          '</span><div><i style="width:' +
          (100 * value) / Math.max(max, p.price) +
          "%;background:" +
          (i === 0 ? colors[0] : i === p.active + 1 ? teal : "#577592") +
          '"></i></div><b>' +
          fmt(value) +
          "</b></div>",
      )
      .join("") +
    "</div></div>";
  $("vReverse").innerHTML =
    '<div class="vCallout"><p>以 <b>' +
    esc(a.name) +
    "</b> 为基准，首年修正 " +
    pct(a.shock) +
    "，期末 " +
    fmt(a.pe, 1) +
    " 倍，要求年回报 " +
    fmt(a.rate, 1) +
    "%，分红率 " +
    fmt(p.payout, 1) +
    "%。支撑当前报价需要未来 " +
    p.years +
    " 年盈利年增 <strong>" +
    pct(x.impliedG) +
    "</strong>。</p>" +
    '<p class="label">若盈利按你设定的 ' +
    pct(a.g) +
    " 增长，维持回报要求需期末 " +
    (x.impliedPE
      ? fmt(x.impliedPE) + " 倍"
      : "无正倍数解，分红现值已覆盖价格") +
    "。保留 " +
    fmt(a.pe, 1) +
    " 倍则年化内部收益率为 " +
    pct(x.irr) +
    "。</p></div>" +
    '<div class="vAlternatives">' +
    [0.75, 1, 1.25]
      .map(
        (mult) =>
          "<div><small>假设退出 " +
          fmt(a.pe * mult, 1) +
          " 倍</small><b>" +
          pct(Pricing.solve(p, { ...a, pe: a.pe * mult }).impliedG) +
          "</b><small>所需年增速</small></div>",
      )
      .join("") +
    "</div>";
  const changed = y.fair - x.fair;
  if ($("vOpResult")) {
    const f = m.financial;
    if (
      !Number.isFinite(p.revenue) ||
      !Number.isFinite(p.shares) ||
      p.revenue <= -100 ||
      p.shares <= -100 ||
      p.revenue > 300 ||
      p.shares > 300
    )
      $("vOpResult").innerHTML = show(
        "收入与股数变动必须大于 −100% 且不超过 300%。",
        "warn",
      );
    else {
      const op = (v.operating = Pricing.operating(p, v, f.margin));
      $("vOpResult").innerHTML =
        valHint(
          "快照净利率约 " +
            fmt(f.margin) +
            "%" +
            (f.revenue_growth != null
              ? "，过去 12 月收入同比 " + pct(f.revenue_growth)
              : "") +
            "。净利率由披露的取整净利润和收入估算。",
        ) +
        show(
          "在基准约束下，第 " +
            p.years +
            " 年每股收益要达到起点的 " +
            fmt(op.epsRatio) +
            " 倍。若股数每年变化 " +
            pct(p.shares) +
            " 且净利率保持原水平，收入需年增 " +
            pct(op.requiredRevenue) +
            "。若收入按 " +
            pct(p.revenue) +
            " 增长，则期末净利率需达 " +
            fmt(op.requiredNetMargin) +
            "%。",
        ) +
        valHint(
          "简化关系为每股收益 ≈ 收入 × 净利率 ÷ 稀释股数。股本变动和非经常性损益会影响口径。这里检验的是假设的一致性，未推断公司的真实经营计划。",
        );
    }
  }
  $("vSwitch").innerHTML =
    '<div class="vCallout"><div class="row wrap"><strong>' +
    fmt(x.fair) +
    " → " +
    fmt(y.fair) +
    " " +
    unit +
    '</strong><span class="tag">' +
    valuationVerdict(y.gap) +
    '</span><div class="fill"></div>重估 ' +
    color((changed / x.fair) * 100) +
    "</div>" +
    "<p>在「" +
    esc(b.name) +
    "」下，今天的估值为 " +
    fmt(y.fair) +
    "，相对报价 " +
    color(y.gap) +
    "。第 " +
    p.years +
    " 年的假设卖出价为 " +
    fmt(y.sale) +
    "，期间另计分红。</p>" +
    '<p class="label">' +
    (v.switchWeight === null
      ? "报价未落在这两个不同现值之间，无法用它们反推唯一混合比例。"
      : "仅混合这两个情景时，「" +
        esc(b.name) +
        "」占 " +
        fmt(v.switchWeight) +
        "% 可使组合现值恰好等于报价。这个比例只表示线性插值权重。") +
    "</p></div>" +
    "<details><summary>查看重估差额如何形成</summary>" +
    table(
      ["依次替换", "原值", "新值", "价值变化", "替换后"],
      v.bridge.map((z) => [
        terms[z.key],
        fmt(a[z.key]),
        fmt(b[z.key]),
        signs(z.delta),
        fmt(z.after),
      ]),
    ) +
    valHint(
      "按表格顺序逐项替换参数，差额可相加。更换顺序会改变交互影响的分配。",
    ) +
    "</details>";
  $("vMatrix").innerHTML =
    '<div class="gap">' +
    table(
      ["情景", "权重", "今日估值", "估值 / 报价 − 1", "年化 IRR", "判断"],
      v.rows.map((r, i) => [
        esc(p.cases[i].name),
        fmt(r.weight * 100, 1) + "%",
        fmt(r.fair),
        color(r.gap),
        color(r.irr),
        valuationVerdict(r.gap),
      ]),
    ) +
    "</div>" +
    valHint(
      "用当前报价作分母，偏离在 ±" +
        fmt(p.band, 1) +
        "% 内显示接近估值。IRR 按现在买入、逐年收取分红、期末卖出反算。",
    );
  $("vSteps").innerHTML =
    valHint(
      "选中「" +
        esc(b.name) +
        "」。第 t 年盈利 = " +
        fmt(p.eps, 4) +
        " × (1 + " +
        fmt(b.shock) +
        "%) × (1 + " +
        fmt(b.g) +
        "%)ᵗ。首年修正只乘一次。",
    ) +
    table(
      ["年末", "每股盈利", "每股分红", "折现除数", "分红现值"],
      y.flows.map((t) => [
        t.t,
        fmt(t.eps, 4),
        fmt(t.div, 4),
        fmt(t.factor, 4),
        fmt(t.discounted, 4),
      ]),
    ) +
    show(
      "期末卖出价 " +
        fmt(y.flows.at(-1).eps, 4) +
        " × " +
        fmt(b.pe) +
        " = " +
        fmt(y.sale) +
        "。除以 " +
        fmt(y.flows.at(-1).factor, 4) +
        " 后为 " +
        fmt(y.pvSale) +
        "，加上分红现值 " +
        fmt(y.pvDiv) +
        "，合计 " +
        fmt(y.fair) +
        "。卖出价贡献 " +
        fmt(y.terminalShare, 1) +
        "%。",
    );
  const mults = [0.7, 0.85, 1, 1.15, 1.3];
  $("vHeat").innerHTML =
    valHint(
      "固定「" +
        esc(b.name) +
        "」的其他条件。行是盈利年增长率，列是期末 PE，单元格为折现到今天的价值。",
    ) +
    table(
      ["增长率", ...mults.map((f) => fmt(b.pe * f, 1) + "×")],
      [-6, -3, 0, 3, 6].map((shift) => [
        pct(b.g + shift),
        ...mults.map((f) => {
          const n = Pricing.price(p, {
            ...b,
            g: b.g + shift,
            pe: b.pe * f,
          }).fair;
          return (
            '<span class="vCell ' +
            tone(n - p.price) +
            '">' +
            fmt(n) +
            "</span>"
          );
        }),
      ]),
    );
  $("vDecision").innerHTML =
    metrics([
      ["加权现值", fmt(v.fair)],
      ["相对报价", color(v.gap)],
      ["折让后参考价", fmt(v.marginPrice)],
      ["最弱估值差", color(v.worst)],
    ]) +
    show(
      "权重来自你的设定，含零权重的情景也会参与压力检查。" +
        (v.cap == null
          ? "已设情景均未给出下行差额，需要另设更严厉的压力情景。"
          : "若立即跌到最弱估值，且其他资产不变，按设定亏损预算倒算的单项仓位上限为 " +
            fmt(v.cap, 1) +
            "%。该上限没有覆盖更深回撤、跳空和相关资产共跌。"),
    );
}

function importAssumptions() {
  const c = practice.setup;
  S.validate(c);
  if (c.cases.length < 2) throw Error("请先在训练页设定至少两种情景。");
  const d = valuations.items[state.s],
    a = d.cases[d.base],
    t = c.assets.find((x) => x.symbol === state.s) || S.asset(state.s);
  const anchor = d.imported?.base || a;
  const next = Pricing.trainingCases(c, state.s, anchor);
  if (
    next.some(
      (x) => x.shock < -95 || x.shock > 300 || x.rate < 0 || x.rate > 80,
    )
  )
    throw Error("传导后的首年修正或回报要求超出模型范围，请先检查冲击和基准。");
  modal(
    "载入训练情景 · " + esc(state.s),
    show(
      "将覆盖本标的的情景表。采用 " +
        t.profile +
        " 敏感度。增长、通胀、额外盈利和个体修正合成为首年盈利冲击。实际利率与风险溢价直接加到基准回报要求。保留原基准长期增速与期末倍数。",
    ) +
      table(
        ["新情景", "权重", "首年修正", "年增速", "期末 PE", "回报要求"],
        next.map((x) => [
          esc(x.name),
          x.weight,
          pct(x.shock),
          pct(x.g),
          fmt(x.pe),
          pct(x.rate),
        ]),
      ) +
      valHint(
        "这是独立的估值映射。请检查敏感度能否代表盈利传导，避免在期末倍数中重复计入同一冲击。",
      ) +
      '<button id="confirmMapping" class="primary gap">应用到估值表</button>',
  );
  $("confirmMapping").onclick = () => {
    d.cases = next;
    d.base = 0;
    d.active = 1;
    d.mapping =
      "已从训练盘载入 · " +
      t.profile +
      " · 初始年增速 " +
      fmt(anchor.g) +
      "%，期末 " +
      fmt(anchor.pe) +
      " 倍，回报要求 " +
      fmt(anchor.rate) +
      "%。重复导入沿用初始锚点，重置模板后可重新选择。";
    d.imported = {
      base: { ...anchor },
      asset: structuredClone(t),
      cases: structuredClone(c.cases),
    };
    $("modal").close();
    valLayout();
  };
}
function valuationNotes() {
  modal(
    "冻结的判断",
    valuations.notes.length
      ? valuations.notes
          .map((n, i) => {
            const d = n.inputs,
              s = n.source,
              now = s.symbol === state.s ? valSource?.price : null;
            return (
              '<div class="record"><strong>' +
              esc(s.symbol) +
              " · " +
              esc(n.saved.slice(0, 10)) +
              "</strong>" +
              "<p>当时输入 " +
              fmt(d.price) +
              "　加权现值 " +
              fmt(n.result.fair) +
              "　复查 " +
              esc(d.review || "未设置") +
              "</p>" +
              (now
                ? "<p>最近收盘 " +
                  fmt(now) +
                  " · 与原价格差 " +
                  color((now / d.price - 1) * 100) +
                  "<br><small>未调整分红和拆股，仅对比报价。</small></p>"
                : "") +
              "<p>判断　" +
              esc(d.thesis || "未填") +
              "</p><p>反证　" +
              esc(d.falsify || "未填") +
              "</p>" +
              '<div class="row wrap">' +
              vb("查看假设", "inspect", "soft mini", i) +
              vb("导出", "download", "soft mini", i) +
              vb("用原假设重算", "restore", "soft mini", i) +
              "</div></div>"
            );
          })
          .join("")
      : show("保存时会冻结报价、盈利、假设、计算结果和复查条件。"),
  );
}
async function valuationAction(k, v) {
  switch (k) {
    case "search":
      return search();
    case "fromTraining":
      return modal(
        "选择估值标的",
        show("选取训练标的，先核实真实报价与盈利，再确认训练假设的传导方式。") +
          practice.setup.assets
            .map((a) =>
              vb(
                labelAsset(a) + " · " + esc(a.symbol),
                "pick",
                "link",
                a.symbol,
              ),
            )
            .join(""),
      );
    case "pick":
      state.s = v;
      $("modal").close();
      return navigate("value", { fromTrain: true });
    case "notes":
      return valuationNotes();
    case "inspect": {
      const n = valuations.notes[v];
      modal(
        "原始快照 · " + esc(n.source.symbol),
        '<pre class="msg">' + esc(JSON.stringify(n.inputs, null, 2)) + "</pre>",
      );
      return;
    }
    case "download":
      return download("估值判断-" + v, valuations.notes[v]);
    case "restore": {
      const n = valuations.notes[v];
      if (
        !confirm(
          "用记录中的情景参数替换当前设定，并按该标的现有价格与盈利口径重算？",
        )
      )
        return;
      const original = n.inputs,
        old = valuations.items[n.source.symbol];
      const keys = [
        "cases",
        "base",
        "active",
        "years",
        "margin",
        "band",
        "budget",
        "payout",
        "mapping",
        "imported",
        "thesis",
        "falsify",
        "review",
      ];
      for (const key of keys) old[key] = structuredClone(original[key]);
      state.s = n.source.symbol;
      $("modal").close();
      storeValues();
      return navigate("value");
    }
    case "refresh":
      return navigate("value", { refresh: true });
  }
  const d = valuations.items[state.s];
  switch (k) {
    case "import":
      return importAssumptions();
    case "snapshot": {
      const f = valSource.financial;
      d.manualPrice = true;
      d.price = f.close;
      d.method = "eps";
      d.eps = f.eps;
      d.basis = f.asof + " Stock Analysis 报价与 EPS 快照，盘中价格有延迟";
      break;
    }
    case "auto":
      d.manualPrice = !valSource.price;
      d.method = valSource.eps ? "auto" : "eps";
      d.price = null;
      d.pe = null;
      d.eps = null;
      d.basis = "";
      break;
    case "fund":
      d.fund = !d.fund;
      d.method = "auto";
      storeValues();
      return navigate("value", { refresh: true });
    case "add":
      if (d.cases.length >= 6) throw Error("最多 6 个情景");
      d.cases.push({
        ...d.cases[d.base],
        name: "自定义 " + (d.cases.length + 1),
        weight: 0,
      });
      d.active = d.cases.length - 1;
      break;
    case "drop":
      if (d.cases.length <= 2) throw Error("至少保留两个情景");
      d.cases.splice(+v, 1);
      d.base = 0;
      d.active = 1;
      break;
    case "method":
      return modal(
        "估值模型与限制",
        show(
          "当前价格来自成交。市盈率 = 报价 ÷ 盈利基数。以预设增长率逐年推算盈利和现金股息，最后一年按退出市盈率售出，按要求回报率折算到今天。",
        ) +
          valHint(
            "股息在各年末支付，末年卖出价为当年盈利乘期末市盈率。先加总分红现值和卖出价现值，再反求哪些条件使总现值等于报价。多组条件能支持同一个价格。",
          ) +
          valHint(
            "折让参考价 = 加权现值 × (1 − 安全边际)。反推增长率和内部收益率分别固定其他参数独立计算。股息率、再投资回报、税费、汇率和估值中枢变化均需结合具体公司核实，模型不适合亏损企业和非权益资产。",
          ) +
          valHint(
            '<a href="https://www.investor.gov/introduction-investing/investing-basics/glossary/price-earnings-pe-ratio" target="_blank">市盈率说明 ↗</a>　<a target="_blank" href="https://pages.stern.nyu.edu/~adamodar/pdfiles/uValue/uValuebook.pdf">Damodaran 估值材料 ↗</a>',
          ),
      );
    case "coach":
      document.querySelector(".shell").classList.remove("wide");
      $("ask").value = valuationIdeas()[2][2];
      $("ask").focus();
      return;
    case "reset":
      if (!confirm("恢复当前标的的教学模板？已冻结记录会保留。")) return;
      delete valuations.items[state.s];
      storeValues();
      return navigate("value");
    case "save":
    case "export": {
      if (!valResult) throw Error("请先补齐有效估值输入");
      const item = structuredClone({
        saved: new Date().toISOString(),
        source: valSource,
        inputs: valRead(),
        result: valResult,
      });
      if (k === "export")
        return download("估值-" + state.s + "-" + dateNow(), item);
      valuations.notes.unshift(item);
      storeValues();
      toast("已冻结报价、假设与计算明细");
      return;
    }
  }
  valLayout();
}
