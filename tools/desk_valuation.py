"""Point-in-time price and valuation inputs. The engine never supplies a synthetic EPS."""
from datetime import date, datetime, timezone
import html
import json
import re

import requests
import desk_engine as desk

PROXIES = {"^GSPC":"SPY", "^NDX":"QQQ", "^DJI":"DIA", "^RUT":"IWM"}
FUNDS = set("SPY QQQ IWM VTI VOO DIA QQQM VUG SCHD IVV VT VEA VWO RSP XLK XLF XLE SOXX SMH ARKK VGT VYM SPYG AVUV".split())
OTHER = set("TLT GLD IAU SLV BND AGG SHY SGOV BIL IEF TIP SHV IBIT HYG LQD USO TQQQ SQQQ UPRO SPXU".split())
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()


def parse_summary(body, symbol, is_fund):
    plain = re.sub(r"<(script|style)\b.*?</\1>", " ", body, flags=re.S|re.I)
    text = " ".join(html.unescape(re.sub(r"<[^>]*>", " ", plain)).split())
    china = "." in symbol
    prefix = "SHA" if symbol.endswith(".SS") else "SHE"
    pattern = (prefix+":"+symbol[:6]+r"\).*?Currency is CNY" if china
               else r":\s*"+re.escape(symbol)+r"\s*·[^·]{0,80}· USD")
    if not re.search(pattern, text):
        raise ValueError("基本面页面代码或币种不匹配")
    quote = re.search(r"Compare ([\d,.]+) [^<>]{0,65}?"+("" if china else "At close: ")+
                      r"([A-Z][a-z]{2}) (\d{1,2}), (\d{4})", text)
    if not quote or quote[2] not in MONTHS:
        raise ValueError("未获取带日期的收盘记录")
    day = date(int(quote[4]), MONTHS.index(quote[2])+1, int(quote[3])).isoformat()
    close = float(quote[1].replace(",",""))
    panel = text[quote.end():].split(" About ")[0][:1700]
    def value(label):
        m = re.search(r"\b"+label+r" (-?[\d,]+(?:\.\d+)?)\b",panel)
        return float(m[1].replace(",","")) if m else None
    def amount(label):
        m = re.search(label+r" (-?[\d,.]+)([KMBT])\b",panel)
        if m:
            return float(m[1].replace(",",""))*1000**("KMBT".index(m[2])+1)
    revenue, income = amount(r"Revenue \(ttm\)"), amount("Net Income")
    growth = re.search(r"Revenue \(ttm\) [\d,.]+[KMBT] ([+-]?[\d.]+)%",panel)
    return dict(asof=day, close=close, previous=value("Previous Close"), pe=value("PE Ratio"), forward=value("Forward PE"),
                margin=100*income/revenue if revenue and income is not None else None,
                revenue_growth=float(growth[1]) if growth else None,
                eps=None if is_fund else value("EPS"), payout=value("Payout Ratio") if is_fund else None)


def lookup(symbol, fund, day, refresh):
    key = "etf" if fund else "stocks"
    path = desk.STORE / f"valuation-{key}-{symbol}.json"
    cached = desk.read_file(path) if path.is_file() else None
    if cached and "margin" in cached and cached["asof"] == day and not refresh:
        return cached
    url = f"https://stockanalysis.com/{key}/{symbol.lower()}/"
    if "." in symbol:
        exchange = "sha" if symbol.endswith(".SS") else "she"
        url = f"https://stockanalysis.com/quote/{exchange}/{symbol[:6]}/"
    try:
        res = requests.get(url,timeout=12,headers={"User-Agent":"QuantDesk Personal Financial Research/1.0"})
        res.raise_for_status()
        record = parse_summary(res.content.decode(),symbol,fund)
        record.update(url=url,symbol=symbol,fetched=datetime.now(timezone.utc).isoformat())
        if cached and record["asof"] < cached["asof"]:
            raise ValueError("基本面日期回退")
    except (requests.RequestException,ValueError) as exc:
        message = str(exc) if isinstance(exc,ValueError) else type(exc).__name__
        if cached:
            return {**cached,"warning":"基本面刷新失败，仍用缓存 · "+message}
        raise ValueError("基本面未取得 · "+message) from exc
    desk.macro._atomic_write(path,json.dumps(record,allow_nan=False))
    return record


def inputs(data):
    s=desk.ticker(data.get("symbol"))
    refresh=data.get("refresh") is True
    warnings=[]
    result=dict(symbol=s, name=desk.NAMES.get(s,s),currency="CNY" if "." in s else "USD",
                price=None, date=None, eps=None, warnings=warnings, kind="manual")
    try:
        m=desk.market(s,refresh)
        result.update(price=m["bars"][-1][6],date=m["bars"][-1][0],name=m["name"],
                      market_url=m["url"],fetched=m["fetched"])
        if m.get("warning"):
            warnings.append(m["warning"])
    except ValueError as exc:
        warnings.append(str(exc))
    if s in OTHER:
        result["kind"]="unsupported"
        warnings.append("此标的不适用普通股票盈利倍数法。请切换到情景训练。")
        return result
    if (s in desk.INDEXES and s not in PROXIES) or ("." in s and s.startswith(("5","1"))):
        warnings.append("未接入该市场的同日盈利数据，请手动核实每股收益或市盈率。")
        return result
    underlying=PROXIES.get(s,s)
    fund=underlying in FUNDS or data.get("fund") is True
    try:
        info=lookup(underlying,fund,result["date"],refresh)
    except ValueError as exc:
        warnings.append(str(exc))
        return result
    result["financial"]=info
    if "warning" in info:
        warnings.append(info["warning"])
    if "." in s and result["date"] and result["date"] < info["asof"] and info.get("previous") and abs(info["previous"]-result["price"])<.005 and (date.fromisoformat(info["asof"])-date.fromisoformat(result["date"])).days<=5:
        warnings.append("财务快照晚于行情收盘日，前收盘价一致。仅显示最新盈利供手动核对，未用于自动反推。")
        return result
    if not result["price"] or info["asof"]!=result["date"]:
        warnings.append("行情和基本面日期未对齐，已停用自动盈利输入。")
        return result
    if underlying==s and abs(info["close"]-result["price"])>max(.011,.001*result["price"]):
        warnings.append("两处收盘价差异超过容差，请先核对拆股与收盘口径。")
        return result
    if fund:
        if info["pe"] and info["pe"]>0:
            result.update(kind="proxy" if s!=underlying else "fund",eps=result["price"]/info["pe"])
            warnings.append(f"使用 {underlying} 组合市盈率折算等效盈利，受成分权重和亏损股处理影响。")
        else:
            warnings.append("未取得正的组合市盈率。")
    elif info["eps"] and info["eps"]>0:
        result.update(kind="company",eps=info["eps"])
    else:
        warnings.append("每股收益缺失或非正，无法自动用市盈率反推。")
    return result
