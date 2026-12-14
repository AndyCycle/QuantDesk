"use strict";
const techKey = "quantdesk.tech.v1";
const techState = JSON.parse(localStorage.getItem(techKey) || "null") || {
  symbol: "XAU",
  period: "W",
  tools: ["波浪", "斐波那契", "均线", "RSI"],
  mode: "auto",
  reversal: 8,
  amplitude: 12,
  offset: 0,
  years: 54,
  anchor: 1945,
  watch: null,
  plans: [],
  tab: "levels",
  range: 220,
};
let techCatalog,
  techList = [],
  techData,
  techCycle,
  pickPoints = null,
  techRefreshBusy = false;
const taSave = () => localStorage.setItem(techKey, JSON.stringify(techState));
const taBtn = (label, id, cls = "soft mini", v = "") =>
  btn(label, "ta-" + id, cls, v);
const taPeriods = { D: "日线", W: "周线", M: "月线" };
const taTabs = {
  levels: "点位推演",
  wave: "波浪检验",
  ind: "技术指标",
  cycle: "康波研究",
  plans: "判断追踪",
};
const taColors = ["#d596ff", "#f0b666", "#6fb3ff"];
const taPrice = (v, s = techState.symbol) =>
  fmt(
    v,
    ["EURUSD=X", "CNY=X", "HG=F", "NG=F", "^TNX", "JPY=X"].includes(s)
      ? 4
      : s.endsWith(".SS") || s.endsWith(".SZ")
        ? 3
        : 2,
  );
function techIdeas() {
  return [
    [
      "tech",
      "分析黄金周线",
      "用自动斐波那契投影分析伦敦金周线，配合波浪、RSI，列出确认和失效条件。",
    ],
    [
      "chart",
      "检查当前波浪结构",
      "在当前标的周线上用 6% 反转幅度检查波浪、MACD、ATR 和自动斐波那契投影，哪些事实会推翻它？",
    ],
    [
      "book",
      "比较康波周期假设",
      "查看康波，以 1945 年为参考谷年，比较 50、54 和 60 年周期，指出样本限制。",
    ],
  ];
}
function techParams() {
  const {
    symbol,
    period,
    tools,
    mode,
    reversal,
    offset,
    amplitude,
    years,
    anchor,
    anchors,
  } = techState;
  return {
    symbol,
    period,
    tools,
    mode,
    reversal,
    offset,
    amplitude,
    years,
    anchor,
    ...(mode === "manual" ? { anchors } : {}),
  };
}
function applyTechnical(p) {
  const t = techState;
  if (t.symbol !== p.symbol) {
    t.offset = 0;
    t.mode = "auto";
    delete t.anchors;
  }
  Object.assign(t, p);
  t.tab = p.tools?.includes("康波")
    ? "cycle"
    : p.tools?.includes("斐波那契")
      ? "levels"
      : p.tools?.includes("波浪")
        ? "wave"
        : "ind";
  taSave();
}
function techWatch() {
  if (!techCatalog || !techState.watch) return;
  const t = techState,
    groups = {};
  for (const s of t.watch) {
    const row = techList.find((x) => x.symbol === s),
      info = row ||
        techCatalog.catalog[s] || { symbol: s, name: s, group: "股票与基金" };
    (groups[info.group] ??= []).push(info);
  }
  $("nWatch").textContent = t.watch.length;
  $("quotes").innerHTML =
    taBtn(ico("settings") + " 管理跟踪列表", "manage", "soft ta-manage") +
    Object.entries(groups)
      .map(
        ([g, items]) =>
          '<div class="ta-group">' +
          esc(g) +
          "</div>" +
          items
            .map((m) => {
              const label = m.name || m.symbol;
              return taBtn(
                '<span class="sym"><strong>' +
                  esc(label) +
                  "</strong><small>" +
                  esc(m.symbol) +
                  " · " +
                  esc(m.date?.slice(5) || "—") +
                  '</small></span><span class="num">' +
                  taPrice(m.price, m.symbol) +
                  '</span><span class="move ' +
                  tone(m.pct) +
                  '">' +
                  (m.warning ? "核对" : pct(m.pct)) +
                  "</span>",
                "symbol",
                "ticker " + (m.symbol === t.symbol ? "active" : ""),
                m.symbol,
              );
            })
            .join(""),
      )
      .join("");
  document.querySelectorAll("#quotes .ticker").forEach((b) => {
    const x = techList.find((q) => q.symbol === b.dataset.v);
    b.title =
      x?.warning || [x?.date, x?.unit, x?.source].filter(Boolean).join(" · ");
  });
}
function taManage() {
  const t = techState;
  const groups = {};
  for (const x of Object.values(techCatalog.catalog))
    (groups[x.group] ??= []).push(x);
  const custom = [...new Set([...state.watch, ...t.watch])].filter(
    (s) => !techCatalog.catalog[s],
  );
  if (custom.length)
    groups["自选股票与基金"] = custom.map((symbol) => ({
      symbol,
      name: symbol,
    }));
  modal(
    "管理大类资产 · " + t.watch.length + "/40",
    '<form id="taSearch" class="row"><input id="taCode" maxlength="15" placeholder="股票、ETF 或六位沪深代码" required><button class="primary">添加</button></form><p class="label gap">点选添加或移除。移除自选后仍保留已写入的跟踪记录。</p>' +
      Object.entries(groups)
        .map(
          ([g, items]) =>
            '<div class="ta-group">' +
            esc(g) +
            '</div><div class="row wrap">' +
            items
              .map((m) =>
                taBtn(
                  (t.watch.includes(m.symbol) ? "✓ " : "＋ ") + esc(m.name),
                  "toggle",
                  "soft mini " + (t.watch.includes(m.symbol) ? "ta-on" : ""),
                  m.symbol,
                ),
              )
              .join("") +
            "</div>",
        )
        .join("") +
      '<div class="gap row">' +
      taBtn("完成", "done", "primary") +
      "</div>",
  );
  $("taSearch").onsubmit = async (e) => {
    e.preventDefault();
    const [m] = await call("tech-board", { symbols: [$("taCode").value] });
    if (m.warning && !m.date) throw Error(m.warning);
    if (!t.watch.includes(m.symbol)) await technicalAction("toggle", m.symbol);
  };
  $("taSearch").onsubmit = wrapTask($("taSearch").onsubmit);
}
function wrapTask(fn) {
  return (e) => Promise.resolve(fn(e)).catch(fail);
}
async function boardLoad(refresh = false) {
  const t = techState;
  const codes = [
    ...new Set([
      ...t.watch,
      t.symbol,
      ...t.plans.filter((p) => !p.archived).map((p) => p.symbol),
    ]),
  ];
  techList = await call("tech-board", { symbols: codes, refresh });
  if (state.page === "tech") techWatch();
  await taCheck();
  if (state.page === "tech" && t.tab === "plans" && $("taLower")) renderTaTab();
}
async function techRefresh() {
  if (techRefreshBusy) return;
  techRefreshBusy = true;
  $("refresh").disabled = true;
  $("status").textContent = "更新跨资产行情与判断…";
  try {
    await Promise.all([
      boardLoad(true),
      updateMacro(true),
      ...(techState.tab === "cycle" ? [loadLongCycle(true)] : []),
    ]);
    const misses = techList.filter((x) => x.warning);
    if (state.page === "tech") await navigate("tech");
    $("status").textContent = misses.length
      ? "部分来源未更新 · 核对日期"
      : "技术行情与判断已检查";
    if (misses.length)
      toast(misses.map((x) => x.symbol + " " + x.warning).join(" / "));
    else toast("技术行情已更新，跟踪条件已重算");
  } finally {
    $("refresh").disabled = false;
    techRefreshBusy = false;
  }
}
async function technicalPage(ticket) {
  const t = techState;
  pickPoints = null;
  techData = null;
  $("main").innerHTML =
    '<section id="ta"><div id="taBar"></div><div id="taPlotArea"></div><div class="tabs" id="taTabs"></div><div id="taLower"></div></section>';
  if (!techCatalog) techCatalog = await call("tech-catalog");
  if (ticket !== renderId) return;
  t.watch ??= techCatalog.symbols.slice();
  taSave();
  techWatch();
  if (!techList.length && t.plans.some((p) => !p.archived)) {
    techRefresh().catch(fail);
  } else if (!techList.length || !techList.some((m) => m.symbol === t.symbol))
    boardLoad().catch(fail);
  $("taBar").innerHTML =
    '<div class="bar">' +
    taBtn(ico("search") + esc(t.symbol), "manage", "issue") +
    '<div class="segments">' +
    Object.entries(taPeriods)
      .map(([k, v]) => taBtn(v, "period", k === t.period ? "active" : "", k))
      .join("") +
    '</div><div class="fill"></div>' +
    taBtn("黄金周线", "example") +
    taBtn("工具说明", "guide") +
    taBtn(ico("plus") + " 跟踪判断", "track", "primary mini") +
    "</div>" +
    '<div class="taTools row wrap">' +
    techCatalog.tools
      .map((k) =>
        taBtn(k, "tool", t.tools.includes(k) ? "ta-on mini" : "mini", k),
      )
      .join("") +
    "</div>";
  $("taPlotArea").innerHTML = show(
    "正在读取已完成的 " + taPeriods[t.period] + "…",
  );
  try {
    const m = await call("tech-chart", techParams());
    if (ticket !== renderId) return;
    techData = m;
    renderTaChart();
  } catch (e) {
    if (ticket !== renderId) return;
    $("taPlotArea").innerHTML =
      show(e.message, "warn panel") + taBtn("重置参数", "reset");
  }
  renderTaTab();
}
function renderTaChart() {
  const m = techData,
    t = techState,
    b = m.bar,
    has = (s) => t.tools.includes(s),
    last = m.last,
    delta = (b[4] / m.previous.close - 1) * 100;
  $("source").textContent = m.source + " · " + b[0];
  const warned =
    m.warning ||
    ((Date.parse(dateNow()) - Date.parse(m.lastDaily)) / 86400000 > 5
      ? "日线已超过 5 天，请更新或核对来源"
      : "");
  $("taPlotArea").innerHTML =
    '<div class="taHero row wrap"><div><h2>' +
    esc(m.name) +
    "</h2><small>" +
    esc(m.unit) +
    " · " +
    b[0] +
    " · " +
    taPeriods[t.period] +
    '收盘</small></div><div class="fill"></div><div><b>' +
    taPrice(b[4]) +
    "</b>　" +
    color(delta) +
    "</div></div>" +
    (warned ? show(warned, "warn small") : "") +
    '<div id="taLegend" class="row wrap small"></div><div id="taPlot"></div>' +
    '<div class="row wrap taBottom"><a target="_blank" href="' +
    esc(m.url) +
    '">' +
    esc(m.source) +
    " ↗</a><small>末日线 " +
    m.lastDaily +
    '</small><div class="fill"></div>' +
    [80, 220, 520, 0]
      .map((n) =>
        taBtn(
          n ? n + " 根" : "全部",
          "range",
          "mini " + (t.range === n ? "ta-on" : ""),
          n,
        ),
      )
      .join("") +
    "</div>";
  const view = makeChart("taPlot", 1),
    digits = taPrice(1).split(".")[1].length;
  const candle = view.addSeries(LC.CandlestickSeries, {
    upColor: teal,
    downColor: red,
    borderVisible: false,
    wickUpColor: teal,
    wickDownColor: red,
    priceFormat: { type: "price", precision: digits, minMove: 10 ** -digits },
  });
  candle.setData(
    m.bars.map(([time, open, high, low, close]) => ({
      time,
      open,
      high,
      low,
      close,
    })),
  );
  const legend = [];
  function overlay(key, n, col, width = 1) {
    const rows = m.indicators
      .filter((x) => x[key] != null)
      .map((x) => [x.date, x[key]]);
    if (rows.length) {
      line(view, rows, col, width);
      legend.push(dot(col, n + " " + taPrice(last[key])));
    }
  }
  if (has("均线"))
    ["ma20", "ma60", "ma200"].forEach((k, j) =>
      overlay(k, k.toUpperCase(), colors[j]),
    );
  if (has("通道")) {
    overlay("high20", "前高", "#5cb6d2");
    overlay("low20", "前低", "#5cb6d2");
  }
  if (has("布林带")) {
    overlay("upper", "布林上", "#90adcf");
    overlay("lower", "布林下", "#90adcf");
  }
  const priceLine = (price, stroke, title, style = 2) =>
    candle.createPriceLine({
      price,
      color: stroke,
      lineWidth: 1,
      lineStyle: style,
      axisLabelVisible: true,
      title,
    });
  if (has("ATR") && last.atr) {
    priceLine(b[4] + last.atr, "#73bef0", "+ATR");
    priceLine(b[4] - last.atr, "#73bef0", "−ATR");
  }
  if (has("斐波那契"))
    m.projections.forEach((p, j) => {
      const col = taColors[j];
      legend.push(dot(col, esc(p.name)));
      for (const l of p.levels)
        if (
          (t.showAll
            ? [0.382, 0.618, 1, 1.382, 1.618, 2]
            : [0.382, 0.618, 1, 1.382, 1.618]
          ).includes(l.ratio) &&
          (t.showAll || Math.abs(l.price - b[4]) < Math.abs(b[4]) * 0.23)
        )
          priceLine(
            l.price,
            col,
            (j ? "Ⅱ " : "Ⅰ ") + fmt(l.ratio * 100, 1) + "%",
            3,
          );
    });
  if (has("波浪") && m.allPoints.length) {
    const points = m.allPoints.slice(0, m.allPoints.length - t.offset);
    if (points.length) {
      const zig = line(
        view,
        points.map((x) => [x.date, x.price]),
        "#b1c2d7",
        2,
      );
      const count = m.wave?.match ? 6 : 4;
      LC.createSeriesMarkers(
        zig,
        points
          .slice(-count)
          .map((x, i, arr) => ({
            time: x.date,
            position: x.kind === "高" ? "aboveBar" : "belowBar",
            shape: "circle",
            color: colors[0],
            text:
              arr.length === count
                ? count === 6
                  ? String(i)
                  : ["起", "A?", "B?", "C?"][i]
                : x.kind,
            size: 0.5,
          })),
      );
      const x = points.at(-1);
      if (!t.offset && x.date < b[0]) {
        const pending = line(
          view,
          [
            [x.date, x.price],
            [b[0], b[4]],
          ],
          "#8798ad",
          2,
        );
        pending.applyOptions({ lineStyle: 2 });
      }
      legend.push(dot("#b1c2d7", "收盘转折 " + t.reversal + "%"));
    }
  }
  for (const plan of t.plans
    .filter(
      (x) => !x.archived && x.symbol === t.symbol && x.period === t.period,
    )
    .slice(0, 2)) {
    priceLine(plan.trigger, teal, "确认", 0);
    priceLine(plan.failure, red, "失效", 0);
  }
  const oscillator = t.tools
    .filter((s) => ["RSI", "MACD", "波动率", "ATR"].includes(s))
    .at(-1);
  if (oscillator) {
    const sub = (key, title, col, type = LC.LineSeries) => {
      const s = view.addSeries(
        type,
        {
          color: col,
          lineWidth: 2,
          lastValueVisible: true,
          priceLineVisible: false,
          priceFormat: {
            type: "price",
            precision: digits,
            minMove: 10 ** -digits,
          },
        },
        1,
      );
      s.setData(
        m.indicators
          .filter((x) => x[key] != null)
          .map((x) => ({
            time: x.date,
            value: x[key],
            ...(key === "hist" ? { color: x[key] >= 0 ? teal : red } : {}),
          })),
      );
      legend.push(dot(col, title + " " + taPrice(last[key])));
      return s;
    };
    if (oscillator === "MACD") {
      sub("hist", "柱", teal, LC.HistogramSeries);
      sub("dif", "DIF", colors[1]);
      sub("dea", "DEA", colors[0]);
    } else if (oscillator === "RSI") {
      const s = sub("rsi", "RSI 14", "#cfa1ff");
      for (const price of [30, 70])
        s.createPriceLine({
          price,
          color: "#75859b",
          lineWidth: 1,
          lineStyle: 2,
        });
    } else if (oscillator === "波动率") sub("vol", "20 期波动 %", colors[0]);
    else sub("atr", "ATR 14", colors[1]);
    view.panes()[1].setHeight(100);
  }
  $("taLegend").innerHTML = legend.join("");
  const len = m.bars.length;
  view
    .timeScale()
    .setVisibleLogicalRange({
      from: Math.max(0, len - (t.range || len)),
      to: len + (innerWidth > 1100 ? Math.min(38, (t.range || len) * 0.17) : 6),
    });
  view.subscribeClick((e) => {
    if (!pickPoints || !e.time) return;
    const bar = m.bars.find((row) => row[0] === e.time);
    if (!bar) return;
    const y = candle.coordinateToPrice(e.point.y);
    if (y == null) return;
    const chosen = [bar[2], bar[3], bar[4]].sort(
      (a, b) => Math.abs(a - y) - Math.abs(b - y),
    )[0];
    pickPoints.push(chosen);
    $("taPick").textContent =
      "已选 " +
      pickPoints.map((x) => taPrice(x)).join(" → ") +
      "　" +
      pickPoints.length +
      "/3";
    if (pickPoints.length === 3) {
      if (pickPoints[0] === pickPoints[1]) {
        pickPoints = [];
        toast("前两个价格重复，请重新选点");
        return;
      }
      if (!t.tools.includes("斐波那契")) t.tools.push("斐波那契");
      t.anchors = pickPoints.slice();
      t.mode = "manual";
      pickPoints = null;
      t.tab = "levels";
      navigate("tech");
    }
  });
}
function timeMeasure(m) {
  const days = m.bars.map((b, i) => [i, b[0]]).reverse();
  const a = m.pivots.at(-2)?.index ?? Math.max(0, days.length - 18),
    b = m.pivots.at(-1)?.index ?? days.length - 1;
  return (
    '<div class="panel"><strong>时间测量 · T</strong><div class="row wrap taControls">' +
    select("taFrom", "起点", days, a) +
    select("taTo", "终点", days, b) +
    taBtn("测量", "time") +
    '</div><div id="timeOut" class="label">取两个交易周期之间的间隔。</div></div>'
  );
}
function calcTime(m) {
  const a = +$("taFrom").value,
    b = +$("taTo").value;
  if (a >= b) throw Error("终点须晚于起点");
  const n = b - a;
  $("timeOut").innerHTML =
    "相隔 " +
    n +
    " 根，首尾都计入为 " +
    (n + 1) +
    " 根。从终点向后测算，取最接近的整根。" +
    table(
      ["比例", "根数", "对应观测"],
      [0.618, 1, 1.618, 2].map((r) => {
        const k = Math.round(r * n);
        return [
          r,
          k,
          m.bars[b + k]?.[0] ||
            "未到 · 尚差 " + (b + k - m.bars.length + 1) + " 根",
        ];
      }),
    ) +
    "这些位置只用来安排复查。";
}
function renderTaTab() {
  const t = techState,
    m = techData,
    el = $("taLower");
  if (!el) return;
  $("taTabs").innerHTML = Object.entries(taTabs)
    .map(([k, n]) =>
      taBtn(
        n +
          (k === "plans"
            ? " " + t.plans.filter((p) => !p.archived).length
            : ""),
        "tab",
        "tab " + (t.tab === k ? "active" : ""),
        k,
      ),
    )
    .join("");
  if (t.tab === "plans") {
    renderPlans(el);
    return;
  }
  if (t.tab === "cycle") {
    renderCycle(el).catch(fail);
    return;
  }
  if (!m) {
    el.innerHTML = "";
    return;
  }
  const x = m.last;
  const anchorControls =
    '<div class="row wrap taControls">' +
    field(
      "taRev",
      "收盘反转 %",
      t.reversal,
      "number",
      'step="0.1" min="0.1" max="80"',
    ) +
    field("taOffset", "回退转折数", t.offset, "number", 'min="0" max="200"') +
    field(
      "taAmp",
      "振幅假设 %",
      t.amplitude,
      "number",
      'min="0.1" max="99" step="0.1"',
    ) +
    taBtn("重算", "params") +
    "</div>";
  if (t.tab === "wave") {
    const w = m.wave,
      ps = m.pivots;
    el.innerHTML =
      anchorControls +
      '<div class="lesson">' +
      (w
        ? "<b>" +
          w.direction +
          "普通推动浪 · " +
          (w.match ? "候选结构通过初筛" : "未通过全部条件") +
          "</b><p>" +
          Object.entries(w.rules)
            .map(([k, v]) => (v ? "✓ " : "× ") + k)
            .join("　") +
          "</p>"
        : "<b>未有六个已确认拐点，暂不标推动浪。</b>") +
      "<p>以收盘极值反转确认。0–5 仅为候选数浪，A? B? C? 仅标出最近三段。第五浪越过第三浪是额外筛选，未覆盖截短浪或倾斜三角形。虚线表示尚未确认的末段。</p></div>" +
      table(
        ["转折日", "类型", "价格", "确认日", "相隔根数"],
        ps
          .map((p, i) => [
            p.date,
            p.kind,
            taPrice(p.price),
            p.confirmed,
            i ? p.index - ps[i - 1].index : "—",
          ])
          .reverse(),
      ) +
      timeMeasure(m) +
      '<div class="label gap">在不同反转幅度和级别下重复检验。回退仅切换用于数浪和投影的拐点，行情仍显示至最新。若用于历史检验，请从确认日以后计算。</div>';
    return;
  }
  if (t.tab === "ind") {
    const names = {
      ma20: "MA 20",
      ma60: "MA 60",
      ma200: "MA 200",
      high20: "前 20 期最高",
      low20: "前 20 期最低",
      upper: "布林上轨",
      lower: "布林下轨",
      atr: "ATR 14",
      rsi: "RSI 14",
      dif: "MACD 快线",
      dea: "MACD 信号线",
      hist: "MACD 柱",
      vol: "20 期波动率 %",
    };
    el.innerHTML =
      '<p class="label">均线、通道和布林带叠加在主图。副图显示最后开启的振荡指标。点选价格可写入跟踪草稿。</p>' +
      table(
        ["指标", m.previous.date, x.date, "变化"],
        Object.entries(names).map(([k, n]) => [
          n,
          taPrice(m.previous[k]),
          x[k] == null
            ? "—"
            : ["rsi", "dif", "dea", "hist", "atr", "vol"].includes(k)
              ? taPrice(x[k])
              : pointButton(x[k]),
          x[k] != null && m.previous[k] != null
            ? taPrice(x[k] - m.previous[k])
            : "—",
        ]),
      ) +
      anchorControls +
      '<div class="note gap">按当前周期开盘 ' +
      taPrice(m.bar[1]) +
      " 的 ±" +
      t.amplitude +
      "% 为 " +
      m.amplitude.openBand.map((z) => taPrice(z)).join(" 至 ") +
      "。按本期收盘为 " +
      m.amplitude.closeBand.map((z) => taPrice(z)).join(" 至 ") +
      "。这是幅度假设。波动率为单期对数收益的样本标准差。</div>";
    return;
  }
  const anchors = t.anchors || m.projections[0]?.anchors || [];
  el.innerHTML =
    '<div class="row wrap"><strong>' +
    (t.mode === "manual" ? "手工三点投影" : "已确认拐点 · 自动投影") +
    '</strong><div class="fill"></div>' +
    taBtn("自动取点", "auto") +
    taBtn("图上选三点", "pick") +
    taBtn("手输锚点", "manual") +
    "</div>" +
    '<div id="taPick" class="label gap">' +
    "投影价 = C + 比例 × (B − A)。点击价位进入跟踪草稿。" +
    "</div>" +
    '<div class="row gap wrap"><small>主图显示' +
    (t.showAll ? "主要比例线" : "距收盘 23% 内的主要比例线") +
    "，其余见表</small>" +
    taBtn(t.showAll ? "仅看附近" : "展开主要线", "more") +
    "</div>" +
    m.projections
      .map(
        (p, i) =>
          '<div class="row wrap gap">' +
          dot(taColors[i], p.name) +
          ' <span class="num">' +
          p.anchors.map((z) => taPrice(z)).join(" → ") +
          "</span></div>",
      )
      .join("") +
    (m.projections.length
      ? table(
          ["比例", ...m.projections.map((x) => x.name)],
          m.projections[0].levels.map((l, i) => [
            fmt(100 * l.ratio, 1) + "%",
            ...m.projections.map((p) => pointButton(p.levels[i].price)),
          ]),
        )
      : show("转折不足。降低反转幅度或手工选择三个点。")) +
    anchorControls;
}
function pointButton(v) {
  return taBtn(taPrice(v) + " ↗", "point", "mini ta-point", v);
}
async function loadLongCycle(refresh = false) {
  const { years, anchor } = techState;
  const v = await call("tech-cycle", { years, anchor, refresh });
  if (years === techState.years && anchor === techState.anchor) techCycle = v;
}
async function renderCycle(el) {
  const t = techState;
  el.innerHTML =
    '<div class="row wrap taControls">' +
    field("cycleYears", "周期长度 · 年", t.years, "number", "min=40 max=70") +
    field("cycleAnchor", "参考谷年", t.anchor, "number", "min=1750") +
    taBtn("重新对照", "cycle") +
    '</div><div id="taLong">' +
    show("读取 FRED 工业生产长序列…") +
    "</div>";
  if (
    !techCycle ||
    techCycle.years !== t.years ||
    techCycle.anchor !== t.anchor
  )
    await loadLongCycle();
  if (!$("taLong") || !el.isConnected || t.tab !== "cycle" || !techCycle)
    return;
  const v = techCycle,
    a = v.values;
  const ys = a.map((r) => r[2]),
    mu = trSum(ys) / ys.length,
    sd = Math.sqrt(trSum(ys.map((x) => (x - mu) ** 2)) / ys.length);
  const marks = a.map((r) => (r[2] - mu) / sd),
    extent = Math.max(...marks.map(Math.abs), 1);
  const path = (arr) =>
    arr
      .map(
        (n, i) =>
          (i ? "L" : "M") +
          (18 + (654 * i) / (arr.length - 1)).toFixed(1) +
          " " +
          (91 - (74 * n) / extent).toFixed(1),
      )
      .join(" ");
  const mins = a
    .filter((r) => (r[0] - t.anchor) % t.years === 0)
    .map((x) => x[0]);
  $("taLong").innerHTML =
    '<div class="row wrap small gap">' +
    dot(teal, "美国工业生产 · 10 年年化增速（标准化）") +
    dot(colors[0], "假设长波 · 余弦模板") +
    "</div>" +
    '<svg class="taLongChart" viewBox="0 0 690 198" role="img" aria-label="长期工业增速与假设长波对比"><path d="M18 91H672" stroke="#455061"/>' +
    [-1, 0, 1]
      .map(
        (n) =>
          '<text x="1" y="' + (94 - (74 * n) / extent) + '">' + n + "</text>",
      )
      .join("") +
    '<path d="' +
    path(marks) +
    '" stroke="' +
    teal +
    '" stroke-width="2" fill="none"/><path d="' +
    path(a.map((r) => r[3])) +
    '" stroke="' +
    colors[0] +
    '" stroke-width="2" stroke-dasharray="5 3" fill="none"/>' +
    a
      .map((r, i) =>
        i % 15 === 0
          ? '<text x="' +
            (6 + (654 * i) / (a.length - 1)) +
            '" y="190">' +
            r[0] +
            "</text>"
          : "",
      )
      .join("") +
    "</svg>" +
    show(
      "真实数据 " +
        a[0][0] +
        " 至 " +
        a.at(-1)[0] +
        " 年。选中 " +
        v.years +
        " 年周期，仅覆盖 " +
        fmt((a.at(-1)[0] - a[0][0]) / v.years) +
        " 轮。样本内假设谷年 " +
        mins.join("、") +
        "。起点和长度由你指定，不能据此推出金价转折。",
    ) +
    table(
      ["周期年数", "覆盖轮数", "描述相关 r"],
      v.comparison.map((x) => [x.years, fmt(x.spans), fmt(x.correlation, 3)]),
    ) +
    '<div class="label gap">工业生产先按完整自然年均值计算，再取过去十年复合增速。窗口重叠，样本存在自相关。相关系数对参考谷年敏感，不能解释为预测能力。<a href="' +
    esc(v.url) +
    '" target="_blank">FRED · INDPRO ↗</a></div>' +
    v.warnings.map((x) => show(x, "warn")).join("") +
    taBtn("导出长周期数据", "cycleFile", "soft gap");
}
async function taCheck() {
  const plans = techState.plans.filter((p) => !p.archived);
  if (!plans.length) return;
  const rows = await call("tech-plans", { plans });
  plans.forEach((x, i) => {
    x.result = rows[i];
  });
  taSave();
}
function taTrack(value) {
  const m = techData,
    t = techState;
  if (!m || m.symbol !== t.symbol) throw Error("先载入有效行情。");
  const x = m.last,
    c = x.close,
    a = x.atr || Math.abs(c) * 0.03;
  const above = value == null || value >= c;
  const start = [x.date, dateNow()].sort().at(-1);
  const exp = new Date(start);
  exp.setUTCDate(exp.getUTCDate() + 180);
  modal(
    "跟踪 " + esc(t.symbol) + " · " + taPeriods[t.period],
    '<p class="label">已完成收盘 ' +
      taPrice(c) +
      " · " +
      x.date +
      '。从记录日之后的首个已完成周期检查，条件按收盘达到或越过判断。预填数值仅为可修改的草稿。</p><form id="taRecord">' +
      '<div class="grid gap">' +
      select(
        "taDir",
        "假设方向",
        [
          ["above", "向上确认"],
          ["below", "向下确认"],
        ],
        above ? "above" : "below",
      ) +
      field(
        "taTrigger",
        "确认线",
        Number((value ?? c + a).toFixed(5)),
        "number",
        'step="any" required',
      ) +
      field(
        "taFail",
        "失效线",
        Number((c + (above ? -1 : 1) * a).toFixed(5)),
        "number",
        'step="any" required',
      ) +
      field(
        "taExpiry",
        "复查截止日",
        exp.toISOString().slice(0, 10),
        "date",
        "required",
      ) +
      "</div>" +
      '<label class="gap">宏观判断与因果依据<textarea id="taWhy" required rows="3" maxlength="600" placeholder="例如，实际利率回落后，黄金能否重新站上前期阻力？"></textarea></label>' +
      '<label class="gap">哪些证据会改变判断<textarea id="taAgainst" maxlength="500" rows="2"></textarea></label><button class="primary gap">冻结判断和点位</button></form>',
  );
  $("taRecord").onsubmit = wrapTask(async (e) => {
    e.preventDefault();
    if (t.plans.filter((p) => !p.archived).length >= 100)
      throw Error("请先归档已完成的判断");
    const rec = {
      symbol: m.symbol,
      name: m.name,
      unit: m.unit,
      start,
      expiry: $("taExpiry").value,
      period: t.period,
      trigger: $("taTrigger").valueAsNumber,
      failure: $("taFail").valueAsNumber,
      direction: $("taDir").value,
      thesis: $("taWhy").value.trim(),
      against: $("taAgainst").value,
      initial: c,
      params: techParams(),
      source: m.url,
      snapshot: {
        last: x,
        projections: m.projections,
        pivots: m.pivots.slice(-6),
      },
      created: new Date().toISOString(),
    };
    if (!rec.thesis) throw Error("请填入判断依据");
    rec.result = (await call("tech-plans", { plans: [rec] }))[0];
    t.plans.unshift(rec);
    t.tab = "plans";
    taSave();
    $("modal").close();
    await navigate("tech");
    $("taTabs").scrollIntoView({ block: "nearest" });
  });
}
function renderPlans(el) {
  const t = techState;
  el.innerHTML =
    '<div class="row wrap">' +
    taBtn("新建判断", "track", "primary mini") +
    taBtn("更新并检查", "check") +
    taBtn("导出记录", "export") +
    "</div>" +
    '<label class="row gap"><input type="checkbox" id="taAuto" style="width:auto;margin:0" ' +
    (t.auto ? "checked" : "") +
    ">工作台开启且技术页可见时每 60 分钟刷新，检查收盘条件</label>" +
    '<p class="label gap">只检查记录日之后的已完成周期。打开技术追踪时检查已有缓存，点更新获取新行情。归档记录停止更新。</p>' +
    (t.plans.length
      ? t.plans
          .map((p, i) => {
            const r = p.result || {},
              s = p.direction === "above",
              err = techList.find((x) => x.symbol === p.symbol)?.warning;
            return (
              '<div class="record"><div class="row wrap"><strong>' +
              esc(p.symbol) +
              " · " +
              taPeriods[p.period] +
              '</strong><span class="tag">' +
              (p.archived ? "已归档 · " : "") +
              esc(r.status || "待检查") +
              '</span><div class="fill"></div><small>' +
              p.start +
              " → " +
              p.expiry +
              "</small></div>" +
              "<p>" +
              esc(p.thesis) +
              '</p><p class="muted">' +
              esc(p.against) +
              "</p>" +
              '<div class="row wrap small"><span class="teal">确认 ' +
              (s ? "≥" : "≤") +
              " " +
              taPrice(p.trigger, p.symbol) +
              '</span><span class="negative">失效 ' +
              (s ? "≤" : "≥") +
              " " +
              taPrice(p.failure, p.symbol) +
              "</span>　" +
              esc(p.unit) +
              "</div>" +
              '<p class="label">起始 ' +
              taPrice(p.initial, p.symbol) +
              " · 已检 " +
              (r.n ?? 0) +
              " 期 · " +
              esc(r.date || p.snapshot.last.date) +
              " 收盘 " +
              taPrice(r.close ?? p.initial, p.symbol) +
              (r.touch ? " · 周期内触及 " + r.touch : "") +
              (r.confirmation ? " · 确认于 " + r.confirmation : "") +
              (r.invalidation ? " · 失效于 " + r.invalidation : "") +
              "</p>" +
              (r.n
                ? '<p class="label">按假设方向计，记录后收盘最大有利变化 ' +
                  color(r.favorable) +
                  "，最大不利变化 " +
                  color(r.adverse) +
                  "。未计交易成本。</p>"
                : "") +
              (err || r.warning ? show(err || r.warning, "warn small") : "") +
              '<div class="row gap wrap">' +
              taBtn("查看图表", "viewPlan", "soft mini", i) +
              taBtn("记录复盘", "review", "soft mini", i) +
              taBtn(p.archived ? "恢复" : "归档", "archive", "mini", i) +
              "</div>" +
              (p.review ? show(p.review, "msg") : "") +
              "</div>"
            );
          })
          .join("")
      : show(
          "暂无跟踪判断。可以点击斐波那契表中的任意点位，再补充确认与失效条件。",
          "panel muted",
        ));
  $("taAuto").onchange = (e) => {
    t.auto = e.target.checked;
    taSave();
  };
}
setInterval(() => {
  if (
    techState.auto &&
    state.page === "tech" &&
    !document.hidden &&
    !$("modal").open &&
    !pickPoints &&
    !document.activeElement.matches(
      'input:not([type="checkbox"]),select,textarea',
    )
  )
    techRefresh().catch(fail);
}, 3600000);
function taGuide() {
  modal(
    "黄金周线与判读顺序",
    '<div class="lesson"><b>一、读三点投影</b><p>以先跌后弹为例，量出 A 到 B 的跌幅，从反弹高点 C 向下投射。先比较 61.8% 和 100% 的投影。共享锚点的投影不能当作独立证据。</p></div>' +
      "<p>二、区分价格触及与周期收盘</p>" +
      show(
        "盘中触及只说明价格经过观察位。若以周收盘为确认条件，应等到该周结束后再复核，并结合 ATR 和历史波动评估幅度。",
      ) +
      '<div class="lesson"><b>三、先定级别再看波浪</b><p>收盘反转达到阈值后确认前一极值。将反转幅度从 8% 调到 5% 或 12%，检查结构是否仍成立。普通推动浪初筛只作为备选解释。斐波那契比例并不能决定价格必须反转。</p></div>' +
      "<p>四、用相互补充的指标交叉检查</p>" +
      show(
        "均线看方向，通道看相对前高前低的位置，布林带看离散程度，ATR 衡量绝对波幅，RSI 和 MACD 观察动能。康波页独立研究长周期假设。",
      ) +
      '<p class="label gap">选择图上三点时按 A、B、C 的顺序点击，吸附到该根的高、低或收盘。点击表格价位冻结依据，后续查验以收盘条件为准。</p>',
  );
}
async function technicalAction(k, v) {
  const t = techState,
    m = techData;
  switch (k) {
    case "manage":
      return taManage();
    case "example":
      t.symbol = "XAU";
      t.period = "W";
      t.mode = "auto";
      t.anchors = null;
      t.tools = ["波浪", "斐波那契", "均线", "RSI"];
      t.offset = 0;
      t.range = 240;
      t.tab = "levels";
      break;
    case "toggle": {
      const at = t.watch.indexOf(v);
      if (at >= 0) {
        if (t.watch.length <= 1) throw Error("请至少保留一个标的");
        t.watch.splice(at, 1);
      } else {
        if (t.watch.length >= 40) throw Error("最多 40 个标的");
        t.watch.push(v);
      }
      taSave();
      techWatch();
      return taManage();
    }
    case "done":
      $("modal").close();
      if (!t.watch.includes(t.symbol)) {
        t.symbol = t.watch[0];
        t.mode = "auto";
        t.offset = 0;
      }
      techList = [];
      break;
    case "symbol":
      if (t.symbol !== v) {
        t.symbol = v;
        t.mode = "auto";
        t.offset = 0;
        delete t.anchors;
      }
      if (t.tab === "cycle") t.tab = "levels";
      document.querySelector(".shell").classList.remove("open");
      break;
    case "period":
      t.period = v;
      t.offset = 0;
      break;
    case "range":
      t.range = +v;
      taSave();
      return renderTaChart();
    case "guide":
      return taGuide();
    case "more":
      t.showAll = !t.showAll;
      taSave();
      renderTaChart();
      return renderTaTab();
    case "time":
      return calcTime(techData);
    case "tool":
      if (v === "康波") {
        t.tab = "cycle";
        taSave();
        renderTaTab();
        $("taTabs").scrollIntoView();
        return;
      }
      if (t.tools.includes(v)) t.tools = t.tools.filter((x) => x !== v);
      else {
        t.tools.push(v);
        t.tab = v === "波浪" ? "wave" : v === "斐波那契" ? "levels" : "ind";
      }
      break;
    case "tab":
      t.tab = v;
      taSave();
      renderTaTab();
      return;
    case "auto":
      t.mode = "auto";
      t.offset = 0;
      if (!t.tools.includes("斐波那契")) t.tools.push("斐波那契");
      break;
    case "pick":
      pickPoints = [];
      $("taPick").textContent = "依次点击图中 A、B、C，吸附到高、低或收盘。";
      if (!t.tools.includes("斐波那契")) t.tools.push("斐波那契");
      $("taPlot").scrollIntoView({ block: "center" });
      return;
    case "manual": {
      const pts = m.projections[0]?.anchors || [];
      modal(
        "手工设置 A、B、C",
        '<form id="taAnchors"><div class="grid">' +
          ["A 起点", "B 终点", "C 反向终点"]
            .map((n, i) =>
              field(
                "taAnc" + i,
                n,
                pts[i] ?? "",
                "number",
                'required step="any"',
              ),
            )
            .join("") +
          '</div><p class="label gap">目标 = C + 比例 × (B − A)。B 高于 A 时向上投影。</p><button class="primary gap">应用三点</button></form>',
      );
      $("taAnchors").onsubmit = wrapTask(async (e) => {
        e.preventDefault();
        const points = [0, 1, 2].map((i) => $("taAnc" + i).valueAsNumber);
        if (points[0] === points[1]) throw Error("前两个锚点不能相同");
        t.mode = "manual";
        t.anchors = points;
        if (!t.tools.includes("斐波那契")) t.tools.push("斐波那契");
        taSave();
        $("modal").close();
        await navigate("tech");
      });
      return;
    }
    case "params":
      for (const id of ["taRev", "taAmp", "taOffset"])
        if (!$(id).value || !$(id).reportValidity())
          throw Error("请检查指标参数");
      t.reversal = $("taRev").valueAsNumber;
      t.offset = $("taOffset").valueAsNumber;
      t.amplitude = $("taAmp").valueAsNumber;
      break;
    case "reset":
      t.mode = "auto";
      t.reversal = 8;
      t.amplitude = 12;
      t.offset = 0;
      break;
    case "cycle": {
      for (const id of ["cycleYears", "cycleAnchor"])
        if (!$(id).value || !$(id).reportValidity())
          throw Error("请检查周期参数");
      t.years = $("cycleYears").valueAsNumber;
      t.anchor = $("cycleAnchor").valueAsNumber;
      taSave();
      return renderTaTab();
    }
    case "cycleFile":
      return download("INDPRO-长期增速", techCycle);
    case "point":
      return taTrack(+v);
    case "track":
      return taTrack();
    case "viewPlan":
      return navigate("tech", t.plans[v].params);
    case "check":
      return techRefresh();
    case "export":
      return download("跨资产判断-" + dateNow(), t.plans);
    case "review": {
      const p = t.plans[v];
      modal(
        "复盘 · " + esc(p.symbol),
        '<textarea id="taReview" rows="6" maxlength="2000">' +
          esc(p.review) +
          "</textarea>" +
          taBtn("保存复盘", "write", "primary gap", v),
      );
      return;
    }
    case "write":
      t.plans[v].review = $("taReview").value;
      taSave();
      $("modal").close();
      return renderTaTab();
    case "archive":
      t.plans[v].archived = !t.plans[v].archived;
      taSave();
      await taCheck();
      return renderTaTab();
  }
  taSave();
  return navigate("tech");
}
