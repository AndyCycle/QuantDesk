"""Source-backed economic evidence, independent of the dashboard demo data.

Only the Python standard library is required. Dates are ISO dates. Probabilities
describe historical non-overlapping future windows, not out-of-sample forecasts.
FRED graph CSV contains latest revisions; availability lags are conservative
assumptions, not reconstructed ALFRED vintages.
"""
from __future__ import annotations

import bisect
import concurrent.futures
import csv
import io
import json
import math
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile
from datetime import date, datetime, timedelta, timezone
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE_DIR = ROOT / "data" / "research-cache"
CACHE_TTL_SECONDS = 6 * 3600
DEFAULT_IDS = ["T5YIFR", "T5YIE", "T10YIE", "DCOILWTICO", "DFII10", "CPIAUCSL", "UNRATE"]
_DEFINITIONS = [
    ("T5YIFR", "5年后起算的5年远期通胀补偿", "%", "由5年与10年名义及通胀保值国债收益率构造，反映第6至第10年的平均通胀补偿；含通胀风险溢价与流动性因素。", "daily", 1),
    ("T5YIE", "5年盈亏平衡通胀率", "%", "5年名义国债与同期限通胀保值国债收益率差，覆盖未来5年平均通胀补偿；不能直接等同于纯通胀预期。", "daily", 1),
    ("T10YIE", "10年盈亏平衡通胀率", "%", "10年名义国债与同期限通胀保值国债收益率差，覆盖未来10年平均通胀补偿，含风险与流动性溢价。", "daily", 1),
    ("DCOILWTICO", "WTI库欣原油现货价格", "美元/桶", "美国库欣WTI原油现货价格，用于描述能源成本环境；油价与通胀补偿的相关性不构成因果效应。", "daily", 7),
    ("DFII10", "10年期通胀保值国债实际收益率", "%", "10年固定期限通胀保值美国国债市场收益率，用于观察实际融资条件，属于收益率而非通胀预测。", "daily", 1),
    ("CPIAUCSL", "美国消费者价格指数（季调）", "指数，1982—1984=100", "BLS城市消费者总体价格指数。原始数值是价格水平；同比通胀需另按本月/上年同月−1计算，不能把指数点当成通胀百分比。", "monthly", 60),
    ("UNRATE", "美国失业率（季调）", "%", "BLS家庭调查U-3失业率，失业人口占劳动力人口比例，用于观察就业环境与需求压力。", "monthly", 45),
    ("MICH", "密歇根消费者未来1年通胀预期", "%", "密歇根大学消费者调查的未来12个月价格变动预期中位数，属于短期调查预期，不能替代长期通胀锚。", "monthly", 60),
]
_META = {x[0]: {"id": x[0], "name": x[1], "unit": x[2], "description": x[3],
                   "source_url": f"https://fred.stlouisfed.org/series/{x[0]}",
                   "frequency": x[4], "assumed_release_lag_days": x[5]} for x in _DEFINITIONS}


def catalog():
    return [dict(v) for v in _META.values()]


def _today():
    return datetime.now(timezone(timedelta(hours=8))).date()


def _date(value, name):
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError):
        raise ValueError(f"{name} 必须为 YYYY-MM-DD 日期") from None


def _number(value, name):
    if isinstance(value, bool):
        raise ValueError(f"{name} 必须为有限数值")
    try:
        result = float(value)
    except (ValueError, TypeError, OverflowError):
        raise ValueError(f"{name} 必须为有限数值") from None
    if not math.isfinite(result):
        raise ValueError(f"{name} 必须为有限数值")
    return result


def _settings(request):
    if not isinstance(request, dict):
        raise ValueError("请求必须为对象")
    end = _date(request.get("as_of") or _today().isoformat(), "as_of")
    start = _date(request.get("start_date") or "2003-01-01", "start_date")
    if start > end:
        raise ValueError("start_date 不得晚于 as_of")
    if end > _today():
        raise ValueError("as_of 不得晚于当前上海日期")
    ids = request.get("series_ids", DEFAULT_IDS)
    if not isinstance(ids, list) or not ids or any(not isinstance(x, str) for x in ids):
        raise ValueError("series_ids 必须为非空指标ID数组")
    target = request.get("target_id", "T5YIFR")
    condition = request.get("condition_id", "DCOILWTICO")
    if not isinstance(target, str) or not isinstance(condition, str):
        raise ValueError("target_id 与 condition_id 必须为指标ID字符串")
    ids = list(dict.fromkeys(ids + [target, condition]))
    if any(x not in _META for x in ids):
        raise ValueError("仅支持指标目录中的FRED ID")
    horizon = _number(request.get("horizon", 20), "horizon")
    if horizon != int(horizon) or not 1 <= horizon <= 252:
        raise ValueError("horizon 必须为1至252的整数观测数")
    return {"series_ids": ids, "target_id": target, "condition_id": condition,
            "start_date": start.isoformat(), "as_of": end.isoformat(), "horizon": int(horizon),
            "event_threshold": _number(request.get("event_threshold", 3), "event_threshold"),
            "condition_threshold": _number(request.get("condition_threshold", 80), "condition_threshold"),
            "counterfactual_value": _number(request.get("counterfactual_value", 70), "counterfactual_value"),
            "change_definition": "与最近观测日向前20/60日历日当日或之前最近值的差值（当前值减历史值，保留方向，非百分比变化）；单位与原指标一致",
            "percentile_definition": "当前值在所选历史窗口的中秩经验百分位（含当前值）",
            "release_policy": "有available_date时按其过滤；否则使用目录中的保守发布滞后天数；非ALFRED历史版本"}


def _parse_csv(text, series_id):
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    fields = reader.fieldnames or []
    date_col = next((x for x in fields if x.lower() in ("date", "observation_date")), None)
    if date_col is None or series_id not in fields:
        raise ValueError("FRED响应缺少日期或指标列")
    observations = []
    for row in reader:
        try:
            d = _date(row.get(date_col), "date")
            value = _number(row.get(series_id), "value")
        except ValueError:
            continue
        observations.append({"date": d.isoformat(), "value": value})
    if not observations:
        raise ValueError("FRED响应无有效观测")
    return observations


def _download(series_id):
    # URL and arguments are generated solely from the fixed catalog. No shell.
    csv_url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}"
    curl = shutil.which("curl.exe") or shutil.which("curl")
    if curl:
        proc = subprocess.run([curl, "--fail", "--silent", "--show-error", "--location",
                               "--connect-timeout", "8", "--max-time", "25", csv_url],
                              capture_output=True, timeout=30, check=False)
        if proc.returncode:
            raise OSError(f"FRED下载失败（curl退出码 {proc.returncode}）")
        text = proc.stdout.decode("utf-8-sig")
    else:
        with urlopen(Request(csv_url, headers={"User-Agent": "EconomicResearchWorkbench/1.0"}), timeout=25) as response:
            text = response.read(8_000_001).decode("utf-8-sig")
    if len(text) > 8_000_000:
        raise ValueError("FRED响应超出大小限制")
    _parse_csv(text, series_id)
    return text


def _atomic_write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=path.name, suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as handle:
            handle.write(text)
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def _load_series(series_id, refresh=False):
    path = CACHE_DIR / f"{series_id}.csv"
    cached, warnings = None, []
    age = None
    if path.exists():
        try:
            cached = _parse_csv(path.read_text(encoding="utf-8-sig"), series_id)
            age = max(0, datetime.now(timezone.utc).timestamp() - path.stat().st_mtime)
        except (OSError, ValueError, UnicodeError):
            warnings.append("本地FRED缓存损坏，已拒绝使用")
    if cached is not None and age < CACHE_TTL_SECONDS and not refresh:
        return {"observations": cached, "warnings": warnings, "provenance": "fred_csv_cache",
                "fetched_at": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()}
    try:
        body = _download(series_id)
        observations = _parse_csv(body, series_id)
        _atomic_write(path, body)
        return {"observations": observations, "warnings": warnings, "provenance": "fred_csv_live",
                "fetched_at": datetime.now(timezone.utc).isoformat()}
    except (OSError, ValueError, UnicodeError, subprocess.SubprocessError) as exc:
        warnings.append(f"实时FRED获取失败：{type(exc).__name__}")
        if cached is not None:
            warnings.append(f"使用真实FRED旧缓存，距抓取{age / 3600:.1f}小时；非实时数据")
            return {"observations": cached, "warnings": warnings, "provenance": "fred_csv_stale_cache",
                    "fetched_at": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat()}
        warnings.append("无真实FRED缓存，此指标缺测")
        return {"observations": [], "warnings": warnings, "provenance": "missing", "fetched_at": None}


def build_evidence(request):
    settings = _settings(request)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futures = {sid: pool.submit(_load_series, sid, request.get("refresh") is True)
                   for sid in settings["series_ids"]}
        series = {sid: future.result() for sid, future in futures.items()}
    return analyze_series(request, series)


def _clean(series_id, raw, start, end):
    warnings = list(raw.get("warnings") or [])
    rows, rejected, duplicates, assumed = {}, 0, 0, 0
    lag = _META[series_id]["assumed_release_lag_days"]
    for row in raw.get("observations", []):
        try:
            d = _date(row.get("date"), "date")
            value = _number(row.get("value"), "value")
            explicit = row.get("available_date")
            available = _date(explicit, "available_date") if explicit else d + timedelta(days=lag)
            if available < d:
                raise ValueError("可用日期早于观测日期")
        except (ValueError, TypeError, AttributeError):
            rejected += 1
            continue
        if not start <= d <= end or available > end:
            continue
        if d in rows:
            duplicates += 1
        rows[d] = {"date": d.isoformat(), "value": value, "available_date": available.isoformat()}
        assumed += int(not explicit)
    if rejected:
        warnings.append(f"剔除{rejected}条非法日期、非有限数值或非法可用日期观测")
    if duplicates:
        warnings.append(f"同日重复{duplicates}条，保留输入中最后一条有效值")
    if assumed:
        warnings.append(f"{assumed}条观测无实际发布日期，推定观测日后{lag}日可用；不构成实时历史回测")
    result = [rows[d] for d in sorted(rows)]
    if not result:
        warnings.append("指定时间范围内无已可用的有效观测")
    elif (end - _date(result[-1]["date"], "date")).days > (100 if _META[series_id]["frequency"] == "monthly" else 14):
        warnings.append("最新有效观测距分析截止日较远，当前状态证据不足")
    return result, warnings


def _change(rows, days):
    if not rows:
        return None
    cutoff = (_date(rows[-1]["date"], "date") - timedelta(days=days)).isoformat()
    idx = bisect.bisect_right([r["date"] for r in rows], cutoff) - 1
    if idx < 0:
        return None
    # Do not silently compare to an arbitrarily stale point across a data gap.
    gap = (_date(cutoff, "date") - _date(rows[idx]["date"], "date")).days
    frequency_gap = 40 if len(rows) > 1 and (_date(rows[1]["date"], "date") - _date(rows[0]["date"], "date")).days > 10 else 7
    return rows[-1]["value"] - rows[idx]["value"] if gap <= frequency_gap else None


def _binomial(events, n):
    if not n:
        return {"n": 0, "events": 0, "probability": None, "ci_low": None, "ci_high": None}
    p, z = events / n, 1.959963984540054
    divisor = 1 + z * z / n
    center = (p + z * z / (2 * n)) / divisor
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / divisor
    return {"n": n, "events": events, "probability": p, "ci_low": max(0, center - half), "ci_high": min(1, center + half)}


def _known_condition(condition, anchor, max_age):
    index = bisect.bisect_left(condition, anchor, key=lambda row: row["date"]) - 1
    earliest = (_date(anchor, "date") - timedelta(days=max_age)).isoformat()
    while index >= 0:
        row = condition[index]
        if row["date"] < earliest:
            break
        if row["available_date"] <= anchor:
            return row
        index -= 1
    return None


def _probabilities(settings, target, condition):
    h, threshold = settings["horizon"], settings["event_threshold"]
    all_events, conditional_events, comparable_events, windows = [], [], [], []
    max_age = 100 if _META[settings["condition_id"]]["frequency"] == "monthly" else 14
    for i in range(0, len(target) - h, h):
        anchor, future = target[i], target[i + 1:i + h + 1]
        event = any(r["value"] >= threshold for r in future)
        known = _known_condition(condition, anchor["date"], max_age)
        all_events.append(event)
        if known is not None:
            comparable_events.append(event)
            if known["value"] >= settings["condition_threshold"]:
                conditional_events.append(event)
        windows.append({"anchor_date": anchor["date"], "end_date": future[-1]["date"], "event": event,
                        "condition_date": known["date"] if known else None,
                        "condition_value": known["value"] if known else None})
    limitations = ["事件为未来窗口内至少一次达到阈值；包含锚点已超阈值后持续超阈值的窗口，不是首次突破概率。",
                   "窗口从所选起始日首个有效观测起分块，事件窗口互不重叠；改变起始日会改变分块结果。",
                   "95%区间为Wilson二项区间；非重叠窗口仍有时间相关性，区间未校正该相关性。",
                   "无条件样本包含条件指标缺测的窗口；comparable_unconditional仅在条件值可匹配的同一窗口总体中计算。",
                   "使用当前修订历史和推定发布滞后，统计结果是描述性历史频率，不是实时回测或未来预测。"]
    if len(comparable_events) != len(all_events):
        limitations.append(f"{len(all_events) - len(comparable_events)}个锚点缺少符合可用日期与时距规则的条件观测，已从条件分析剔除。")
    if len(all_events) < 30:
        limitations.append("无条件样本少于30个不重叠窗口，频率估计不稳定。")
    if len(conditional_events) < 30:
        limitations.append("条件样本少于30个不重叠窗口，不能据此认定条件显著改变风险。")
    return {"event_definition": f"{settings['target_id']}在随后{h}个有效观测中至少一次≥{threshold:g}（{_META[settings['target_id']]['unit']}）",
            "condition_definition": f"锚点之前已可用且观测不超过{max_age}日的{settings['condition_id']}最近值≥{settings['condition_threshold']:g}",
            "horizon": h, "unconditional": _binomial(sum(all_events), len(all_events)),
            "conditional": _binomial(sum(conditional_events), len(conditional_events)),
            "comparable_unconditional": _binomial(sum(comparable_events), len(comparable_events)),
            "limitations": limitations, "windows": windows}


def _counterfactual(settings, target, condition):
    assumptions = ["以历史已可用的条件指标解释目标指标，假设线性关系在情景下保持稳定。",
                   "未控制共同驱动因素、政策反应、结构变化和时间序列自相关；没有因果识别。",
                   "情景值对应OLS拟合值；baseline为最近配对条件值下的拟合值，delta是两种拟合情景的差。",
                   "基准条件值仅取baseline_target_date之前且当时已可用的观测；指标卡截至as_of的最新条件值可以更新，不能直接替换该历史配对基准。",
                   "水平序列回归存在非平稳与伪回归风险；结果仅供描述性敏感性检查。"]
    result = {"status": "insufficient_data", "method": "OLS情景敏感性（非因果反事实）", "estimate": None,
              "baseline": None, "delta": None, "n": 0, "assumptions": assumptions,
              "baseline_condition_date": None, "baseline_condition_available_date": None,
              "baseline_target_date": None}
    if settings["target_id"] == settings["condition_id"]:
        result["assumptions"].append("目标指标与条件指标相同，拒绝自回归冒充条件情景。")
        return result
    max_age = 100 if _META[settings["condition_id"]]["frequency"] == "monthly" else 14
    pairs = []
    for row in target:
        known = _known_condition(condition, row["date"], max_age)
        if known:
            pairs.append((known["value"], row["value"], row["date"], known["date"], known["available_date"]))
    result["n"] = len(pairs)
    if pairs:
        result.update(baseline_condition_date=pairs[-1][3], baseline_condition_available_date=pairs[-1][4],
                      baseline_target_date=pairs[-1][2])
    if len(pairs) < 30:
        result["assumptions"].append("有效配对不足30条，未拟合。")
        return result
    xs, ys = [p[0] for p in pairs], [p[1] for p in pairs]
    xm, ym = statistics.mean(xs), statistics.mean(ys)
    denominator = sum((x - xm) ** 2 for x in xs)
    if denominator <= 1e-12:
        result["status"] = "constant_condition"
        return result
    slope = sum((x - xm) * (y - ym) for x, y in zip(xs, ys)) / denominator
    intercept = ym - slope * xm
    baseline = intercept + slope * xs[-1]
    estimate = intercept + slope * settings["counterfactual_value"]
    result.update(status="ok", estimate=estimate, baseline=baseline, delta=estimate - baseline,
                  slope=slope, intercept=intercept, baseline_condition=xs[-1], scenario_condition=settings["counterfactual_value"],
                  sample_start=pairs[0][2], sample_end=pairs[-1][2], condition_range=[min(xs), max(xs)])
    if not min(xs) <= settings["counterfactual_value"] <= max(xs):
        result["status"] = "extrapolation"
        assumptions.append("情景值超出历史条件指标范围，属于样本外数值外推。")
    return result


def analyze_series(request, series):
    settings = _settings(request)
    start, end = _date(settings["start_date"], "start_date"), _date(settings["as_of"], "as_of")
    cleaned, indicators, warnings = {}, [], []
    for sid in settings["series_ids"]:
        raw = series.get(sid) or {"observations": []}
        rows, notes = _clean(sid, raw, start, end)
        cleaned[sid] = rows
        values = [r["value"] for r in rows]
        latest = values[-1] if values else None
        std = statistics.stdev(values) if len(values) > 1 else 0
        indicator = dict(_META[sid])
        indicator.update(observation_date=rows[-1]["date"] if rows else None, value=latest, n=len(rows),
                         percentile=100 * (sum(v < latest for v in values) + .5 * sum(v == latest for v in values)) / len(values) if values else None,
                         z_score=(latest - statistics.mean(values)) / std if std else None,
                         change_20=_change(rows, 20), change_60=_change(rows, 60), history=rows, warnings=notes,
                         provenance=raw.get("provenance", "provided_observations"), fetched_at=raw.get("fetched_at"))
        if sid == "CPIAUCSL":
            indicator.update(year_over_year=None, year_over_year_reference_date=None,
                             year_over_year_definition="同比百分比=(本月指数/上年同月指数−1)×100；使用原始序列中截至as_of已可用的完整月度观测，可引用研究起始日前已提供的基期；缺少唯一同月基期或基期非正数时为null。")
            if rows:
                current_date = _date(rows[-1]["date"], "date")
                reference_month = f"{current_date.year - 1:04d}-{current_date.month:02d}"
                full_rows, _ = _clean(sid, raw, date.min, end)
                references = [r for r in full_rows if r["date"][:7] == reference_month]
                if len(references) == 1 and references[0]["value"] > 0:
                    indicator.update(year_over_year=(latest / references[0]["value"] - 1) * 100,
                                     year_over_year_reference_date=references[0]["date"])
        indicators.append(indicator)
        warnings.extend(f"{sid}：{note}" for note in notes)
    target = cleaned[settings["target_id"]]
    probabilities = _probabilities(settings, target, cleaned[settings["condition_id"]])
    counterfactual = _counterfactual(settings, target, cleaned[settings["condition_id"]])
    usable = sum(bool(rows) for rows in cleaned.values())
    findings = []
    if target:
        indicator = next(i for i in indicators if i["id"] == settings["target_id"])
        findings.append(f"{indicator['name']}最近有效观测为{indicator['observation_date']}的{indicator['value']:.4g}{indicator['unit']}，所选历史窗口中秩百分位为{indicator['percentile']:.1f}。")
        findings.append(f"当前值{'达到' if indicator['value'] >= settings['event_threshold'] else '低于'}用户设定的{settings['event_threshold']:g}阈值；该阈值不等同于官方认定的失控界限。")
    else:
        findings.append("目标指标缺测，无法判断当前阈值状态。")
    limitations = ["所有截止日期均指观测与推定可用日期边界；FRED最新修订版不能还原历史当时已知数值。",
                   "各序列观察日期与发布频率不同；缺失值不补零，条件匹配有明确最大时距。",
                   "通胀补偿同时包含预期、风险和流动性因素，单一阈值不能识别预期失锚。",
                   "本证据包提供指标与统计分析；任意经济学问题须先校验指标覆盖和操作化定义，目录未覆盖的命题不作结论。"]
    return {"schema_version": "1.0", "question": str(request.get("question") or "当前美国远期通胀预期失控吗？")[:4000],
            "as_of": settings["as_of"], "generated_at": datetime.now(timezone.utc).isoformat(), "settings": settings,
            "quality": {"status": "missing" if not usable else "partial" if usable < len(cleaned) or warnings else "ok",
                        "warnings": warnings, "usable_series": usable, "requested_series": len(cleaned)},
            "indicators": indicators, "probabilities": probabilities, "counterfactual": counterfactual,
            "findings": findings, "limitations": limitations}


if __name__ == "__main__":
    import sys
    request = json.load(sys.stdin) if not sys.stdin.isatty() else {}
    print(json.dumps(build_evidence(request), ensure_ascii=False, allow_nan=False))
