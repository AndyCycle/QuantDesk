"use strict";
const $ = (id) => document.getElementById(id);
const icons = {
  tech: "M2 17l5-9 4 6 6-11 5 9 M2 21h20",
  value:
    "M5 3h14v18H5z M8 7h8 M8 11h1 M12 11h1 M16 11h.1 M8 15h1 M12 15h1 M16 15v3 M8 18h5",
  train: "M2 8l10-5 10 5-10 5-10-5 M6 10v7q6 5 12 0v-7 M22 8v9",
  chart: "M3 3v18h18 M6 15l4-5 4 3 7-9",
  lab: "M9 3h6 M10 3v6l-6 10q-1 2 2 2h12q3 0 2-2L14 9V3 M7 15h10",
  factor: "M4 7h16M4 17h16M8 4v6M16 14v6",
  book: "M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3Z M12 7v14",
  bag: "M3 7h18v13H3Z M8 7V4h8v3 M3 12q9 4 18 0 M12 13v3",
  refresh: "M20 10a8 8 0 1 0-2 8 M20 4v6h-6",
  spark: "M10 3Q10 12 2 13Q10 13 10 22Q11 13 19 13Q11 12 10 3Z M19 2v6M16 5h6",
  settings: "M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M11 16v4",
  clock: "M4 6a9 9 0 1 1-1 9 M4 2v5h5M12 7v6l4 2",
  plus: "M5 12h14M12 5v14",
  up: "M12 20V4M5 11l7-7 7 7",
  close: "M5 5l14 14M5 19 19 5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M16 16l5 5",
  arrow: "M4 12h16M13 5l7 7-7 7",
  expand: "M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5",
  candle: "M7 3v4M4 7h6v10H4ZM7 17v4M17 3v7M14 10h6v6h-6ZM17 16v5",
  compare: "M3 12h18M12 3v18",
  list: "M4 6h16M4 12h16M4 18h16",
};
const ico = (k) =>
  '<i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[k] +
  '"/></svg></i>';
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fmt = (n, d = 2) =>
  n == null
    ? "—"
    : n.toLocaleString("en-US", {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      });
const pct = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + fmt(v) + "%");
const tone = (v) => (v == null ? "muted" : v >= 0 ? "positive" : "negative");
const color = (v) => '<span class="' + tone(v) + '">' + pct(v) + "</span>";
const btn = (label, action, cls = "soft", val = "") =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  action +
  '" data-v="' +
  esc(val) +
  '">' +
  label +
  "</button>";
const opt = (items, value) =>
  items
    .map(
      ([k, n]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (k == value ? "selected" : "") +
        ">" +
        esc(n) +
        "</option>",
    )
    .join("");
const select = (id, label, items, value) =>
  "<label>" +
  label +
  '<select id="' +
  id +
  '">' +
  opt(items, value) +
  "</select></label>";
const field = (id, label, value, type = "text", extra = "") =>
  "<label>" +
  label +
  '<input id="' +
  id +
  '" type="' +
  type +
  '" value="' +
  esc(value) +
  '" ' +
  extra +
  "></label>";
const table = (head, rows) =>
  '<div class="table-scroll"><table><thead><tr>' +
  head.map((s) => "<th>" + s + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>")
    .join("") +
  "</tbody></table></div>";
const metrics = (rows) =>
  '<div class="metrics">' +
  rows
    .map(
      ([name, val]) =>
        "<div><small>" + name + "</small><b>" + val + "</b></div>",
    )
    .join("") +
  "</div>";
const dot = (c, n) =>
  '<span><i class="dot" style="background:' + c + '"></i>' + n + "</span>";
const show = (v, cls = "note") =>
  '<div class="' + cls + '">' + esc(v) + "</div>";
const storageKey = "quantdesk.v1";
const state = {
  page: "chart",
  s: "SPY",
  interval: "D",
  range: "1Y",
  style: "k",
  mas: [20, 60, 200],
  compare: "",
  tab: "overview",
  plans: [],
  notes: [],
  history: [],
  sessions: [],
  model: "codex",
  ...JSON.parse(localStorage.getItem(storageKey) || "{}"),
};
const save = () => localStorage.setItem(storageKey, JSON.stringify(state));
let list = [],
  macro = [],
  current,
  chart,
  bt,
  fac,
  resetRange,
  renderId = 0,
  toastTimer,
  modelList = [];
const LC = LightweightCharts,
  colors = ["#e6b96b", "#85aaff", "#c697f5"],
  teal = "#44c9ae",
  red = "#f57481";
const pages = {
  chart: "行情图表",
  tech: "技术追踪",
  value: "估值推演",
  factor: "因子研究",
  lab: "策略回测",
  bag: "模拟组合",
  train: "情景训练",
  book: "研究中心",
};
const rules = { ma: "均线择时", momentum: "正动量", fixed: "固定权重" };
const macroNames = {
  T5YIFR: "5年后5年通胀补偿",
  T5YIE: "5年通胀补偿",
  T10YIE: "10年通胀补偿",
  DCOILWTICO: "WTI 原油",
  DFII10: "10年实际利率",
  CPIAUCSL: "CPI 同比",
  UNRATE: "失业率",
  MICH: "消费者通胀预期",
};
function toast(t) {
  $("toast").textContent = t;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4600);
}
function modal(title, html) {
  $("modal").innerHTML =
    '<div class="row space"><h2>' +
    title +
    "</h2>" +
    btn(ico("close"), "close", "") +
    '</div><div class="gap">' +
    html +
    '</div><div id="modalError" class="warn small"></div>';
  $("modal").showModal();
}
function fail(e) {
  if ($("modal").open) $("modalError").textContent = e.message;
  else toast(e.message);
}
async function api(path, data) {
  const r = await fetch(
    "/api/" + path,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  const obj = await r.json();
  if (!r.ok) throw Error(obj.error || r.statusText);
  return obj;
}
const call = (method, data = {}) => api("desk/" + method, data);
function download(name, data) {
  const a = document.createElement("a");
  a.download = name + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function syncWatch() {
  if (state.page === "tech") return techWatch();
  $("nWatch").textContent = state.watch.length;
  $("quotes").innerHTML = state.watch
    .map((s) => {
      const v = list.find((x) => x.symbol === s);
      return btn(
        '<span class="sym"><strong>' +
          esc(s) +
          "</strong><small>" +
          esc(v?.name || "待更新") +
          '</small></span><span class="num">' +
          fmt(v?.price, v?.currency === "CNY" ? 3 : 2) +
          '</span><span class="move ' +
          tone(v?.pct) +
          '">' +
          pct(v?.pct) +
          "</span>",
        "symbol",
        "ticker " + (s === state.s ? "active" : ""),
        s,
      );
    })
    .join("");
  document.querySelectorAll(".ticker").forEach((b, i) => {
    const q = list.find((x) => x.symbol === state.watch[i]);
    b.title = q?.warning || q?.date || "";
  });
}
function macroVal(m) {
  const v = m.id === "CPIAUCSL" ? m.year_over_year : m.value;
  return v == null
    ? m.value != null
      ? "缺同比基期"
      : "缺测"
    : fmt(v) + (m.id === "DCOILWTICO" ? " USD" : "%");
}
async function updateMacro(refresh = false) {
  macro = await call("macro", { refresh });
  $("macro").innerHTML = macro
    .map((m) =>
      btn(
        "<span>" +
          macroNames[m.id] +
          '</span><span class="num">' +
          macroVal(m) +
          "</span>",
        "macro",
        "macro-line",
        m.id,
      ),
    )
    .join("");
  if (state.page === "book") research();
}
function macroDetails() {
  modal(
    "宏观观察 · FRED",
    table(
      ["指标", "观测日", "数值"],
      macro.map((m) => [
        '<a target="_blank" href="' +
          esc(m.source_url) +
          '">' +
          macroNames[m.id] +
          " ↗</a>",
        m.observation_date || "缺测",
        macroVal(m),
      ]),
    ) +
      show(
        "按推定可用日过滤，采用当前修订序列。CPI 显示同比。点击指标名称查看原始来源。",
      ) +
      macro
        .filter((m) => m.warnings.some((x) => /缓存|失败|较远/.test(x)))
        .map((m) => show(m.id + " " + m.warnings.join(" "), "warn"))
        .join(""),
  );
}
async function refreshAll() {
  $("refresh").disabled = true;
  $("status").textContent = "正在更新行情与宏观序列…";
  try {
    const codes = [
      ...new Set(
        [
          ...state.watch,
          ...state.plans.flatMap((p) => p.params.symbols),
          state.compare,
        ].filter(Boolean),
      ),
    ];
    const groups = [];
    for (let i = 0; i < codes.length; i += 40)
      groups.push(
        call("quotes", { symbols: codes.slice(i, i + 40), refresh: true }),
      );
    const [parts] = await Promise.all([Promise.all(groups), updateMacro(true)]);
    const q = parts.flat();
    for (const x of state.plans) {
      if (q.some((t) => x.params.symbols.includes(t.symbol) && t.warning))
        continue;
      x.preview = await call("paper", {
        params: x.params,
        last: x.records.at(-1),
      });
    }
    list = q.filter((row) => state.watch.includes(row.symbol));
    syncWatch();
    if (["chart", "bag", "book", "value"].includes(state.page))
      await navigate(state.page);
    else save();
    const errors = q.filter((x) => x.warning).map((x) => x.warning);
    if (macro.some((m) => /missing|stale/.test(m.provenance)))
      errors.push("部分宏观数据缺测或使用旧缓存");
    $("status").textContent = errors.length
      ? "部分更新失败 · 请核对观测日"
      : "本机已连接 · 更新完成";
    if (errors.length) modal("更新记录", errors.map((x) => show(x)).join(""));
    else toast("行情和宏观数据已刷新，已有回测与因子结果需重新运行");
  } finally {
    $("refresh").disabled = false;
  }
}
function makeChart(id, height = 0) {
  chart?.remove();
  const c = LC.createChart($(id), {
    autoSize: true,
    layout: {
      background: { color: "#0e1219" },
      textColor: "#97a4b6",
      fontSize: 11,
      fontFamily: "Segoe UI, sans-serif",
    },
    grid: { vertLines: { color: "#1b222d" }, horzLines: { color: "#202733" } },
    rightPriceScale: {
      borderVisible: false,
      scaleMargins: { top: 0.07, bottom: height ? 0.08 : 0.24 },
    },
    timeScale: { borderColor: "#28303c", timeVisible: false, rightOffset: 3 },
    localization: { dateFormat: "yyyy-MM-dd", locale: "zh-CN" },
    crosshair: { mode: LC.CrosshairMode.Normal },
  });
  chart = c;
  return c;
}
function line(c, points, col, width = 1, visible = false) {
  const l = c.addSeries(LC.LineSeries, {
    color: col,
    lineWidth: width,
    priceLineVisible: false,
    lastValueVisible: visible,
    crosshairMarkerRadius: 3,
  });
  l.setData(points.map(([time, value]) => ({ time, value })));
  return l;
}
function aggregate(bars) {
  if (state.interval === "D") return bars;
  let key,
    arr = [];
  for (const r of bars) {
    let k = r[0].slice(0, 7);
    if (state.interval === "W") {
      const d = new Date(r[0]);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      k = d.toISOString().slice(0, 10);
    }
    if (k !== key) {
      arr.push([...r]);
      key = k;
      continue;
    }
    const t = arr.at(-1);
    t[0] = r[0];
    t[2] = Math.max(t[2], r[2]);
    t[3] = Math.min(t[3], r[3]);
    t[4] = r[4];
    t[5] = t[5] == null || r[5] == null ? null : t[5] + r[5];
  }
  return arr;
}
const avg = (r, n, i = r.length - 1) =>
  i + 1 < n
    ? null
    : r.slice(i + 1 - n, i + 1).reduce((s, x) => s + x[4], 0) / n;
const intervals = { D: "日线", W: "周线", M: "月线" };
function segments(items, action, value) {
  return (
    '<div class="segments">' +
    Object.entries(items)
      .map(([k, n]) => btn(n, action, k === value ? "active" : "", k))
      .join("") +
    "</div>"
  );
}
function renderChart() {
  const { bars: r, symbol: s, currency, name } = current,
    b = r.at(-1),
    change = b[4] / r.at(-2)[4] - 1;
  $("main").innerHTML =
    '<div class="bar">' +
    btn(ico("search") + esc(s), "search", "issue") +
    '<span class="divider"></span>' +
    segments(intervals, "interval", state.interval) +
    '<span class="divider"></span>' +
    btn(ico("candle"), "style", state.style === "k" ? "active" : "", "k") +
    btn(ico("chart"), "style", state.style === "line" ? "active" : "", "line") +
    '<div class="fill"></div>' +
    btn(ico("factor") + "指标", "ma", "") +
    btn(
      ico("compare") + (state.compare ? esc(state.compare) + " ×" : "对比"),
      "compare",
      state.compare ? "active" : "",
    ) +
    btn(ico("expand"), "expand", "") +
    "</div>" +
    '<div class="hero"><span class="asset">' +
    esc(s.slice(0, 3)) +
    "</span><div><h2>" +
    esc(name) +
    "</h2><small>" +
    esc(s) +
    " · " +
    currency +
    " · " +
    b[0] +
    ' 收盘</small></div><div class="fill"></div><div style="text-align:right"><div class="price">' +
    fmt(b[6], currency === "CNY" ? 3 : 2) +
    '</div><div class="change ' +
    tone(change) +
    '">' +
    (change > 0 ? "+" : "") +
    fmt(b[6] - r.at(-2)[6]) +
    "　" +
    pct(change * 100) +
    "</div></div></div>" +
    '<div class="chart-legend" id="legend"></div><div class="plot"><div id="chart"></div></div>' +
    '<div class="ranges">' +
    segments(
      {
        "1M": "1月",
        "3M": "3月",
        "6M": "6月",
        "1Y": "1年",
        "3Y": "3年",
        "5Y": "5年",
        ALL: "全部",
      },
      "range",
      state.range,
    ) +
    '<div class="fill"></div>' +
    btn("估值", "nav", "mini soft", "value") +
    btn("重置视图", "reset", "mini") +
    "</div>" +
    '<div class="tabs">' +
    Object.entries({
      overview: "行情概览",
      signals: "信号事件",
      notes: "研究笔记",
      data: "数据来源",
    })
      .map(([k, n]) =>
        btn(n, "tab", "tab " + (state.tab === k ? "active" : ""), k),
      )
      .join("") +
    '</div><div id="lower"></div>';
  renderLower();
  $("source").textContent = "Yahoo Finance · 复权日线 · " + b[0];
  return drawMarket(renderId);
}
async function drawMarket(ticket) {
  const r = aggregate(current.bars),
    last = r.at(-1),
    months = {
      "1M": 1,
      "3M": 3,
      "6M": 6,
      "1Y": 12,
      "3Y": 36,
      "5Y": 60,
      ALL: 120,
    }[state.range];
  const d = new Date(last[0]);
  d.setUTCMonth(d.getUTCMonth() - months);
  const start = d.toISOString().slice(0, 10);
  const c = makeChart("chart");
  if (state.compare) {
    const compare = await call("market", { symbol: state.compare });
    if (ticket !== renderId || chart !== c) return;
    const map = new Map(compare.bars.map((x) => [x[0], x[4]])),
      pair = r.filter((x) => x[0] >= start && map.has(x[0]));
    if (pair.length < 2) throw Error("有效共同日期不足");
    const normalize = (fn) =>
      pair.map((x) => [x[0], (100 * fn(x)) / fn(pair[0])]);
    line(
      c,
      normalize((x) => x[4]),
      teal,
      2,
      true,
    );
    line(
      c,
      normalize((x) => map.get(x[0])),
      colors[0],
      2,
      true,
    );
    $("legend").innerHTML =
      dot(teal, state.s) +
      dot(colors[0], esc(state.compare)) +
      "<small>" +
      pair[0][0] +
      " 同期起点为 100</small>";
    resetRange = () => c.timeScale().fitContent();
    resetRange();
    return;
  }
  const candles = state.style === "k";
  const main = c.addSeries(
    candles ? LC.CandlestickSeries : LC.AreaSeries,
    candles
      ? {
          upColor: teal,
          downColor: red,
          borderVisible: false,
          wickUpColor: teal,
          wickDownColor: red,
        }
      : {
          lineColor: teal,
          lineWidth: 2,
          topColor: "#1d887053",
          bottomColor: "#1d887000",
        },
  );
  main.setData(
    r.map(([time, open, high, low, close]) =>
      candles ? { time, open, high, low, close } : { time, value: close },
    ),
  );
  state.mas.forEach((n, i) =>
    line(
      c,
      r.slice(n - 1).map((x, j) => [x[0], avg(r, n, j + n - 1)]),
      colors[i],
    ),
  );
  const vol = c.addSeries(LC.HistogramSeries, {
    priceScaleId: "vol",
    priceFormat: { type: "volume" },
    priceLineVisible: false,
    lastValueVisible: false,
  });
  vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vol.setData(
    r
      .filter((x) => x[5] != null)
      .map((x) => ({
        time: x[0],
        value: x[5],
        color: x[4] >= x[1] ? "#247969" : "#954853",
      })),
  );
  function legend(i) {
    const x = r[i],
      label = $("legend");
    label.innerHTML =
      '<span class="muted">' +
      (i === r.length - 1 ? "复权" : x[0]) +
      '</span><span class="' +
      tone(x[4] - x[1]) +
      '">开 ' +
      fmt(x[1]) +
      "　高 " +
      fmt(x[2]) +
      "　低 " +
      fmt(x[3]) +
      "　收 " +
      fmt(x[4]) +
      "</span>" +
      state.mas
        .map(
          (n, j) =>
            '<span style="color:' +
            colors[j] +
            '">MA' +
            n +
            " " +
            fmt(avg(r, n, i)) +
            "</span>",
        )
        .join("");
  }
  legend(r.length - 1);
  c.subscribeCrosshairMove((e) => {
    const i = e.time ? r.findIndex((x) => x[0] === e.time) : -1;
    legend(i < 0 ? r.length - 1 : i);
  });
  resetRange = () =>
    c.timeScale().setVisibleLogicalRange({
      from: Math.max(0, r.findIndex((x) => x[0] >= start) - 1),
      to: r.length + 3,
    });
  resetRange();
}

function renderLower() {
  const r = current.bars,
    b = r.at(-1),
    el = $("lower"),
    s = state.s;
  const ret = (n) =>
    r.length <= n ? null : (b[4] / r.at(-n - 1)[4] - 1) * 100;
  const ma = avg(r, 200),
    high = Math.max(...r.slice(-252).map((x) => x[4]));
  if (state.tab === "overview") {
    el.innerHTML =
      metrics([
        ["近 20 日收益", color(ret(20))],
        ["近 60 日收益", color(ret(60))],
        ["近 252 日收益", color(ret(252))],
        ["距近一年高点", color(100 * (b[4] / high - 1))],
      ]) +
      '<div class="row wrap sep"><span class="tag">日线趋势</span><span class="small">' +
      (ma
        ? "收盘价" +
          (b[4] > ma ? "高于" : "低于或持平") +
          " 200 日均线　" +
          color((b[4] / ma - 1) * 100)
        : "不足 200 根日线") +
      '</span><div class="fill"></div>' +
      btn("回测此标的 " + ico("arrow"), "simulate", "mini soft") +
      "</div>";
    return;
  }
  if (state.tab === "data") {
    el.innerHTML =
      '<div class="gap label">' +
      esc(s) +
      " · " +
      r.length +
      " 个交易日　" +
      r[0][0] +
      " 至 " +
      b[0] +
      "<br>抓取于 " +
      new Date(current.fetched).toLocaleString() +
      '　<a href="' +
      esc(current.url) +
      '" target="_blank">Yahoo Finance ↗</a><br>报价为原收盘。涨跌幅、K 线和指标按复权价计算，成交量为原始量。美东 17 时、北京时间 16 时后才纳入当日数据。页面使用本机缓存，点击更新获取最新日线。<br><a href="https://www.tradingview.com/" target="_blank">TradingView Lightweight Charts™ © 2025 TradingView, Inc.</a></div>';
    return;
  }
  if (state.tab === "notes") {
    el.innerHTML =
      '<div class="row gap"><input placeholder="投资逻辑、反证或下次检查事项" id="note" maxlength="1000">' +
      btn("保存笔记", "note") +
      "</div>" +
      state.notes
        .filter((x) => x.s === s)
        .map(
          (x) =>
            '<div class="sep"><small>' +
            esc(x.date) +
            " · " +
            esc(x.s) +
            " · " +
            fmt(x.price) +
            '</small><div class="msg">' +
            esc(x.body) +
            "</div></div>",
        )
        .join("");
    return;
  }
  const events = [];
  for (let i = r.length - 1; i >= 200 && events.length < 8; i--) {
    const signal = r[i][4] > avg(r, 200, i);
    if (signal !== r[i - 1][4] > avg(r, 200, i - 1))
      events.push([
        r[i][0],
        signal ? "上穿 MA200" : "跌至 MA200 或以下",
        fmt(r[i][4]),
        color(
          i + 21 < r.length ? (r[i + 21][4] / r[i + 1][4] - 1) * 100 : null,
        ),
      ]);
  }
  el.innerHTML =
    '<div class="row gap space"><small>日线交叉 · 下一交易日收盘起算 · 含重叠样本</small>' +
    btn("事件研究", "events", "mini soft") +
    "</div>" +
    table(["触发日", "事件", "复权价", "持有 20 日"], events) +
    (events.length ? "" : show("暂无交叉记录"));
}
const title = (k, desc) =>
  '<section class="page"><h2>' +
  pages[k] +
  '</h2><p class="lead">' +
  desc +
  "</p>";
const split = (v) =>
  v
    .trim()
    .split(/[，,\s、]+/)
    .filter(Boolean);
const dateNow = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
const strategyName = (p) =>
  p.symbols.join(" / ") +
  " · " +
  (p.frequency === "month" ? "月度" : "季度") +
  " " +
  (p.rule === "fixed" ? "" : p.period + " 日") +
  rules[p.rule];
function lab(p = {}) {
  $("main").innerHTML =
    title("lab", "按月末或季末收盘生成信号，在下一共同交易日收盘模拟成交。") +
    '<form class="panel grid" id="simForm"><div class="span2">' +
    field("codes", "标的代码 · 逗号分隔", (p.symbols || [state.s]).join(", ")) +
    "</div>" +
    field(
      "weights",
      "目标权重 % · 留空等权",
      (p.weights || []).join(", "),
      "text",
      'placeholder="例如 60, 40"',
    ) +
    select("rule", "策略规则", Object.entries(rules), p.rule || "ma") +
    field(
      "period",
      "回看交易日",
      p.period ?? 200,
      "number",
      'min="2" max="504" required',
    ) +
    select(
      "frequency",
      "调仓周期",
      [
        ["month", "每月"],
        ["quarter", "每季度"],
      ],
      p.frequency,
    ) +
    field(
      "years",
      "回测年数",
      p.years ?? 5,
      "number",
      'min="1" max="10" required',
    ) +
    field(
      "capital",
      "初始资金",
      p.capital ?? 100000,
      "number",
      'min="1" step="any" required',
    ) +
    field(
      "cost",
      "单边成本 · bp",
      p.cost ?? 5,
      "number",
      'min="0" max="500" step="any" required',
    ) +
    '<div class="full row wrap"><span class="fill label" id="ruleHelp"></span><button class="primary">运行回测 ' +
    ico("arrow") +
    '</button></div></form><div id="output"></div></section>';
  const help = () => {
    $("period").disabled = $("rule").value === "fixed";
    $("ruleHelp").textContent = {
      ma: "各标的收盘高于均线时持有，其他份额留现金。",
      momentum: "回看期内收益为正时持有，其他份额留现金。",
      fixed: "每次恢复目标权重，未分配资金留现金。",
    }[$("rule").value];
  };
  help();
  $("rule").onchange = help;
  $("simForm").oninput = () => {
    $("output").innerHTML = "";
    bt = null;
    chatRender();
  };
  $("simForm").onsubmit = (e) => {
    e.preventDefault();
    compute("backtest", {
      symbols: split($("codes").value),
      weights: $("weights").value.trim() ? split($("weights").value) : null,
      rule: $("rule").value,
      period: $("period").disabled ? 200 : $("period").value,
      frequency: $("frequency").value,
      capital: $("capital").value,
      years: $("years").value,
      cost: $("cost").value,
    });
  };
}
function backtestView(v) {
  const p = v.params,
    st = v.strategy,
    base = v.benchmark,
    last = v.decisions.at(-1);
  $("output").innerHTML =
    '<div class="row space wrap"><strong>' +
    strategyName(p) +
    "</strong>" +
    btn("加入模拟组合", "track", "primary") +
    "</div><small>" +
    v.start +
    " 至 " +
    v.end +
    " · " +
    v.n +
    " 个共同交易日 · " +
    v.currency +
    "</small>" +
    v.notes.map((x) => show(x, "warn small")).join("") +
    metrics([
      ["累计收益", color(st.total)],
      ["年化收益", color(st.annual)],
      ["最大回撤", color(st.drawdown)],
      ["成交笔数", v.count],
    ]) +
    '<div class="row small">' +
    dot(teal, "策略净值") +
    dot(colors[0], "买入持有") +
    '<div class="fill"></div>' +
    btn("导出明细", "exportTest", "mini soft") +
    '</div><div id="series" class="inline-chart"></div>' +
    table(
      ["指标", "年化", "最大回撤", "期末资产"],
      [
        ["策略", color(st.annual), color(st.drawdown), fmt(st.end_value)],
        [
          "买入持有",
          color(base.annual),
          color(base.drawdown),
          fmt(base.end_value),
        ],
      ],
    ) +
    '<p class="label gap">策略从现金起步，首个调仓日建仓。买入持有从区间首日按初始权重配置，不收费用。复权价模拟，允许碎股，现金零息，未计税。累计单边交易成本 ' +
    fmt(v.fees) +
    " " +
    v.currency +
    "。</p>" +
    '<div class="panel"><h3>最近一次目标权重</h3>' +
    p.symbols
      .map((s, i) => s + "　" + fmt(last.target[i]) + "%")
      .join("　 · 　") +
    "<br><small>" +
    last.signal +
    " 信号　" +
    last.date +
    " 模拟调仓</small></div>" +
    "<details><summary>查看成交记录</summary>" +
    table(
      ["代码", "信号日", "成交日", "买入 / 卖出金额", "费用"],
      v.trades
        .slice()
        .reverse()
        .map((t) => [t.symbol, t.signal, t.date, fmt(t.value), fmt(t.fee)]),
    ) +
    "</details>";
  const c = makeChart("series", 1);
  [1, 2].forEach((k, i) =>
    line(
      c,
      v.history.map((r) => [r[0], r[k]]),
      [teal, colors[0]][i],
      2,
    ),
  );
  c.timeScale().fitContent();
}
function factorForm(p = {}) {
  const other = p.other || ("SPY" === state.s ? "QQQ" : "SPY");
  $("main").innerHTML =
    title("factor", "对齐证券与宏观序列，检验阈值事件发生后的历史表现。") +
    '<form id="factorForm" class="panel grid">' +
    field("a", "A · 持有标的", p.symbol || state.s) +
    '<div class="span2">' +
    field(
      "b",
      "B · 同币种代码或 FRED 指标",
      other,
      "text",
      'list="candidates"',
    ) +
    '<datalist id="candidates">' +
    opt(
      [...state.watch.map((x) => [x, x]), ...Object.entries(macroNames)],
      "",
    ) +
    "</datalist></div>" +
    '<div class="full">' +
    field(
      "expr",
      "计算公式 · 支持四则运算、MA 均线与 ROC 收益率",
      p.expression || "A/MA(A,200)-1",
    ) +
    "</div>" +
    '<div class="row wrap full">' +
    [
      ["均线偏离", "A/MA(A,200)-1"],
      ["相对动量", "ROC(A,60)-ROC(B,60)"],
      ["实际利率", "B"],
      ["价格比值", "A/B"],
    ]
      .map(([n, v]) => btn(n, "formula", "soft mini", v))
      .join("") +
    "</div>" +
    select(
      "direction",
      "触发事件",
      [
        ["up", "上穿"],
        ["down", "下穿"],
      ],
      p.direction,
    ) +
    field(
      "threshold",
      "阈值 · 收益率用小数",
      p.threshold ?? 0,
      "number",
      'step="any" required',
    ) +
    field(
      "horizon",
      "持有交易日",
      p.horizon ?? 20,
      "number",
      'min="1" max="252" required',
    ) +
    '<div class="full row"><span class="fill label">价差与比值按共同交易日计算。宏观 B 采用推定可用日。</span><button class="primary">运行研究 ' +
    ico("arrow") +
    '</button></div></form><div id="output"></div></section>';
  $("factorForm").oninput = () => {
    $("output").innerHTML = "";
    fac = null;
    chatRender();
  };
  $("factorForm").onsubmit = (e) => {
    e.preventDefault();
    compute("factor", {
      symbol: $("a").value,
      other: $("b").value,
      expression: $("expr").value,
      direction: $("direction").value,
      threshold: $("threshold").value,
      horizon: $("horizon").value,
    });
  };
}
function factorView(v) {
  const p = v.params;
  $("output").innerHTML =
    metrics([
      ["最新因子值", fmt(v.line.at(-1)[1], 4)],
      ["已完成样本", v.sample],
      ["上涨次数", v.wins],
      ["平均毛收益", color(v.mean)],
    ]) +
    '<div class="row small wrap">' +
    dot(teal, esc(p.expression)) +
    dot(colors[0], "阈值 " + p.threshold) +
    '<div class="fill"></div>' +
    btn("保存研究", "saveFactor", "mini soft") +
    btn("导出", "exportFactor", "mini soft") +
    '</div><div id="series" class="inline-chart"></div>' +
    show(
      "数据截至 " +
        v.line.at(-1)[0] +
        "。在触发后下一交易日收盘进入，持有 " +
        p.horizon +
        " 个交易日。剔除持有期重叠的事件，未到期和未入场的样本不计入统计。未扣成本。" +
        v.notes.join(" "),
    ) +
    '<h3 class="gap">事件记录</h3>' +
    table(
      ["触发日", "入场日", "退出日", p.symbol + " 毛收益"],
      v.events
        .slice()
        .reverse()
        .map((x) => [
          x.signal,
          x.entry || "待入场",
          x.exit || "待到期",
          color(x.pct),
        ]),
    ) +
    (v.events.length ? "" : show("在当前阈值下没有触发记录"));
  const c = makeChart("series", 1),
    l = line(c, v.line, teal, 2);
  l.applyOptions({
    priceFormat: { type: "price", precision: 4, minMove: 0.0001 },
  });
  l.createPriceLine({
    price: p.threshold,
    color: colors[0],
    lineWidth: 1,
    lineStyle: 2,
  });
  LC.createSeriesMarkers(
    l,
    v.events.map((e) => ({
      time: e.signal,
      position: "aboveBar",
      shape: "circle",
      color: colors[0],
      size: 0.55,
    })),
  );
  c.timeScale().fitContent();
}
async function compute(method, p) {
  const out = $("output"),
    key = ++renderId;
  out.innerHTML = show("正在计算…");
  bt = null;
  fac = null;
  try {
    const v = await call(method, p);
    if (renderId !== key || !out.isConnected || !out.innerHTML) return;
    if (method === "backtest") {
      bt = v;
      backtestView(v);
    } else {
      fac = v;
      factorView(v);
    }
    chatRender();
    out.scrollIntoView({ block: "nearest" });
  } catch (e) {
    if (key === renderId) out.innerHTML = show(e.message, "warn");
  }
}
function portfolio() {
  $("main").innerHTML =
    title(
      "bag",
      "保存规则和当时的目标仓位。刷新行情后重新运行，比较最新目标和模拟持仓。",
    ) +
    '<div class="row wrap">' +
    btn("新建策略", "simulate", "primary") +
    btn("导出记录", "exportPlans") +
    "</div>" +
    (state.plans.length
      ? state.plans
          .map(
            (x, i) =>
              '<div class="panel"><h3>' +
              strategyName(x.params) +
              "</h3><small>加入于 " +
              x.added +
              " · " +
              x.currency +
              " · 初始模拟资金 " +
              fmt(x.params.capital) +
              "</small>" +
              '<div id="plan' +
              i +
              '"></div><div class="row wrap gap">' +
              btn("更新调仓预览", "preview", "soft", i) +
              btn("打开回测", "openPlan", "soft", i) +
              '<div class="fill"></div>' +
              btn("移除", "removePlan", "mini", i) +
              "</div></div>",
          )
          .join("")
      : show(
          "先运行一项回测，再点击「加入模拟组合」。模拟持仓和复盘记录保存在本机浏览器。",
          "panel muted",
        )) +
    '<h3 class="gap">已保存的事件研究</h3>' +
    (state.factors || [])
      .map((p, i) =>
        btn(
          esc(p.symbol + " · " + p.expression + " · " + p.other) + ico("arrow"),
          "openFactor",
          "link",
          i,
        ),
      )
      .join("") +
    "</section>";
  state.plans.forEach((x, i) => planTable(i));
}
function planTable(i) {
  const x = state.plans[i],
    last = x.preview,
    actual = x.records.at(-1);
  const done = actual?.signal === last.signal;
  $("plan" + i).innerHTML =
    '<div class="label gap">信号日 ' +
    last.signal +
    "　估值日 " +
    last.asof +
    "　上次记录 " +
    (actual?.saved || "尚未记录") +
    "</div>" +
    metrics([
      ["模拟总资产", fmt(last.nav)],
      ["现金", fmt(last.current.at(-1))],
      ["模拟收益", color((last.nav / x.params.capital - 1) * 100)],
      ["预计费用", done ? "—" : fmt(last.fees)],
    ]) +
    table(
      ["标的", "当前权重", "策略目标", "拟增减金额"],
      [...x.params.symbols, "现金"].map((s, j) => {
        const target =
          last.target[j] ?? 100 - last.target.reduce((a, b) => a + b, 0);
        return [
          s,
          fmt((last.current[j] / last.nav) * 100) + "%",
          fmt(target) + "%",
          done ? "—" : fmt(last.amounts[j] - last.current[j]),
        ];
      }),
    ) +
    '<div class="row gap wrap">' +
    (done
      ? '<span class="tag">本期已记录</span>'
      : btn("记录模拟调仓", "accept", "soft", i)) +
    "<small>按最近共同收盘估算，含单边成本。每个信号期记录一次。</small></div>" +
    last.notes.map((t) => show(t, "warn small")).join("") +
    (x.records.length
      ? '<details class="gap"><summary>调仓日志 · ' +
        x.records.length +
        "</summary>" +
        table(
          ["估值日", "信号日", "目标 %", "费用"],
          x.records
            .slice()
            .reverse()
            .map((r) => [
              r.asof,
              r.signal,
              r.target.map((v) => fmt(v)).join(" / "),
              fmt(r.fees),
            ]),
        ) +
        "</details>"
      : "");
}
function research() {
  const links = [
    [
      "宏观统计与多模型讨论",
      "历史分位、条件频率、OLS 情景、证据存档和报告导出",
      "research.html",
    ],
    [
      "估值分析",
      "从现价反推增长假设，对比不同情景下的估值",
      "desk.html#value",
    ],
    [
      "技术追踪",
      "跨资产观察、波浪结构、三点投影和收盘验证",
      "desk.html#tech",
    ],
    [
      "情景训练",
      "设置情景权重，观察组合表现并记录决策",
      "desk.html#train",
    ],
  ];
  $("main").innerHTML =
    title("book", "跨市场观察、经济指标与已保存的研究工具。") +
    links
      .map(
        ([name, desc, url]) =>
          '<a class="link" href="' +
          url +
          '" target="_blank">' +
          ico("chart") +
          '<div class="fill">' +
          name +
          "<small>" +
          desc +
          "</small></div>↗</a>",
      )
      .join("") +
    '<div class="row gap space"><strong>宏观指标</strong>' +
    btn("来源与日期", "allMacro", "soft mini") +
    "</div>" +
    table(
      ["FRED", "数值", "历史分位", "观测日", "研究"],
      macro.map((m) => [
        macroNames[m.id],
        macroVal(m),
        m.percentile == null ? "—" : fmt(m.percentile, 1) + "%",
        m.observation_date || "—",
        btn("作因子", "macro", "mini soft", m.id),
      ]),
    ) +
    '<div class="label gap">历史分位以 2003 年以来可用数据计算。CPI 数值显示同比，其分位基于指数水平。全部序列为现行修订版，按推定可用日筛选。</div></section>';
}

function chatRender() {
  const container = $("messages");
  const training = state.page === "train";
  const valuation = state.page === "value";
  const ideas =
    state.page === "tech"
      ? techIdeas()
      : valuation
        ? valuationIdeas()
        : training
          ? trainingIdeas()
          : [
              [
                "chart",
                "分析 " + state.s + " 的长期趋势",
                "结合均线、近一年回撤和区间收益分析 " +
                  state.s +
                  " 的长期趋势。",
              ],
              [
                "lab",
                "回测 60/40 股债组合",
                "回测 SPY 60% 和 TLT 40% 过去五年每季度恢复固定权重，单边成本 5bp，与买入持有比较回撤。",
              ],
              [
                "factor",
                "检验均线突破后的表现",
                "研究 " +
                  state.s +
                  " 上穿 200 日均线后，持有 20 个交易日的历史表现。",
              ],
            ];
  const intro =
    '<div class="welcome"><span class="spark">' +
    ico("spark") +
    (state.page === "tech"
      ? '</span><h2>技术研究助手</h2><p>指定标的、周期和工具。计算后可打开对应图表，记录确认与失效条件。</p><div class="gap">'
      : (valuation
          ? '</span><h2>估值研究助手</h2><p>用当前价格、盈利基数和你的情景核对假设，寻找能推翻判断的证据。</p><div class="gap">'
          : training
            ? '</span><h2>情景训练教练</h2><p>结合当前假设和已揭晓的行情，练习判断、仓位管理与交易复盘。</p><div class="gap">'
            : '</span><h2>从一个研究问题开始</h2><p>结合当前标的和历史数据，查询行情、检验因子，或用自然语言回测策略。</p><div class="gap">') +
        "") +
    ideas
      .map(([ic, n, v]) =>
        btn(
          ico(ic) + n + '<div class="fill"></div>' + ico("arrow"),
          "idea",
          "prompt",
          v,
        ),
      )
      .join("") +
    "</div></div>";
  const history = state.history
    .map((x, i) =>
      x.role === "user"
        ? '<div class="msg user">' + esc(x.text) + "</div>"
        : '<div class="row small teal">' +
          ico("spark") +
          esc(x.model || "GPT") +
          '</div><div class="msg">' +
          esc(x.text) +
          "</div>" +
          (x.result
            ? '<div class="chat-actions wrap">' +
              (x.result.params
                ? btn(
                    x.tool === "technical" ? "打开技术图 ↗" : "按参数重算 ↗",
                    "replay",
                    "soft mini",
                    i,
                  )
                : "") +
              btn("计算依据", "proof", "soft mini", i) +
              "</div>"
            : ""),
    )
    .join("");
  container.innerHTML =
    (history || intro) +
    (state.pending ? '<div class="note" id="phase">研究进行中…</div>' : "");
  $("send").disabled = !!state.pending;
  $("newChat").disabled = !!state.pending;
  $("archive").disabled = !!state.pending;
  $("context").innerHTML =
    '<span class="tag">' +
    esc(
      state.page === "tech"
        ? techState.symbol
        : training
          ? "模拟教学"
          : bt?.params.symbols.join(" / ") || fac?.params.symbol || state.s,
    ) +
    "</span>　<small>" +
    pages[state.page] +
    "</small>";
  container.scrollTop = container.scrollHeight;
}
async function poll() {
  const id = state.pending;
  if (!id) return;
  try {
    const job = await api("jobs/" + id);
    if (["queued", "running"].includes(job.status)) {
      if(job.tool==="technical"&&job.result?.params&&state.page==="tech"&&state.previewed!==id&&!$("modal").open&&!pickPoints){
        state.previewed=id;
        await navigate("tech",job.result.params);
      }
      $("phase").textContent = (job.phase || "正在排队") + "…";
      setTimeout(poll, 1300);
      return;
    }
    state.history.push({
      role: "assistant",
      model: state.pendingName,
      text: job.error || job.text,
      result: job.result,
      tool: job.tool,
    });
    delete state.pending;
    save();
    chatRender();
    if (job.persistence_warning) toast(job.persistence_warning);
    if (
      job.tool === "technical" &&
      job.result?.params &&
      state.previewed!==id &&
      state.page === "tech" &&
      !job.error &&
      !pickPoints &&
      !$("modal").open
    )
      await navigate("tech", job.result.params);
  } catch (e) {
    if(!$("phase"))return fail(e);
    $("phase").innerHTML =
      esc(e.message) +
      " " +
      btn("重新连接", "poll", "soft mini") +
      btn("停止跟踪", "detach", "soft mini");
  }
}
async function ask(e) {
  e.preventDefault();
  const question = $("ask").value.trim();
  if (!question || state.pending) return;
  const history = state.history
    .slice(-8)
    .map((x) => [x.text, x.result?.params]);
  const v = state.page === "lab" ? bt : state.page === "factor" ? fac : null;
  const context = v
    ? {
        params: v.params,
        notes: v.notes,
        strategy: v.strategy,
        benchmark: v.benchmark,
        sample: v.sample,
        mean: v.mean,
        start: v.start,
        end: v.end,
      }
    : state.page === "bag"
      ? state.plans.map((p) => ({
          params: p.params,
          preview: p.preview,
          record: p.records.at(-1),
        }))
      : {
          page: pages[state.page],
          interval: state.interval,
          compare: state.compare,
          range: state.range,
        };
  $("send").disabled = true;
  try {
    const a = await call("chat", {
      symbol: bt?.params.symbols[0] || fac?.params.symbol || state.s,
      question,
      history: JSON.stringify(history),
      training: state.page === "train",
      technical: state.page === "tech" ? techParams() : undefined,
      valuation: state.page === "value",
      context: JSON.stringify(
        state.page === "value"
          ? valuationContext()
          : state.page === "train"
            ? trainingContext()
            : context,
      ),
      agent_id: $("model").value,
    });
    state.history.push({ role: "user", text: question });
    state.pending = a.job_id;
    state.pendingName = $("model").selectedOptions[0].textContent;
    $("ask").value = "";
    save();
    chatRender();
    poll();
  } catch (e) {
    $("send").disabled = false;
    fail(e);
  }
}
function swapSession(index) {
  const next = index == null ? [] : state.sessions.splice(index, 1)[0];
  if (state.history.length) state.sessions.unshift(state.history);
  state.history = next;
  save();
  chatRender();
  $("modal").close();
}
async function navigate(name, p) {
  const ticket = ++renderId;
  const enteringTech = state.page !== "tech" && name === "tech";
  if (enteringTech) techList = [];
  if (name === "tech" && p) applyTechnical(p);
  document.body.classList.toggle("technical", name === "tech");
  document.querySelector(".watch-head strong").textContent =
    name === "tech" ? "大类资产" : "自选行情";
  document.querySelector(".watch-label span:last-child").textContent =
    name === "tech" ? "日涨跌" : "涨跌幅";
  $("add").onclick =
    name === "tech" ? () => technicalAction("manage").catch(fail) : search;
  state.page = name;
  save();
  bt = null;
  fac = null;
  chart?.remove();
  chart = null;
  $("source").textContent = "";
  document.querySelector(".shell").classList.remove("open");
  $("nav").innerHTML = Object.entries(pages)
    .map(([k, n]) => btn(ico(k) + n, "nav", k === name ? "active" : "", k))
    .join("");
  chatRender();
  syncWatch();
  $("main").scrollTop = 0;
  if (name === "chart") {
    $("main").innerHTML = show("载入 " + state.s + " 日线…", "page muted");
    try {
      const value = await call("market", { symbol: state.s });
      if (ticket !== renderId) return;
      current = value;
      await renderChart();
    } catch (e) {
      if (ticket === renderId)
        $("main").innerHTML =
          '<div class="page">' +
          show(e.message, "warn") +
          btn("返回自选", "search", "soft gap") +
          btn("关闭对比", "clearCompare", "soft gap") +
          "</div>";
    }
  } else if (name === "lab") lab(p);
  else if (name === "factor") factorForm(p);
  else if (name === "bag") portfolio();
  else if (name === "train") trainingPage();
  else if (name === "tech") await technicalPage(ticket);
  else if (name === "value") await valuationPage(ticket, p);
  else research();
}
function search() {
  modal(
    "查找或添加自选",
    '<form id="symbolForm" class="row"><input id="symbolInput" required maxlength="12" placeholder="VOO、MSFT、沪深 6 位代码"><button class="primary">添加并打开</button></form><div id="matches"></div>',
  );
  const matches = () => {
    $("matches").innerHTML = list
      .filter((x) =>
        (x.symbol + x.name)
          .toUpperCase()
          .includes($("symbolInput").value.toUpperCase()),
      )
      .map(
        (q) =>
          '<div class="row">' +
          btn(
            esc(q.symbol) + "　" + esc(q.name),
            "symbol",
            "link fill",
            q.symbol,
          ) +
          btn(ico("close"), "remove", "mini", q.symbol) +
          "</div>",
      )
      .join("");
  };
  matches();
  $("symbolInput").oninput = matches;
  $("symbolInput").focus();
  $("symbolForm").onsubmit = async (e) => {
    e.preventDefault();
    const add = e.target.querySelector("button");
    add.disabled = true;
    try {
      const [q] = await call("quotes", { symbols: [$("symbolInput").value] });
      if (q.warning) throw Error(q.warning);
      if (!state.watch.includes(q.symbol)) {
        if (state.watch.length >= 30)
          throw Error("自选已满 30 个，请先移除标的");
        list.unshift(q);
        state.watch.unshift(q.symbol);
      }
      await action("symbol", q.symbol);
    } catch (e) {
      fail(e);
    } finally {
      add.disabled = false;
    }
  };
}
function settings() {
  modal(
    "工作台设置",
    '<p class="label">默认调用本机已登录的 Codex，也可在研究台配置兼容模型。发送时会携带当前标的、当前研究摘要和最近对话，每轮调用模型一次或两次。模型只读，不能下单。</p>' +
      '<div class="gap"><a href="research.html" target="_blank">管理模型与多模型讨论 ↗</a></div>' +
      '<div class="sep label">自选、组合、笔记与聊天记录保存在本浏览器。行情缓存和 GPT 任务记录保存在本机研究服务。导出文件含研究记录，请自行保管。</div><div class="row gap">' +
      btn("导出工作台 JSON", "backup") +
      btn("自选管理", "search") +
      "</div>" +
      '<div class="sep small"><a href="https://www.tradingview.com/" target="_blank">TradingView Lightweight Charts™ · © 2025 TradingView, Inc.</a></div>',
  );
}
async function action(k, v) {
  if (k.startsWith("ta-")) return technicalAction(k.slice(3), v);
  if (k.startsWith("val-")) return valuationAction(k.slice(4), v);
  if (k.startsWith("train-")) return trainingAction(k.slice(6), v);
  switch (k) {
    case "close":
      $("modal").close();
      return;
    case "search":
      return search();
    case "nav":
      return navigate(v);
    case "symbol":
      state.s = v;
      state.compare = "";
      $("modal").close();
      return navigate(state.page === "value" ? "value" : "chart");
    case "remove":
      if (state.watch.length < 2) throw Error("至少保留一个标的");
      state.watch = state.watch.filter((s) => s !== v);
      list = list.filter((q) => q.symbol !== v);
      if (state.s === v) state.s = state.watch[0];
      if (state.compare === v) state.compare = "";
      $("modal").close();
      return navigate(state.page);
    case "ma":
      modal(
        "均线指标",
        '<p class="label">按所选日、周或月 K 线计算，最多显示三条。</p><div class="gap row wrap">' +
          [5, 10, 20, 50, 60, 120, 200, 250]
            .map((n) =>
              btn(
                "MA " + n,
                "toggleMa",
                "chip soft " + (state.mas.includes(n) ? "active" : ""),
                n,
              ),
            )
            .join("") +
          "</div>",
      );
      return;
    case "toggleMa":
      if (!state.mas.includes(+v) && state.mas.length === 3)
        throw Error("请先关闭一条均线");
      state.mas = state.mas.includes(+v)
        ? state.mas.filter((n) => n !== +v)
        : [...state.mas, +v].sort((a, b) => a - b);
      action("ma");
      return navigate("chart");
    case "compare":
      if (state.compare) return action("clearCompare");
      modal(
        "对比走势",
        '<p class="label">选取同币种自选，以共同起点 100 比较累计表现。</p>' +
          list
            .filter(
              (x) => x.currency === current.currency && x.symbol !== state.s,
            )
            .map((x) =>
              btn(esc(x.symbol + " · " + x.name), "overlay", "link", x.symbol),
            )
            .join("") +
          btn("管理自选", "search", "soft gap"),
      );
      return;
    case "overlay":
      state.compare = v;
      $("modal").close();
      return navigate("chart");
    case "clearCompare":
      state.compare = "";
      return navigate("chart");
    case "range":
    case "interval":
    case "style":
      state[k] = v;
      return navigate("chart");
    case "reset":
      return resetRange?.();
    case "expand":
      if (document.fullscreenElement) await document.exitFullscreen();
      else await $("main").requestFullscreen();
      return;
    case "tab":
      state.tab = v;
      save();
      document
        .querySelectorAll(".tab")
        .forEach((x) => x.classList.toggle("active", x.dataset.v === v));
      return renderLower();
    case "note":
      if (!$("note").value.trim()) throw Error("请输入研究笔记");
      state.notes.unshift({
        s: state.s,
        date: dateNow(),
        price: current.bars.at(-1)[6],
        body: $("note").value,
      });
      save();
      return renderLower();
    case "events":
      return navigate("factor");
    case "simulate":
      return navigate("lab");
    case "allMacro":
      return macroDetails();
    case "macro":
      return navigate("factor", {
        other: v,
        expression: "B",
        threshold: macro.find((x) => x.id === v)?.value ?? 0,
      });
    case "formula":
      $("expr").value = v;
      if (v === "B") {
        $("b").value = "DFII10";
        $("threshold").value = 2;
      } else {
        $("b").value = $("a").value === "SPY" ? "QQQ" : "SPY";
        $("threshold").value = v === "A/B" ? 1 : 0;
      }
      $("factorForm").oninput();
      return;
    case "exportTest":
      return download("backtest-" + bt.end, bt);
    case "exportFactor":
      return download("factor-" + dateNow(), fac);
    case "saveFactor":
      (state.factors ??= []).unshift(fac.params);
      save();
      return toast("已存入模拟组合页的事件研究");
    case "openFactor":
      await navigate("factor", state.factors[v]);
      return compute("factor", state.factors[v]);
    case "track": {
      const { params, currency } = bt;
      const preview = await call("paper", { params });
      state.plans.unshift({
        params,
        added: dateNow(),
        currency,
        preview,
        records: [],
      });
      return navigate("bag");
    }
    case "openPlan":
      await navigate("lab", state.plans[v].params);
      return compute("backtest", state.plans[v].params);
    case "preview": {
      const x = state.plans[v],
        q = await call("quotes", { symbols: x.params.symbols, refresh: true });
      if (q.some((r) => r.warning))
        throw Error(q.find((r) => r.warning).warning);
      x.preview = await call("paper", {
        params: x.params,
        last: x.records.at(-1),
      });
      save();
      if (state.page === "bag") portfolio();
      return toast("已重算至 " + x.preview.asof);
    }
    case "accept": {
      const x = state.plans[v];
      if (x.preview.signal === x.records.at(-1)?.signal)
        throw Error("此期已记录");
      if (!x.preview.aligned) throw Error("组合行情日期尚未对齐，请先更新报价");
      const record = { ...x.preview, saved: dateNow() };
      const next = await call("paper", { params: x.params, last: record });
      if (
        !next.aligned ||
        next.asof !== record.asof ||
        next.signal !== record.signal ||
        next.target.some((t, j) => t !== record.target[j])
      )
        throw Error("行情已变动，请更新预览");
      if (x.records.at(-1)?.signal !== record.signal) x.records.push(record);
      x.preview = next;
      save();
      if (state.page === "bag") portfolio();
      return;
    }
    case "removePlan":
      if (confirm("移除此模拟组合及其调仓日志？")) {
        state.plans.splice(+v, 1);
        save();
        portfolio();
      }
      return;
    case "exportPlans":
      return download("portfolio-" + dateNow(), state.plans);
    case "backup":
      return download("quantdesk-" + dateNow(), state);
    case "idea":
      $("ask").value = v;
      $("ask").focus();
      return;
    case "poll":
      return poll();
    case "detach":
      delete state.pending;
      save();
      return chatRender();
    case "restore":
      return swapSession(+v);
    case "proof": {
      const x = state.history[v];
      modal(
        "本轮计算依据",
        '<pre class="msg">' + esc(JSON.stringify(x.result, null, 2)) + "</pre>",
      );
      return;
    }
    case "replay": {
      const x = state.history[v];
      if (matchMedia("(max-width:1100px)").matches)
        document.querySelector(".shell").classList.add("wide");
      if (x.tool === "technical") return navigate("tech", x.result.params);
      await navigate(x.tool === "backtest" ? "lab" : "factor", x.result.params);
      return compute(x.tool, x.result.params);
    }
  }
}
async function boot() {
  const shell = document.querySelector(".shell");
  $("home").insertAdjacentHTML(
    "beforebegin",
    '<button id="mobileWatch" title="自选行情">' + ico("list") + "</button>",
  );
  $("mobileWatch").onclick = () => shell.classList.toggle("open");
  $("main").addEventListener("click", () => shell.classList.remove("open"));
  shell.classList.toggle("wide", matchMedia("(max-width:1100px)").matches);
  matchMedia("(max-width:1100px)").onchange = (e) =>
    shell.classList.toggle("wide", e.matches);
  for (const id of ["settings", "assistantToggle", "refresh", "mobileWatch"])
    $(id).setAttribute("aria-label", $(id).title);
  for (const [id, ic, name] of [
    ["refresh", "refresh", "更新数据"],
    ["assistantToggle", "spark", "GPT 助手"],
    ["settings", "settings"],
    ["allMacro", "expand"],
    ["archive", "clock"],
    ["newChat", "plus"],
    ["send", "up"],
  ])
    $(id).innerHTML = ico(ic) + (name ? "<span>" + name + "</span>" : "");
  document.querySelector("[data-icon]").innerHTML = ico("spark");
  $("home").onclick = () => navigate("chart");
  $("assistantToggle").onclick = () => {
    shell.classList.toggle("wide");
    shell.classList.remove("open");
  };
  $("add").onclick = search;
  $("settings").onclick = settings;
  $("allMacro").onclick = macroDetails;
  $("refresh").onclick = () =>
    (state.page === "tech" ? techRefresh() : refreshAll()).catch((e) => {
      $("status").textContent = "更新失败";
      fail(e);
    });
  $("composer").onsubmit = ask;
  $("ask").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("composer").requestSubmit();
    }
  };
  $("newChat").onclick = () => swapSession();
  $("archive").onclick = () =>
    modal(
      "历史会话",
      state.sessions
        .map((s, i) => btn(esc(s[0].text.slice(0, 70)), "restore", "link", i))
        .join("") || show("新建会话后，可在这里找回之前的对话。"),
    );
  $("model").onchange = () => {
    state.model = $("model").value;
    save();
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (b) action(b.dataset.act, b.dataset.v).catch(fail);
  });
  const [info, models] = await Promise.all([api("desk"), api("agents")]);
  state.watch ??= info.symbols;
  modelList = models.agents;
  $("model").innerHTML = opt(
    modelList.map((a) => [a.id, a.name + (a.available ? "" : " · 未就绪")]),
    state.model,
  );
  $("status").textContent = "本机已连接 · 收盘数据";
  if (state.pending) poll();
  updateMacro().catch((e) => {
    $("macro").textContent = e.message;
  });
  const load = call("quotes", { symbols: state.watch }).then((q) => {
    list = q;
    syncWatch();
    if (q.some((x) => x.warning))
      $("status").textContent = "部分行情未获取 · 点击更新数据";
  });
  const pageHash = () =>
    ["#value", "#train", "#tech"].includes(location.hash)
      ? location.hash.slice(1)
      : null;
  const requested = pageHash() || state.page;
  if (pageHash())
    history.replaceState(null, "", location.pathname + location.search);
  window.addEventListener("hashchange", () => {
    const destination = pageHash();
    if (destination) {
      history.replaceState(null, "", location.pathname + location.search);
      navigate(destination);
    }
  });
  await Promise.all([load, navigate(requested)]);
}
boot().catch((e) => {
  $("status").textContent = "载入失败";
  fail(e);
});
