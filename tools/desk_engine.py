"""Daily market data, close-to-close simulations and event studies for the local desk."""
from __future__ import annotations

import ast
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import json
import math
from pathlib import Path
import re
import statistics
from urllib.parse import quote as urlquote
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from zoneinfo import ZoneInfo

import research_engine as macro

STORE = Path(__file__).resolve().parents[1] / "data" / "research-private" / "desk"
DEFAULT = ["SPY", "QQQ", "IWM", "TLT", "GLD", "NVDA", "AAPL", "510300.SS"]
NAMES = {"SPY": "标普 500 ETF", "QQQ": "纳斯达克 100", "IWM": "罗素 2000", "TLT": "美国长期国债",
         "GLD": "黄金 ETF", "NVDA": "英伟达", "AAPL": "苹果", "510300.SS": "沪深 300 ETF",
         "VOO": "标普 500 ETF", "VTI": "全美股票 ETF", "MSFT": "微软", "TSLA": "特斯拉"}


INDEXES = {"^GSPC": "标普 500 指数", "^NDX": "纳斯达克 100 指数", "^IXIC": "纳斯达克综合指数",
           "^DJI": "道琼斯工业指数", "^RUT": "罗素 2000 指数", "000300.SS": "沪深 300 指数",
           "000001.SS": "上证综合指数", "399006.SZ": "创业板指"}
NAMES.update(INDEXES)


def ticker(value):
    s = str(value or "").upper().strip()
    if s in INDEXES:
        return s
    if re.fullmatch(r"\d{6}", s):
        s += ".SS" if s[0] in "569" else ".SZ"
    if not re.fullmatch(r"[A-Z]{1,7}(?:-[A-Z])?|\d{6}\.(?:SS|SZ)", s) or s in {"PRN", "CON", "AUX", "NUL"}:
        raise ValueError("请填写美股或 ETF 代码，沪深标的用 6 位代码或 .SS / .SZ 后缀")
    return s


def read_file(path):
    return json.loads(path.read_text(encoding="utf-8"))


def download(s):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urlquote(s)}?interval=1d&range=10y"
    try:
        try:
            response = urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=12)
        except HTTPError:
            raise
        except OSError:
            url = url.replace("query1.", "query2.")
            response = urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=12)
        with response as res:
            q = json.load(res)["chart"]["result"][0]
        meta = q["meta"]
        china = "." in s
        if meta["symbol"].upper() != s or meta["currency"] != ("CNY" if china else "USD"):
            raise ValueError("返回的证券代码或计价币种不匹配")
        tz = ZoneInfo("Asia/Shanghai" if china else "America/New_York")
        now = datetime.now(tz)
        latest = now.date() - timedelta(days=int(now.hour < (16 if china else 17)))
        quote = q["indicators"]["quote"][0]
        adj = q["indicators"]["adjclose"][0]["adjclose"]
        bars = {}
        for i, stamp in enumerate(q["timestamp"]):
            day = datetime.fromtimestamp(stamp, tz).date()
            if day > latest:
                continue
            o, h, low, close, volume = [quote[k][i] for k in ("open", "high", "low", "close", "volume")]
            if not all(x and x > 0 and math.isfinite(x) for x in (o, h, low, close, adj[i])):
                continue
            ratio = adj[i] / close
            bars[day.isoformat()] = [round(x * ratio, 7) for x in (o, h, low, close)] + [volume, round(close, 6)]
        if len(bars) < 2:
            raise ValueError("可用日线不足两条")
    except (OSError, TypeError, KeyError, IndexError, json.JSONDecodeError) as exc:
        raise ValueError(f"{s} 日线获取失败，请检查代码或行情源 ({type(exc).__name__})") from exc
    return dict(symbol=s, name=NAMES.get(s) or meta.get("shortName") or s, currency=meta["currency"],
                fetched=datetime.now(timezone.utc).isoformat(), url=url,
                bars=[[d, *bars[d]] for d in sorted(bars)])


def market(symbol, refresh=False):
    s = ticker(symbol)
    path = STORE / ("price-" + s + ".json")
    old = read_file(path) if path.exists() else None
    if old and not refresh:
        return old
    try:
        item = download(s)
        if old and item["bars"][-1][0] < old["bars"][-1][0]:
            raise ValueError(f"{s} 返回的最新日期回退")
        if old and len(item["bars"]) < len(old["bars"])*.9:
            raise ValueError(f"{s} 返回的历史行情长度异常缩短")
    except ValueError as exc:
        if not old:
            raise
        return {**old, "warning": str(exc) + "，使用旧缓存"}
    macro._atomic_write(path, json.dumps(item, ensure_ascii=False, allow_nan=False))
    return item


def quotes(symbols, refresh=False):
    if not isinstance(symbols, list) or not 1 <= len(symbols) <= 40:
        raise ValueError("自选列表应包含 1 至 40 个代码")

    def quote(s):
        try:
            item = market(s, refresh)
        except ValueError as exc:
            return {"symbol": s, "warning": str(exc)}
        bars = item["bars"]
        return {**{k: v for k, v in item.items() if k != "bars"}, "date": bars[-1][0],
                "price": bars[-1][6], "pct": (bars[-1][4] / bars[-2][4] - 1) * 100,
                "line": [b[4] for b in bars[-40:]]}
    with ThreadPoolExecutor(5) as pool:
        return list(pool.map(quote, dict.fromkeys(ticker(s) for s in symbols)))


def number(value, lo, hi, label, integer=False):
    n = macro._number(value, label)
    if not lo <= n <= hi or (integer and not n.is_integer()):
        raise ValueError(f"{label}须在 {lo} 至 {hi} 之间" + ("，取整数" if integer else ""))
    return int(n) if integer else n


def stats(days, values):
    peak, worst = values[0], 0
    for v in values:
        peak = max(peak, v)
        worst = min(worst, v / peak - 1)
    years = (date.fromisoformat(days[-1]) - date.fromisoformat(days[0])).days / 365.25
    gain = values[-1] / values[0]
    return dict(total=(gain - 1) * 100, annual=(gain ** (1 / years) - 1) * 100,
                drawdown=worst * 100, end_value=values[-1])


def after_fees(nav, current, targets, cost):
    """Apply both buys and sells against post-fee NAV, without borrowing cash."""
    net = nav
    for _ in range(12):
        net = nav - cost * sum(abs(t * net - a) for t, a in zip(targets, current))
    return net


def simulate(params, feed=market):
    codes = params.get("symbols", ["SPY"])
    if not isinstance(codes, list) or not 1 <= len(codes) <= 12:
        raise ValueError("组合需要 1 至 12 个标的")
    codes = [ticker(c) for c in codes]
    if len(set(codes)) != len(codes):
        raise ValueError("组合代码重复")
    if len({"." in c for c in codes}) > 1:
        raise ValueError("请将美元和人民币标的分别回测")
    weights = params.get("weights")
    if weights is None:
        weights = [100 / len(codes)] * len(codes)
    if not isinstance(weights, list) or len(weights) != len(codes):
        raise ValueError("权重须与标的一一对应")
    weights = [number(w, 0, 100, "权重") for w in weights]
    if not 0 < sum(weights) <= 100.000001:
        raise ValueError("权重总和须大于 0 且不超过 100%")
    if sum(weights) > 100:
        weights = [w * 100 / sum(weights) for w in weights]
    rule = params.get("rule", "ma")
    freq = params.get("frequency", "month")
    if rule not in ("ma", "momentum", "fixed") or freq not in ("month", "quarter"):
        raise ValueError("支持均线、动量和固定权重的月度或季度调仓")
    period = number(params.get("period", 200), 2, 504, "回看交易日", True)
    cost = number(params.get("cost", 5), 0, 500, "单边成本 bp") / 10000
    capital = number(params.get("capital", 100000), 1, 1e12, "初始资金")
    years = number(params.get("years", 5), 1, 10, "回测年数", True)
    snapshots = [feed(s) for s in codes]
    prices = [{b[0]: b[4] for b in item["bars"]} for item in snapshots]
    days = sorted(set.intersection(*(set(p) for p in prices)))
    warmup = {"fixed": 0, "ma": period - 1, "momentum": period}[rule]
    if len(days) < warmup + 22:
        raise ValueError("共同有效交易日不足，请缩短回看周期或更换标的")
    first = (date.fromisoformat(days[-1]) - timedelta(days=round(365.25 * years))).isoformat()
    start = next(i for i in range(warmup, len(days)) if days[i] >= first)
    notes = [f"{s['symbol']} 最新为 {s['bars'][-1][0]}，组合取共同日期" for s in snapshots
             if s["bars"][-1][0] != days[-1]]
    if (date.fromisoformat(days[start]) - date.fromisoformat(first)).days > 7:
        notes.append("经历史覆盖和预热期限制，实际窗口短于所选年数")
    series = [[p[d] for d in days] for p in prices]
    cash, units, fees = capital, [0.] * len(codes), 0.
    history, trades, decisions = [], [], []
    # Benchmark holds the initial weights, including residual cash, from the initial close.
    for i in range(start, len(days)):
        d = days[i]
        px = [p[i] for p in series]
        nav = cash + sum(u * x for u, x in zip(units, px))
        if i > start:
            prev = days[i - 1]
            if prev[:7] != d[:7] and (freq == "month" or int(prev[5:7]) % 3 == 0):
                targets = []
                for w, p in zip(weights, series):
                    hold = (rule == "fixed" or (rule == "ma" and p[i-1] > statistics.mean(p[i-period:i]))
                            or (rule == "momentum" and p[i-1] > p[i-1-period]))
                    targets.append(w / 100 if hold else 0)
                current = [u * x for u, x in zip(units, px)]
                net = after_fees(nav, current, targets, cost)
                fees += nav - net
                for s, t, a in zip(codes, targets, current):
                    delta = t * net - a
                    if abs(delta) > 1e-7:
                        trades.append(dict(symbol=s, signal=prev, date=d, value=delta, fee=abs(delta)*cost))
                nav = net
                units = [t * net / x for t, x in zip(targets, px)]
                cash = net * (1 - sum(targets))
                decisions.append(dict(signal=prev, date=d, target=[100*t for t in targets]))
        base = capital * (1 + sum(w/100 * (p[i]/p[start]-1) for w, p in zip(weights, series)))
        history.append([d, nav, base])
    if not decisions:
        raise ValueError("共同区间没有完整调仓节点")
    spec = dict(symbols=codes, weights=weights, frequency=freq, rule=rule, period=period, cost=cost*10000,
                capital=capital, years=years)
    return dict(params=spec, start=days[start], end=days[-1], n=len(history), currency=snapshots[0]["currency"],
                strategy=stats(days[start:], [r[1] for r in history]),
                benchmark=stats(days[start:], [r[2] for r in history]), fees=fees, count=len(trades),
                decisions=decisions, trades=trades, history=history, notes=notes,
                sources=[dict(symbol=x["symbol"], url=x["url"], fetched=x["fetched"]) for x in snapshots])


def paper(params, last=None, feed=market):
    """Mark recorded allocations to the latest shared close. Adjustments use one data vintage."""
    snapshots = {ticker(s):feed(s) for s in params["symbols"]}
    test = simulate(params, snapshots.get)
    p = test["params"]
    decision = test["decisions"][-1]
    day = test["end"]
    weights = [v/100 for v in decision["target"]]
    if last:
        amounts = last["amounts"]
        if len(amounts) != len(weights)+1 or last["asof"] > day:
            raise ValueError("记录与当前组合或行情日期不符")
        current = []
        for s, amount in zip(p["symbols"], amounts):
            prices = {r[0]:r[4] for r in snapshots[s]["bars"]}
            if last["asof"] not in prices:
                raise ValueError(f"{s} 缺少上次记录日行情，无法计算权重漂移")
            current.append(number(amount,0,1e18,"持仓金额") * prices[day] / prices[last["asof"]])
        cash = number(amounts[-1],0,1e18,"现金")
    else:
        current, cash = [0.] * len(weights), p["capital"]
    nav = sum(current) + cash
    if nav <= 0:
        raise ValueError("组合净值须为正")
    net = after_fees(nav, current, weights, p["cost"]/10000)
    amounts = [w * net for w in weights] + [max(0, 1-sum(weights))*net]
    return dict(**decision, asof=day, current=current+[cash], amounts=amounts,
                aligned=all(q["bars"][-1][0]==day for q in snapshots.values()),
                nav=nav, fees=nav-net, notes=test["notes"], sources=test["sources"])


def factor(params):
    """A and B use price or release-aligned macro data. Only evaluate a small arithmetic grammar."""
    a = market(params.get("symbol", "SPY"))
    dates = [row[0] for row in a["bars"]]
    av = [row[4] for row in a["bars"]]
    other = str(params.get("other", "QQQ")).upper()
    warnings = []
    if not re.search(r"\bB\b", str(params.get("expression","")).upper()):
        bv, source = [], None
    elif other in {x["id"] for x in macro.catalog()}:
        ind = next(x for x in macro.catalog() if x["id"] == other)
        raw = macro._load_series(other)
        rows, warnings = macro._clean(other, raw, date.fromisoformat(dates[0]) - timedelta(days=180), macro._today())
        cap = 100 if ind["frequency"] == "monthly" else 14
        bv, j = [], 0
        for d in dates:
            while j < len(rows) and rows[j]["available_date"] <= d:
                j += 1
            valid = j and (date.fromisoformat(d)-date.fromisoformat(rows[j-1]["available_date"])).days <= cap
            bv.append(rows[j-1]["value"] if valid else None)
        warnings.append("宏观序列采用推定可用日和当前修订值，图形只用于历史研究")
        source = ind["source_url"]
    else:
        b = market(other)
        if b["currency"] != a["currency"]:
            raise ValueError("价格比对须使用同币种证券")
        lookup = {r[0]: r[4] for r in b["bars"]}
        bv = [lookup.get(d) for d in dates]
        source = b["url"]
    expr = str(params.get("expression", "A/MA(A,200)-1")).strip().upper()
    msg = "公式支持 A、B、数字、括号、+ - * / 和 MA(A,20)、ROC(B,60)"
    if not 0 < len(expr) <= 100:
        raise ValueError(msg)
    try:
        root = ast.parse(expr, mode="eval")
    except SyntaxError:
        raise ValueError(msg) from None

    def calc(node):
        if isinstance(node, ast.Name) and node.id in ("A", "B"):
            return av if node.id == "A" else bv
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return [number(node.value, -1e9, 1e9, "常数")] * len(dates)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return [None if v is None else -v for v in calc(node.operand)]
        if isinstance(node, ast.BinOp):
            ops = {ast.Add: lambda x,y:x+y, ast.Sub: lambda x,y:x-y, ast.Mult: lambda x,y:x*y,
                   ast.Div: lambda x,y:x/y if y else None}
            op = ops.get(type(node.op))
            if op:
                return [op(x,y) if x is not None and y is not None else None
                        for x,y in zip(calc(node.left), calc(node.right))]
        if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("MA","ROC")
                and len(node.args)==2 and not node.keywords and isinstance(node.args[0], ast.Name)
                and isinstance(node.args[1], ast.Constant)):
            v = calc(node.args[0])
            n = number(node.args[1].value, 1, 504, "回看交易日", True)
            if node.func.id == "ROC":
                return [None]*min(n,len(v)) + [v[i]/v[i-n]-1 if v[i-n] and v[i] is not None else None
                                               for i in range(n,len(v))]
            result, total, missing = [], 0, 0
            for i,x in enumerate(v):
                total += x or 0
                missing += x is None
                if i >= n:
                    total -= v[i-n] or 0
                    missing -= v[i-n] is None
                result.append(total/n if i+1>=n and not missing else None)
            return result
        raise ValueError(msg)
    values = calc(root.body)
    threshold = number(params.get("threshold",0), -1e10, 1e10, "阈值")
    horizon = number(params.get("horizon",20), 1, 252, "持有日数", True)
    direction = params.get("direction","up")
    if direction not in ("up","down"):
        raise ValueError("请选择上穿或下穿")
    line, events, end = [], [], -1
    for i,v in enumerate(values):
        if v is None:
            continue
        if not math.isfinite(v):
            raise ValueError("公式结果超过数值范围")
        line.append([dates[i], v])
        if not i or values[i-1] is None:
            continue
        cross = values[i-1] <= threshold < v if direction=="up" else values[i-1] >= threshold > v
        if cross and i+1 > end:
            end = i+1+horizon
            events.append(dict(signal=dates[i], entry=dates[i+1] if i+1<len(dates) else None,
                               exit=dates[end] if end<len(dates) else None,
                               pct=(av[end]/av[i+1]-1)*100 if end<len(dates) else None))
    if not line:
        raise ValueError("没有可对齐的有效因子值，请检查分母与数据覆盖")
    returns = [e["pct"] for e in events if e["pct"] is not None]
    return dict(line=line, events=events, sample=len(returns), wins=sum(v>0 for v in returns),
                mean=statistics.mean(returns) if returns else None, notes=warnings, sources=[a["url"]]+([source] if source else []),
                params=dict(symbol=a["symbol"], other=other, expression=expr, threshold=threshold,
                            horizon=horizon,direction=direction))


def overview(refresh=False):
    evidence = macro.build_evidence(dict(series_ids=[x["id"] for x in macro.catalog()],refresh=refresh))
    return [{k:v for k,v in ind.items() if k != "history"} for ind in evidence["indicators"]]
