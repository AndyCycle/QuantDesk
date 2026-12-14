"use strict";
const S = Scenario,
  trainKey = "quantdesk.practice.v1";
const practice = JSON.parse(localStorage.getItem(trainKey) || "null") || {
  setup: S.starter(),
  run: null,
  archives: [],
};
const remember = () => localStorage.setItem(trainKey, JSON.stringify(practice));
const tb = (label, k, cls = "soft mini", v = "") =>
  btn(label, "train-" + k, cls, v);
const signs = (v, n = 2) => (v > 0 ? "+" : "") + fmt(v, n);
const trSum = S.sum;
const unit = (c) => (c.assets[0]?.symbol.includes(".") ? "CNY" : "USD");
const labelAsset = (a) => esc(S.indexes[a.symbol] || a.symbol);
const trVal = (path, v, attr = "", type = "number") =>
  '<input data-key="' +
  path +
  '" type="' +
  type +
  '" value="' +
  esc(v) +
  '" ' +
  (type === "number" ? 'step="any" ' : "") +
  attr +
  ">";
const trOpt = (path, v, options) =>
  '<select data-key="' +
  path +
  '">' +
  opt(Object.entries(options), v) +
  "</select>";
const tagged = (name, input) => "<label>" + name + input + "</label>";
const levels = {
  steady: "均匀传导",
  front: "前期集中",
  late: "后期集中",
  rebound: "先过冲再回归",
};
const factors = S.factors,
  units = ["百分点", "百分点", "bp", "bp", "%"];
const helpURL =
  "https://www.investor.gov/additional-resources/general-resources/publications-research/info-sheets/beginners-guide-asset";
function trainingIdeas() {
  return [
    [
      "factor",
      "拆解我的宏观假设",
      "请拆解当前情景中利率和盈利的传导，找出重复计入的风险，提出一个反证条件。",
    ],
    [
      "bag",
      "检视这次仓位选择",
      "按当前已知信息解释组合的风险集中在哪里，给我一个仓位计算练习，先别给答案。",
    ],
    [
      "train",
      "用本轮结果教我复盘",
      "从已揭晓的结果里选一个值得讨论的决策，解释如何区分判断质量和运气。",
    ],
  ];
}
function trainingContext() {
  const r = practice.run,
    c = r?.config || practice.setup,
    last = r?.log.at(-1);
  return {
    性质: "未来情景训练，初始指数化价格100，期限12个月，非真实预测",
    币种: unit(c),
    因子: factors.map((f, i) => f + " " + units[i]),
    口径: "每单位冲击乘敏感度得到年度对数收益百分点，bp先除100，加个体修正后取指数。blend按相对权重混合价格路径，blind隐藏抽中的情景。首个标的用于方向练习。",
    假设: c,
    阶段: !r ? "设计" : last?.month === 12 ? "结束" : "训练中",
    期数: last?.month || 0,
    单位: "market、net、worst、noTrade、contributions 为小数，prob 为上涨概率百分数，shifts 是本期宏观假设增量。请用纯文本并注明币种。",
    已知: !r
      ? S.projection(c)
      : {
          初始仓位金额: r.initial,
          最近两次: r.log
            .slice(-2)
            .map(({ monthly, signals, ...rest }) => ({
              ...rest,
              shifts: signals?.shifts,
            })),
          已揭晓情景:
            last?.month === 12 ? c.cases[r.selected]?.name : undefined,
        },
  };
}
function trainingPage() {
  chart?.remove();
  chart = null;
  $("source").textContent = "假设路径 · 独立训练账户";
  const r = practice.run;
  $("main").innerHTML =
    '<section id="training" class="page"><div class="row wrap"><h2>情景训练</h2><span class="tag">模拟未来</span><div class="fill"></div>' +
    tb("训练记录 · " + practice.archives.length, "archives") +
    btn("情景估值","val-fromTraining","soft mini") +
    tb("推演原理", "method") +
    '</div><div id="labBody"></div></section>';
  if (!r) setupPage();
  else simPage();
  $("main").scrollTop = 0;
}
function setupPage() {
  const c = practice.setup;
  $("labBody").innerHTML =
    '<p class="lead">为未来 12 个月设定几种情景，观察它们如何传导到持仓，再逐期练习决策。</p>' +
    '<div class="lesson"><b>本轮要验证的判断</b>' +
    trVal("thesis", c.thesis, 'maxlength="180"', "text") +
    "</div>" +
    '<div class="row wrap gap"><h3>01　宏观假设</h3><div class="fill"></div>' +
    tb("＋ 添加情景", "addCase") +
    "</div>" +
    '<div class="label">相对权重会自动归一化。增长与通胀填百分点，利率与风险溢价填基点，盈利填百分比。</div>' +
    '<div class="table-scroll">' +
    table(
      [
        "情景名称",
        "权重",
        "增长",
        "通胀",
        "实际利率",
        "风险溢价",
        "额外盈利",
        "",
      ],
      c.cases.map((s, i) => [
        trVal(
          "cases." + i + ".name",
          s.name,
          'maxlength="16" aria-label="情景名称"',
          "text",
        ),
        trVal("cases." + i + ".weight", s.weight, 'aria-label="相对权重"'),
        ...s.shocks.map((x, j) =>
          trVal(
            "cases." + i + ".shocks." + j,
            x,
            'aria-label="' + factors[j] + '"',
          ),
        ),
        tb("×", "dropCase", "mini", i),
      ]),
    ) +
    "</div>" +
    '<details class="gap"><summary>自定义冲击节奏与传导说明</summary><div class="grid gap">' +
    c.cases
      .map((s, i) =>
        tagged(
          "情景 " + (i + 1),
          trOpt("cases." + i + ".shape", s.shape, levels),
        ),
      )
      .join("") +
    '</div><p class="label gap">增长和通胀指相对原先预期的修正。额外盈利只填前面因素尚未覆盖的变化。风险溢价上升表示投资者要求更多风险补偿。过冲模式会让影响在年中放大，再回到年末假设。</p></details>' +
    '<div class="row gap wrap"><h3>02　标的与仓位</h3><div class="fill"></div>' +
    tb("从模拟组合载入", "import") +
    tb("＋ 添加标的", "addAsset") +
    "</div>" +
    '<p class="label">各标的起点均为 100。指数仅作虚拟敞口，未分配资金保留为现金。</p>' +
    table(
      ["指数或证券", "初始仓位 %", "敏感度模板", "个体修正 %", "月波动 %", ""],
      c.assets.map((a, i) => [
        "<strong>" + labelAsset(a) + "</strong>",
        trVal("assets." + i + ".weight", a.weight, 'aria-label="初始仓位"'),
        trOpt(
          "assets." + i + ".profile",
          a.profile,
          Object.fromEntries(Object.keys(S.profiles).map((k) => [k, k])),
        ),
        trVal("assets." + i + ".alpha", a.alpha, 'aria-label="个体修正"'),
        trVal("assets." + i + ".noise", a.noise, 'aria-label="个体波动"'),
        tb("×", "dropAsset", "mini", i),
      ]),
    ) +
    '<details class="gap"><summary>逐项调整传导敏感度</summary><p class="label gap">下列系数是可调的教学假设。每 1 个百分点冲击对应的年度对数收益变化，以百分点计。实际利率和风险溢价每 100 bp 算一个单位。更换模板会覆盖本行系数。</p>' +
    table(
      ["标的", "增长", "通胀", "实际利率", "风险溢价", "盈利"],
      c.assets.map((a, i) => [
        labelAsset(a),
        ...a.load.map((x, j) =>
          trVal(
            "assets." + i + ".load." + j,
            x,
            'aria-label="' + factors[j] + '敏感度"',
          ),
        ),
      ]),
    ) +
    "</details>" +
    '<div class="row wrap gap"><h3>03　加权推演</h3><div class="fill"></div><small>初始配置 · 全程持有 · 零费用</small></div><div id="trPreview"></div>' +
    '<div class="panel"><div class="grid">' +
    tagged(
      "训练方式",
      trOpt("mode", c.mode, { blend: "加权路径", blind: "按权重盲抽" }),
    ) +
    tagged("决策间隔", trOpt("step", c.step, { 1: "每月", 3: "每季度" })) +
    [
      ["capital", "初始资金"],
      ["fee", "单边成本 bp"],
      ["limit", "回撤预算 %"],
      ["noise", "共同月波动 %"],
      ["seed", "路径编号"],
    ]
      .map(([k, n]) => tagged(n, trVal(k, c[k])))
      .join("") +
    "</div>" +
    '<p class="label gap" id="modeHelp"></p>' +
    tagged(
      "回撤触及预算时，我会怎样应对",
      trVal("plan", c.plan, 'maxlength="200"', "text"),
    ) +
    "</div>" +
    '<div id="trBar" class="row wrap"><div class="fill" id="trStatus"></div>' +
    tb("重置", "reset") +
    tb("开始训练 " + ico("arrow"), "begin", "primary") +
    "</div>";
  $("labBody").oninput = (e) => {
    const path = e.target.dataset.key;
    if (!path) return;
    const parts = path.split("."),
      key = parts.pop(),
      obj = parts.reduce((x, k) => x[k], c);
    obj[key] =
      e.target.type === "number" || key === "step"
        ? e.target.value === ""
          ? null
          : Number(e.target.value)
        : e.target.value;
    if (key === "profile") {
      obj.load = [...S.profiles[obj.profile]];
      obj.load.forEach(
        (x, i) =>
          (document.querySelector(
            '[data-key="assets.' + parts[1] + ".load." + i + '"]',
          ).value = x),
      );
    }
    remember();
    updateProjection();
  };
  updateProjection();
}
function updateProjection() {
  const c = practice.setup;
  $("modeHelp").textContent =
    c.mode === "blend"
      ? "加权路径逐月混合各情景的价格。共同和个体波动仅改变途中走势，期末回归假设。"
      : "按权重抽取一个情景，到年末揭晓。路径编号控制途中波动。复练同一路径时，抽签结果也保持不变。";
  try {
    const p = S.projection(c),
      low = Math.min(...p.portfolio.filter((r, i) => p.prob[i] > 0)),
      cash = 100 - trSum(c.assets.map((a) => a.weight));
    $("trStatus").innerHTML =
      '<span class="small">现金 ' +
      fmt(cash, 1) +
      "%　加权收益 " +
      color(100 * p.expected) +
      "</span>";
    $("trPreview").innerHTML =
      '<div class="projection">' +
      c.cases
        .map(
          (s, i) =>
            "<div><span>" +
            esc(s.name) +
            '</span><span class="muted">' +
            fmt(p.prob[i] * 100, 1) +
            '%</span><div class="meter"><div style="width:' +
            p.prob[i] * 100 +
            '%"></div></div><strong>' +
            color(p.portfolio[i] * 100) +
            "</strong></div>",
        )
        .join("") +
      "</div>" +
      table(
        ["标的", ...c.cases.map((s) => esc(s.name)), "加权收益"],
        c.assets.map((a, i) => [
          tb(labelAsset(a) + " ↗", "decomp", "mini", i),
          ...p.returns[i].map((x) => color(x * 100)),
          color(p.blend[i] * 100),
        ]),
      ) +
      '<p class="label gap">点击标的查看每项贡献。加权期末资产 ' +
      fmt(c.capital * (1 + p.expected)) +
      " " +
      unit(c) +
      "，有权重的最弱情景收益 " +
      color(low * 100) +
      "。途中回撤可超过期末亏损。</p>";
  } catch (e) {
    $("trStatus").innerHTML = show(e.message, "warn small");
    $("trPreview").innerHTML = show(e.message, "warn");
  }
}
function decomp(i) {
  const c = practice.setup,
    a = c.assets[i],
    p = S.projection(c);
  modal(
    labelAsset(a) + "　传导分解",
    table(
      ["对数收益贡献", ...c.cases.map((s) => esc(s.name))],
      [
        ...factors.map((n, j) => [
          n,
          ...c.cases.map((s) => signs(S.exposure(a, s)[j]) + " pp"),
        ]),
        ["个体修正", ...c.cases.map(() => signs(a.alpha) + " pp")],
        ["年末价格收益", ...p.returns[i].map((v) => color(v * 100))],
      ],
    ) +
      show(
        "例如实际利率上升 50 bp，敏感度为 −4，模型给出 −2 个百分点的对数收益贡献。各项相加后用指数函数转回价格收益，再按主观权重平均。pp 表示百分点。",
      ) +
      '<p class="label gap">系数为教学假设，未用历史数据估计。盈利额外修正与个体修正需避免重复。</p>',
  );
}
function addAssetDialog() {
  const c = practice.setup;
  modal(
    "添加训练标的",
    '<form class="row" id="trAdd"><input placeholder="美股代码或沪深六位代码" id="trCode" maxlength="14" required><button class="primary">添加</button></form><p class="label gap">指数和个股均按假设从 100 起步。普通代码仅作为训练标签，未核验上市状态。新增标的初始仓位为 0。</p><div class="row gap wrap">' +
      [...new Set([...Object.keys(S.indexes), ...state.watch])]
        .filter((s) => !c.assets.some((a) => a.symbol === s))
        .map((s) => tb(esc(S.indexes[s] || s), "pick", "soft mini", s))
        .join("") +
      "</div>",
  );
  $("trAdd").onsubmit = (e) => {
    e.preventDefault();
    trainingAction("pick", $("trCode").value).catch(fail);
  };
}

const lessons = [
  [
    "盈利与估值",
    "每股盈利增长 20%，市盈率下降 10%，股价变动多少？",
    ["上涨 10%", "上涨 8%", "下降 10%"],
    1,
    "股价等于每股盈利乘以市盈率。1.2 × 0.9 = 1.08。利率上行时，估值承压和股价上涨可以同时发生。",
  ],
  [
    "仓位贡献",
    "一只股票占组合 20%，本期下跌 30%，其余资产不变。组合跌幅是多少？",
    ["6%", "30%", "10%"],
    0,
    "损益贡献等于期初权重乘收益率。20% × −30% = −6%。先计算组合能承受的损失，再讨论仓位。",
  ],
  [
    "回撤与修复",
    "净值从 100 跌到 80，回到 100 需要上涨多少？",
    ["20%", "25%", "40%"],
    1,
    "回本所需收益为 100 ÷ 80 − 1。亏损后分母变小，修复所需涨幅更高。",
  ],
  [
    "相同敞口",
    "同时持有宽基、科技 ETF 和其中的龙头股，首先需要核对哪一项？",
    ["证券代码数量", "交易时间长短", "底层持仓重叠和风险来源"],
    2,
    "同一只股票会在不同基金中重复出现。把基金持仓按组合权重展开后，才能判断单一公司的实际敞口。",
  ],
  [
    "实际利率与估值",
    "现金流预期和风险补偿不变，贴现率上升，对哪类资产的现值冲击更大？",
    ["现金流集中在远期的股票", "下月收回的现金", "两者完全相同"],
    0,
    "现值要除以 (1 + 贴现率) 的期限次方。现金流越远，折现次数越多。实际交易中还需同时观察盈利修正。",
  ],
  [
    "双边交易成本",
    "卖出 5 万再买入 5 万，单边成本为 10 bp，合计费用是多少？",
    ["50", "100", "1000"],
    1,
    "10 bp 为 0.1%。买卖金额合计 10 万，乘以 0.1% 得 100。换手会持续消耗净值。",
  ],
  [
    "宏观数据时点",
    "在月末回测里，当月 CPI 尚未发布，哪种做法能避免提前使用信息？",
    ["使用最终修订值", "使用下月公布的数字", "只使用当时已发布的数值"],
    2,
    "数据所属月份和市场获知日期是两个时间点。真实回测需核对发布日期与历史版本。",
  ],
  [
    "订单执行",
    "市价单和限价单的关键差别是什么？",
    [
      "市价单优先成交，限价单约束价格但会错过成交",
      "市价单锁定上次成交价",
      "两类订单都保证成交价",
    ],
    0,
    "流动性不足时成交价会偏离报价。本盘按假设价格成交，只扣设定费用，未模拟盘口深度。",
  ],
  [
    "通胀与利润率",
    "售价上涨 3%，单位成本上涨 8%，销量不变且原毛利为正，毛利率如何变化？",
    ["上升", "下降", "不变"],
    1,
    "毛利率为 1 − 单位成本 ÷ 售价。成本上涨更快会压缩利润率，判断通胀冲击时要考虑公司提价能力。",
  ],
  [
    "概率校准",
    "你估计上涨概率为 80%，结果下跌。按 Brier 分数计算，本期得分是多少？",
    ["0.04", "0.2", "0.64"],
    2,
    "用预测概率与结果 0 或 1 的差的平方评分。0.8² = 0.64。分数越低越好，单次得分不足以评价长期判断。",
  ],
  [
    "风险溢价",
    "企业盈利预期未变，投资者要求更高风险补偿，其他条件不变时估值如何变化？",
    ["上升", "下降", "不变"],
    1,
    "风险补偿上升提高必要回报率，使相同预期现金流的现值下降。实际利率下行时也能出现股价下跌。",
  ],
  [
    "样本与过拟合",
    "反复调整参数后，一条训练路径的结果改善。下一步如何检验？",
    ["固定规则换几条未见路径", "只保留收益最高的路径", "继续调整到每期盈利"],
    0,
    "固定规则后改变情景、冲击顺序与波动，观察结果是否稳定。模拟表现取决于建模假设，仍需另做历史检验。",
  ],
];
function trainingMethod() {
  modal(
    "推演原理与边界",
    '<div class="lesson"><b>把宏观观点拆成可检查的假设</b><p>每个情景有五项冲击。利率和风险溢价以基点输入，先除以 100，再乘标的的敏感度。其余三项按输入数值乘系数。五项之和加个体修正，得到年度对数收益百分点 L。终点价格为 100 × exp(L / 100)。</p></div>' +
      '<p class="label gap">路径按每月累计进度 t 展开。均匀、前期、后期和过冲使用 t、√t、t²、t + sin(πt)。个体修正线性分摊。加权模式先按相对权重混合价格，盲抽模式只走一个情景。</p>' +
      '<p class="label gap">共同与个体随机波动以对数收益百分点计，逐月累积并在期末归零。它们用于制造不同持有体验。月波动参数是扰动尺度，未校准真实波动率。路径编号控制波动，重新盲抽会另选情景。路径固定后交易不会改变市场。</p>' +
      '<p class="label gap">按月估值，现金零息，初始仓位视为已有持仓。仅模拟调仓时收取买卖成本。无税、杠杆、股息或流动性限制。情景权重来自主观判断，教学模板未估计个股真实敏感度。</p>' +
      '<p class="label gap">延伸阅读　<a target="_blank" href="' +
      helpURL +
      '">资产配置与再平衡 ↗</a>　<a target="_blank" href="https://www.investor.gov/introduction-investing/investing-basics/how-stock-markets-work/types-orders">订单类型 ↗</a>　<a target="_blank" href="https://www.federalreserve.gov/publications/may-2021-asset-valuations.htm">美联储资产估值 ↗</a></p>',
  );
}
function simPage() {
  const r = practice.run,
    c = r.config,
    last = r.log.at(-1),
    m = last?.month || 0,
    done = m === 12;
  const amounts = last?.amounts || r.initial,
    nav = trSum(amounts),
    paths = S.path(r),
    series = r.log.flatMap((x) => x.monthly);
  const title = done
    ? r.selected == null
      ? "加权路径"
      : esc(c.cases[r.selected].name)
    : r.selected == null
      ? "加权路径"
      : "盲抽 · 年末揭晓";
  $("labBody").oninput = null;
  $("labBody").innerHTML =
    '<div class="row wrap gap"><strong>' +
    title +
    '</strong><div class="fill"></div><span class="muted">第 ' +
    m +
    " / 12 月</span>" +
    tb("查看假设", "assumptions") +
    tb("结束并归档", "finish") +
    "</div>" +
    '<div class="meter gap"><div style="width:' +
    (100 * m) / 12 +
    '%"></div></div>' +
    metrics([
      ["训练资产 · " + unit(c), fmt(nav)],
      ["累计收益", color((nav / c.capital - 1) * 100)],
      ["最大回撤", color(100 * (last?.worst || 0))],
      ["现金占比", fmt((100 * amounts.at(-1)) / nav, 1) + "%"],
    ]) +
    (last?.breach
      ? '<div class="alert"><b>本期触及 ' +
        fmt(c.limit, 1) +
        "% 回撤预算</b><p>开盘前的应对计划　" +
        esc(c.plan || "未填写") +
        "</p></div>"
      : "") +
    '<div class="row wrap small"><div class="segments" id="trViews"><button id="navCurve">组合净值</button><button id="priceCurve">标的走势</button></div><div class="fill"></div><small>仅显示已揭晓月份</small></div><div id="curveLegend" class="row wrap small"></div><div id="trainingPlot"></div>' +
    (last
      ? macroLesson(r, last) + feedback(r, last)
      : '<div class="lesson"><strong>开盘前的判断</strong><p>' +
        esc(c.thesis) +
        "</p><small>此后的每次交易会计入单边成本。盲抽模式在全部回合完成后揭晓。</small></div>") +
    '<div class="row wrap gap"><h3>虚拟行情与仓位</h3><div class="fill"></div><small>起点 100 · 回撤预算 ' +
    fmt(c.limit, 1) +
    "%</small></div>" +
    table(
      ["标的", "当前点位", "本期变化", "当前仓位", ...(done ? [] : ["目标 %"])],
      c.assets.map((a, i) => [
        labelAsset(a),
        fmt(100 * paths[i][m]),
        last ? color(100 * last.market[i]) : "—",
        fmt((100 * amounts[i]) / nav) + "%",
        ...(done
          ? []
          : [
              '<input aria-label="' +
                esc(a.symbol) +
                ' 目标仓位" type="number" class="trWeight" step="any" min="0" max="100" value="' +
                Math.floor((amounts[i] / nav) * 10000) / 100 +
                '" disabled>',
            ]),
      ]),
    ) +
    (done ? recap(r) : choice(r)) +
    (r.log.length
      ? '<details class="gap" ' +
        (done ? "open" : "") +
        "><summary>逐期决策日志 · " +
        r.log.length +
        "</summary>" +
        journal(r) +
        "</details>"
      : "") +
    '<div class="row gap wrap">' +
    tb("导出已揭晓记录", "export") +
    tb("问 GPT 教练", "coach") +
    "</div>";
  const points = [{ month: 0, total: c.capital, hold: c.capital }, ...series];
  function showPlot(prices){
  r.prices=prices;
  $("navCurve").classList.toggle("active",!prices);
  $("priceCurve").classList.toggle("active",prices);
  const view = makeChart("trainingPlot", 1);
  const strokes=[teal,...colors,red,"#67c9f4","#ed9be9","#bedd76","#8b8df8","#ec9150"];
  const curves=prices?c.assets.map((a,i)=>[labelAsset(a),strokes[i],p=>100*paths[i][p.month]]):[
    ["初始仓位不动", colors[0],p=>p.hold],
    ["训练组合", teal,p=>p.total],
  ];
  $("curveLegend").innerHTML=curves.map(([n,col])=>dot(col,n)).join("");
  for (const [,stroke,read] of curves) {
    const series = view.addSeries(LC.LineSeries, {
      color: stroke,
      lineWidth: 2,
      pointMarkersVisible: true,
      pointMarkersRadius: 3,
      lastValueVisible: false,
      priceLineVisible: false,
    });
    series.setData(
      points.map((p) => ({ time: 86400 * (1 + p.month), value: read(p) })),
    );
  }
  const tick = (t) => "M" + Math.round(t / 86400 - 1);
  view.applyOptions({
    timeScale: {
      tickMarkFormatter: tick,
      fixLeftEdge: true,
      fixRightEdge: true,
    },
    localization: { timeFormatter: tick },
    handleScroll: false,
    handleScale: false,
  });
  view.timeScale().setVisibleLogicalRange({ from: -0.2, to: 12.2 });
  }
  $("navCurve").onclick=()=>showPlot(false);
  $("priceCurve").onclick=()=>showPlot(true);
  showPlot(r.prices||false);
  if (!done) bindChoice(r);
  else
    $("reviewText").oninput = (e) => {
      r.review = e.target.value;
      remember();
    };
}
function macroLesson(r, x) {
  const titles = ["增长修正", "通胀意外", "实际利率", "风险溢价", "额外盈利"];
  return (
    '<div class="row wrap"><strong>本期宏观变化</strong><small>假设增量' +
    (r.selected === null ? " · 权重平均" : "") +
    '</small><div class="fill"></div>' +
    tb("去掉一项冲击试试", "whatif") +
    "</div>" +
    '<div class="trShifts">' +
    titles
      .map(
        (name, i) =>
          "<span><small>" +
          name +
          "</small><b>" +
          signs(x.signals.shifts[i], 2) +
          " " +
          (i < 2 ? "pp" : units[i]) +
          "</b></span>",
      )
      .join("") +
    "</div>"
  );
}
function whatIf() {
  const r = practice.run,
    x = r.log.at(-1),
    names = [...factors, "个体修正", "途中波动"];
  modal(
    "反事实练习",
    show(
      "保持期初仓位、交易成本和其他假设不变。先判断去掉某项影响后，本期组合表现会变好还是变差。",
    ) +
      '<div class="gap">' +
      select(
        "omit",
        "从路径起点移除这一项",
        names.map((n, i) => [i, n]),
        2,
      ) +
      '</div><div class="row gap">' +
      tb("表现更好", "guess", "soft", "1") +
      tb("基本不变", "guess", "soft", "0") +
      tb("表现更差", "guess", "soft", "-1") +
      '</div><div id="effect"></div>',
  );
  $("omit").onchange = () => ($("effect").innerHTML = "");
}
function explainEffect(guess) {
  const r = practice.run,
    x = r.log.at(-1),
    c = r.config,
    k = +$("omit").value,
    other = x.signals.without[k];
  const start = trSum(x.opening) + x.cost;
  const diff = trSum(
    other.map((v, i) => ((v - x.market[i]) * x.opening[i]) / start),
  );
  const hit = Number(guess) === (Math.abs(diff) < 1e-8 ? 0 : Math.sign(diff));
  $("effect").innerHTML =
    '<div class="lesson"><strong>' +
    (hit ? "方向判断一致" : "再核对传导方向") +
    "</strong><p>原收益 " +
    color(100 * x.net) +
    "，移除后 " +
    color(100 * (x.net + diff)) +
    "，变化 " +
    signs(diff * 100, 3) +
    " 个百分点。</p></div>" +
    table(
      ["本期", "原收益", "移除后", "组合变化 pp"],
      c.assets.map((a, i) => [
        labelAsset(a),
        color(x.market[i] * 100),
        color(other[i] * 100),
        signs((((other[i] - x.market[i]) * x.opening[i]) / start) * 100, 3),
      ]),
    ) +
    '<div class="label gap">每次只移除一个因素，重新计算本期价格比值。不同因素之间存在交互，各次变化不能直接相加。这里只检验模型内的假设。</div>';
}
function feedback(r, x) {
  const q = lessons[x.quizId],
    c = r.config;
  const idx = x.contributions.reduce(
    (best, v, i) => (Math.abs(v) > Math.abs(x.contributions[best]) ? i : best),
    0,
  );
  return (
    '<div class="lesson"><div class="row wrap"><strong>第 ' +
    x.month +
    ' 月回看</strong><span class="tag">' +
    esc(x.mood) +
    '</span><div class="fill"></div>' +
    color(x.net * 100) +
    "</div>" +
    "<p>本期不交易会得到 " +
    color(100 * x.noTrade) +
    "，本次操作改变了 " +
    signs(100 * (x.net - x.noTrade)) +
    " 个百分点，费用 " +
    fmt(x.cost) +
    "。" +
    (Math.abs(x.contributions[idx]) > 1e-9
      ? labelAsset(c.assets[idx]) +
        " 的贡献幅度最大，为 " +
        signs(100 * x.contributions[idx]) +
        " 个百分点。"
      : "本期持仓没有价格损益。") +
    "</p>" +
    "<p>你给 " +
    labelAsset(c.assets[0]) +
    " 的上涨概率为 " +
    fmt(x.prob, 0) +
    "%，实际变化 " +
    color(x.market[0] * 100) +
    "。本期 Brier 分数 " +
    fmt(x.brier, 3) +
    "，越低越好。</p>" +
    '<div class="sep"><b class="' +
    (x.answer === q[3] ? "teal" : "warn") +
    '">' +
    (x.answer == null
      ? "本期知识点"
      : x.answer === q[3]
        ? "回答正确"
        : "再看一步") +
    " · " +
    q[0] +
    "</b><p>" +
    q[2][q[3]] +
    "。" +
    q[4] +
    "</p></div></div>"
  );
}
function choice(r) {
  const c = r.config,
    m = r.log.at(-1)?.month || 0,
    q = lessons[m];
  return (
    '<form id="decision"><div class="row gap wrap">' +
    select(
      "trOrder",
      "这次如何操作",
      [
        ["hold", "保持现有持仓"],
        ["edit", "自定目标权重"],
        ["restore", "恢复初始比例"],
        ["cash", "全部转为现金"],
      ],
      "hold",
    ) +
    '<div id="tradePreview" class="label fill"></div></div>' +
    '<div class="panel"><h3>推进到第 ' +
    (m + c.step) +
    ' 月之前</h3><div class="grid">' +
    field(
      "belief",
      labelAsset(c.assets[0]) + " 上涨概率 %",
      50,
      "number",
      'min="0" max="100" required',
    ) +
    select(
      "mood",
      "当前感受",
      ["平静", "担忧", "恐惧", "兴奋", "后悔", "犹豫"].map((s) => [s, s]),
      "平静",
    ) +
    '<div class="full">' +
    field(
      "reason",
      "决策依据与改变判断的条件",
      "",
      "text",
      'maxlength="300" placeholder="例如，若盈利继续下修，我会减少成长股仓位"',
    ) +
    "</div></div>" +
    '<div class="sep"><div class="teal small">本期练习 · ' +
    q[0] +
    "</div><p>" +
    q[1] +
    "</p>" +
    q[2]
      .map(
        (s, i) =>
          '<label class="answer"><input type="radio" name="answer" value="' +
          i +
          '">' +
          s +
          "</label>",
      )
      .join("") +
    "</div></div>" +
    '<div class="row wrap" id="trBar"><small class="fill">提交后锁定本期选择</small><button class="primary" type="submit">揭晓下一' +
    (c.step === 1 ? "月" : "季度") +
    ico("arrow") +
    "</button></div></form>"
  );
}
function bindChoice(r) {
  const c = r.config,
    inputs = [...document.querySelectorAll(".trWeight")],
    amounts = r.log.at(-1)?.amounts || r.initial;
  const weights = () => {
    const mode = $("trOrder").value;
    return mode === "hold"
      ? null
      : mode === "cash"
        ? inputs.map(() => 0)
        : mode === "restore"
          ? c.assets.map((a) => a.weight)
          : inputs.map((i) => i.valueAsNumber);
  };
  function preview() {
    try {
      const d = S.trade(amounts, weights(), c.fee);
      $("tradePreview").textContent =
        "交易总额 " +
        fmt(d.turnover) +
        "　费用 " +
        fmt(d.cost) +
        "　余现金 " +
        fmt(d.amounts.at(-1));
    } catch (e) {
      $("tradePreview").textContent = e.message;
    }
  }
  inputs.forEach((i) => (i.oninput = preview));
  $("trOrder").onchange = () => {
    const mode = $("trOrder").value;
    inputs.forEach((input, i) => {
      input.disabled = mode !== "edit";
      input.value =
        mode === "cash"
          ? 0
          : mode === "restore"
            ? c.assets[i].weight
            : input.defaultValue;
    });
    preview();
  };
  preview();
  $("decision").onsubmit = (e) => {
    e.preventDefault();
    try {
      const answer = new FormData(e.target).get("answer");
      S.advance(r, {
        weights: weights(),
        prob: $("belief").valueAsNumber,
        mood: $("mood").value,
        reason: $("reason").value,
        quizId: r.log.length * c.step,
        answer: answer == null ? null : Number(answer),
      });
      remember();
      trainingPage();
    } catch (err) {
      fail(err);
    }
  };
}

function journal(r) {
  return r.log
    .map(
      (x) =>
        '<div class="record"><div class="row wrap"><b>M' +
        x.month +
        "　" +
        esc(x.mood) +
        "</b>" +
        color(x.net * 100) +
        '<div class="fill"></div><small>费用 ' +
        fmt(x.cost) +
        " · 回撤 " +
        pct(x.drawdown * 100) +
        "</small></div>" +
        "<p>" +
        (x.weights
          ? x.weights
              .map(
                (w, i) =>
                  labelAsset(r.config.assets[i]) + " " + fmt(w, 1) + "%",
              )
              .join("　")
          : "维持仓位") +
        "</p><p>" +
        esc(x.reason || "未填写理由") +
        "</p>" +
        "<small>上涨判断 " +
        x.prob +
        "%　实际 " +
        pct(x.market[0] * 100) +
        "　Brier " +
        fmt(x.brier, 3) +
        "</small>" +
        "<details><summary>" +
        lessons[x.quizId][0] +
        " · 查看解析</summary>" +
        lessons[x.quizId][1] +
        "<p>" +
        lessons[x.quizId][4] +
        "</p></details></div>",
    )
    .join("");
}
function recap(r) {
  const log = r.log,
    x = log.at(-1),
    c = r.config,
    attempts = log.filter((y) => y.answer != null),
    correct = attempts.filter((y) => y.answer === lessons[y.quizId][3]).length;
  const worst = log
      .flatMap((y) => y.monthly)
      .reduce((a, b) => (a.drawdown <= b.drawdown ? a : b)),
    pressure = log.find((x) => x.breach);
  return (
    '<div class="panel"><h3>训练复盘</h3><p>' +
    esc(c.thesis) +
    "</p>" +
    metrics([
      ["不动仓收益", color((x.hold / c.capital - 1) * 100)],
      ["相对损益", signs(x.total - x.hold)],
      ["累计成本", fmt(trSum(log.map((y) => y.cost)))],
      ["知识题答对", correct + " / " + attempts.length],
    ]) +
    "<p>月末最大回撤发生在 M" +
    worst.month +
    "，为 " +
    pct(worst.drawdown * 100) +
    "。" +
    (pressure
      ? "首次触及预算的回合，你记录的情绪是「" +
        esc(pressure.mood) +
        "」。原计划为「" +
        esc(c.plan) +
        "」。"
      : "本轮月末回撤没有触及预算。") +
    "</p>" +
    "<p>平均 Brier 分数 " +
    fmt(trSum(log.map((y) => y.brier)) / log.length, 3) +
    "。每次都填 50% 的对照得分为 0.250。分数为预测概率与结果 0 或 1 之差的平方，多轮练习才有助于观察稳定性。</p>" +
    '<label>写下下一轮要坚持或修改的规则<textarea id="reviewText" rows="2" maxlength="600">' +
    esc(r.review) +
    '</textarea></label><div class="row wrap gap">' +
    tb("同一路径再练", "again", "primary") +
    tb("改变假设", "finish") +
    "</div></div>"
  );
}
function archive(r) {
  if (r.log.length) practice.archives.unshift({ ...r, created: dateNow() });
  practice.run = null;
}
function published(r) {
  return {
    config: r.config,
    pricePaths:S.path(r).map((p,i)=>({symbol:r.config.assets[i].symbol,price:p.slice(0,(r.log.at(-1)?.month||0)+1).map(x=>x*100)})),
    initial: r.initial,
    log: r.log,
    review: r.review,
    selected: r.log.at(-1)?.month === 12 ? r.selected : undefined,
  };
}
function trainingArchives() {
  modal(
    "训练记录",
    practice.archives.length
      ? practice.archives
          .map((r, i) => {
            const x = r.log.at(-1);
            return (
              '<div class="record"><strong>' +
              esc(r.created) +
              " · " +
              x.month +
              " 个月</strong>　" +
              color((x.total / r.config.capital - 1) * 100) +
              "<p>" +
              esc(r.config.thesis) +
              "</p>" +
              "<small>最大回撤 " +
              pct(x.worst * 100) +
              "　" +
              esc(r.review || "") +
              '</small><div class="row gap">' +
              tb("复盘", "inspect", "soft mini", i) +
              tb("同路径复练", "replay", "soft mini", i) +
              tb("导出", "download", "soft mini", i) +
              "</div></div>"
            );
          })
          .join("")
      : show("结束训练后可以在这里查看记录，并沿用原路径尝试不同决策。"),
  );
}
function trainingCoach() {
  $("modal").close();
  document.querySelector(".shell").classList.remove("wide");
  $("ask").value = practice.run?.log.length
    ? trainingIdeas()[2][2]
    : trainingIdeas()[0][2];
  $("ask").focus();
}
function drawPage() {
  const y = $("main").scrollTop;
  remember();
  trainingPage();
  $("main").scrollTop = y;
}
async function trainingAction(k, v) {
  const c = practice.setup,
    r = practice.run;
  switch (k) {
    case "method":
      return trainingMethod();
    case "whatif":
      return whatIf();
    case "guess":
      return explainEffect(v);
    case "coach":
      return trainingCoach();
    case "decomp":
      return decomp(+v);
    case "archives":
      return trainingArchives();
    case "inspect": {
      const a = practice.archives[v];
      return modal(
        "历史复盘 · " + esc(a.created),
        show(a.config.thesis) +
          show(
            "情景　" +
              (a.log.at(-1).month === 12
                ? a.config.cases[a.selected]?.name || "加权路径"
                : "中途结束"),
          ) +
          journal(a),
      );
    }
    case "download":
      return download("训练记录-" + v, published(practice.archives[v]));
    case "export":
      return download("已揭晓训练-" + dateNow(), published(r));
    case "assumptions":
      return modal(
        "已锁定的训练条件",
        show(r.config.thesis) +
          '<p class="label gap">顺序为增长、通胀、实际利率、风险溢价、额外盈利。</p>' +
          table(
            ["情景", "权重", "冲击", "节奏"],
            r.config.cases.map((s, i) => [
              esc(s.name),
              fmt(100 * S.distribution(r.config)[i], 1) + "%",
              s.shocks.join(" / "),
              levels[s.shape],
            ]),
          ) +
          show("预算应对　" + r.config.plan),
      );
    case "again":
    case "replay": {
      const picked = k === "again" ? r : practice.archives[v];
      if (
        r &&
        r.log.at(-1)?.month !== 12 &&
        !confirm("归档当前训练并重新开始？")
      )
        return;
      if (r) archive(r);
      practice.setup = structuredClone(picked.config);
      practice.run = {
        config: structuredClone(picked.config),
        initial: picked.initial.slice(),
        selected: picked.selected,
        log: [],
      };
      $("modal").close();
      break;
    }
    case "finish":
      if (
        r.log.at(-1)?.month !== 12 &&
        !confirm("结束当前训练并保留已完成的回合？")
      )
        return;
      archive(r);
      break;
    case "addCase":
      if (c.cases.length >= 6) throw Error("最多设置 6 个情景");
      c.cases.push({
        name: "新情景 " + (c.cases.length + 1),
        weight: 10,
        shocks: [0, 0, 0, 0, 0],
        shape: "steady",
      });
      return drawPage();
    case "dropCase":
      if (c.cases.length === 1) throw Error("至少保留一个情景");
      c.cases.splice(+v, 1);
      return drawPage();
    case "dropAsset":
      c.assets.splice(+v, 1);
      return drawPage();
    case "addAsset":
      return addAssetDialog();
    case "pick": {
      let code = v.trim().toUpperCase();
      if (/^\d{6}$/.test(code)) code += /^[569]/.test(code) ? ".SS" : ".SZ";
      if (!(
        Object.hasOwn(S.indexes, code) ||
        /^(?:[A-Z]{1,7}(?:-[A-Z])?|\d{6}\.(SS|SZ))$/.test(code)
      ))
        throw Error("请检查代码");
      if (c.assets.length >= 10 || c.assets.some((a) => a.symbol === code))
        throw Error("请使用不同代码，最多十项");
      if (
        c.assets.length &&
        code.includes(".") !== c.assets[0].symbol.includes(".")
      )
        throw Error("请先移除原币种的标的，按美元或人民币单独训练");
      c.assets.push(S.asset(code));
      $("modal").close();
      return drawPage();
    }
    case "import":
      return modal(
        "载入模拟组合",
        state.plans.length
          ? show(
              "取上次预览中的当前权重，按模拟总资产建立独立训练盘。最多 10 项。",
            ) +
              state.plans
                .map((p, i) =>
                  tb(esc(strategyName(p.params)), "load", "link", i),
                )
                .join("")
          : show(
              "模拟组合还是空的。可先在策略回测中加入组合，或直接在训练页设置标的。",
            ),
      );
    case "load": {
      const x = state.plans[v],
        p = x.preview;
      if (!p.current || x.params.symbols.length > 10)
        throw Error("请先更新组合预览，标的数量上限为 10");
      c.assets = x.params.symbols.map((s, i) =>
        S.asset(s, Math.floor((10000 * p.current[i]) / p.nav) / 100),
      );
      c.capital = Number(p.nav.toFixed(2));
      c.fee = x.params.cost;
      $("modal").close();
      return drawPage();
    }
    case "reset":
      if (!confirm("恢复教学模板？历史记录会保留。")) return;
      practice.setup = S.starter();
      break;
    case "begin":
      practice.run = S.start(c);
      break;
  }
  remember();
  trainingPage();
}
