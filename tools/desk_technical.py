"""Technical research, with an independent instrument catalogue. No execution routes."""
from datetime import date, datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote
from zoneinfo import ZoneInfo
import json
import re
import statistics
import math
import requests

import desk_engine as desk
import research_engine as macro

# IDs, display labels and quotation units are separate from the equity backtester.
GROUPS = {
    '贵金属':{'XAU':('伦敦金现货','USD/盎司'),'XAG':('现货白银','USD/盎司'),
             'GC=F':('COMEX 黄金期货','USD/盎司'),'SI=F':('COMEX 白银期货','USD/盎司'),'GLD':('黄金 ETF','USD')},
    '股指':{'^GSPC':('标普 500','点'),'^NDX':('纳斯达克 100','点'),'^IXIC':('纳斯达克综合','点'),
           '^DJI':('道琼斯工业','点'),'^RUT':('罗素 2000','点'),'000001.SS':('上证综指','点'),'510300.SS':('沪深 300 ETF','CNY')},
    '利率与信用':{'^TNX':('美债 10 年收益率','%'),'TLT':('长期美债 ETF','USD'),'HYG':('高收益债 ETF','USD'),'IEF':('中期美债 ETF','USD')},
    '外汇':{'DX-Y.NYB':('美元指数期货','点'),'EURUSD=X':('欧元兑美元','USD'),'JPY=X':('美元兑日元','JPY'),'CNY=X':('美元兑人民币','CNY')},
    '能源与工业':{'CL=F':('WTI 原油期货','USD/桶'),'BZ=F':('布伦特原油期货','USD/桶'),
              'HG=F':('铜期货','USD/磅'),'NG=F':('天然气期货','USD/MMBtu')},
    '波动与数字资产':{'^VIX':('VIX 波动率指数','点'),'BTC-USD':('比特币','USD'),'ETH-USD':('以太坊','USD')},
    '股票与基金':{s:(desk.NAMES[s],'USD') for s in ['SPY','QQQ','NVDA','AAPL','MSFT','IWM']}
}
CATALOG={s:dict(symbol=s,name=n,unit=u,group=g) for g,items in GROUPS.items() for s,(n,u) in items.items()}
DEFAULT=['XAU','XAG','^GSPC','^NDX','^TNX','TLT','DX-Y.NYB','CL=F','HG=F','^VIX','BTC-USD']
ALIAS={'XAUUSD':'XAU','XAU/USD':'XAU','黄金':'XAU','伦敦金':'XAU','XAGUSD':'XAG','美元指数':'DX-Y.NYB','USDJPY':'JPY=X','EURUSD':'EURUSD=X','DXY':'DX-Y.NYB','SPX':'^GSPC','NDX':'^NDX','BTC':'BTC-USD','VIX':'^VIX'}
PERIODS={'D':'日线','W':'周线','M':'月线'}
TOOLS=['波浪','斐波那契','均线','布林带','通道','ATR','RSI','MACD','波动率','康波']
FOREIGN={s for s in CATALOG if '=' in s or '-' in s or s in ('XAU','XAG','^VIX','^TNX')}
STORE=desk.STORE/'technical'


def symbol(value):
    s=str(value or 'XAU').strip().upper()
    s=ALIAS.get(s,s)
    return s if s in CATALOG else desk.ticker(s)


def get_url(url):
    try:
        r=requests.get(url,timeout=14,headers={'User-Agent':'Mozilla/5.0'})
        r.raise_for_status()
        return r
    except requests.RequestException as e:
        raise ValueError(f'行情读取失败（{type(e).__name__}）') from e


def download(s):
    meta=CATALOG[s]
    rows={}
    now=datetime.now(timezone.utc)
    if s in ('XAU','XAG'):
        url='https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20data=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol='+s
        text=get_url(url).text
        raw=json.loads(text[text.index('([')+1:text.rindex('])')+1])
        cutoff=now.astimezone(ZoneInfo('America/New_York')).date()
        records=((x['date'],[x[k] for k in ('open','high','low','close')]) for x in raw)
        source='新浪财经 · 现货日线'
    else:
        url='https://query1.finance.yahoo.com/v8/finance/chart/'+quote(s)+'?interval=1d&range=10y'
        try:
            response=get_url(url)
        except ValueError:
            url=url.replace('query1.', 'query2.')
            response=get_url(url)
        data=response.json()['chart']['result'][0]
        if data['meta']['symbol'].upper()!=s:
            raise ValueError('行情代码不一致')
        tz=ZoneInfo(data['meta']['exchangeTimezoneName'])
        cutoff=now.astimezone(tz).date()
        q=data['indicators']['quote'][0]
        records=((datetime.fromtimestamp(t,tz).date().isoformat(),[q[k][i] for k in ('open','high','low','close')])
                 for i,t in enumerate(data['timestamp']))
        source='Yahoo Finance · 原始日线'
    for d,values in records:
        if date.fromisoformat(d)>=cutoff or any(x is None for x in values):
            continue
        o,h,l,c=map(float,values)
        if all(math.isfinite(x) for x in (o,h,l,c)) and h>=max(o,c) and l<=min(o,c):
            rows[d]=[d,o,h,l,c]
    if len(rows)<2:
        raise ValueError('缺少足够已结束日线')
    return {**meta,'source':source,'url':url,'fetched':now.isoformat(),'bars':[rows[k] for k in sorted(rows)]}


def market(s, refresh=False):
    if s not in FOREIGN:
        item=desk.market(s,refresh)
        return {**item, **CATALOG.get(s,{}),'unit':CATALOG[s]['unit'] if s in CATALOG else item['currency'],
                'group':CATALOG.get(s,{}).get('group','股票与基金'),'source':'Yahoo Finance · 分拆调整收盘口径',
                'bars':[[d,o*close/adj,h*close/adj,l*close/adj,close] for d,o,h,l,adj,vol,close in item['bars']]}
    path=STORE/(s+'.json')
    old=desk.read_file(path) if path.exists() else None
    if old and not refresh:
        return old
    try:
        m=download(s)
        if old and (m['bars'][-1][0]<old['bars'][-1][0] or len(m['bars'])<len(old['bars'])*.9):
            raise ValueError('行情日期回退或历史明显缺失')
    except (ValueError,TypeError,KeyError,IndexError) as exc:
        if not old:
            raise ValueError(f'{s} 暂无可用行情 · {exc}') from exc
        return {**old,'warning':f'使用旧缓存 · {exc}'}
    macro._atomic_write(path,json.dumps(m,ensure_ascii=False,allow_nan=False))
    return m


def period_bars(bars,period,today=None,seven_days=False):
    if period not in PERIODS:
        raise ValueError('仅支持日、周和月')
    if period=='D':
        return bars
    today=today or datetime.now(timezone.utc).date()
    def group(d):
        return d.isocalendar()[:2] if period=='W' else (d.year,d.month)
    # A week is closed on Saturday UTC. A month is closed only after its last calendar date.
    running=group(today) if period=='M' or seven_days or today.weekday()<5 else None
    out=[]
    prev=None
    for day,o,h,l,c in bars:
        key=group(date.fromisoformat(day))
        if key==running or date.fromisoformat(day)>=today:
            continue
        if key!=prev:
            out.append([day,o,h,l,c])
            prev=key
        else:
            row=out[-1]
            row[0],row[2],row[3],row[4]=day,max(h,row[2]),min(l,row[3]),c
    return out


def board(data):
    ids=data.get('symbols',DEFAULT)
    if not isinstance(ids,list) or not 1<=len(ids)<=40:
        raise ValueError('技术自选支持 1 到 40 个标的')
    def one(s):
        try:
            m=market(s,data.get('refresh') is True)
            b=m['bars']
            return {**{k:v for k,v in m.items() if k!='bars'},'date':b[-1][0],'price':b[-1][4],
                    'pct':100*(b[-1][4]/b[-2][4]-1) if b[-2][4] else None}
        except ValueError as exc:
            return {**CATALOG.get(s,{'symbol':s,'name':s,'group':'股票与基金'}),'warning':str(exc)}
    with ThreadPoolExecutor(5) as pool:
        return list(pool.map(one,dict.fromkeys(map(symbol,ids))))


def smooth(values,n,wilder=False):
    out=[None]*len(values)
    if len(values)<n:
        return out
    out[n-1]=sum(values[:n])/n
    k=1/n if wilder else 2/(n+1)
    for i in range(n,len(values)):
        out[i]=out[i-1]+k*(values[i]-out[i-1])
    return out


def indicators(bars):
    close=[r[4] for r in bars]
    delta=[b-a for a,b in zip(close,close[1:])]
    gain=smooth([max(0,x) for x in delta],14,True)
    loss=smooth([max(0,-x) for x in delta],14,True)
    atr=smooth([max(h-l,abs(h-close[i-1]),abs(l-close[i-1])) if i else h-l
                for i,(_,o,h,l,c) in enumerate(bars)],14,True)
    fast,slow=smooth(close,12),smooth(close,26)
    dif=[a-b for a,b in zip(fast[25:],slow[25:])]
    signal=smooth(dif,9)
    logs=[math.log(b/a) if min(a,b)>0 else None for a,b in zip(close,close[1:])]
    out=[]
    for i,row in enumerate(bars):
        d={'date':row[0],'close':row[4],'atr':atr[i]}
        if i>=14:
            g,l=gain[i-1],loss[i-1]
            d['rsi']=100*g/(g+l) if g+l else 50.
        if i>=19:
            seq=close[i-19:i+1]
            mean=sum(seq)/20
            band=2*math.sqrt(sum((x-mean)**2 for x in seq)/20)
            d.update(ma20=mean,upper=mean+band,lower=mean-band)
        if i>=20:
            d.update(high20=max(x[2] for x in bars[i-20:i]),low20=min(x[3] for x in bars[i-20:i]))
            log=logs[i-20:i]
            if None not in log:
                d['vol']=statistics.stdev(log)*100
        if i>=59:
            d['ma60']=sum(close[i-59:i+1])/60
        if i>=199:
            d['ma200']=sum(close[i-199:i+1])/200
        if i>=33:
            d.update(dif=dif[i-25],dea=signal[i-25],hist=dif[i-25]-signal[i-25])
        out.append(d)
    return out


def pivots(bars,pct):
    """Keep the date of the extreme separate from the date it became observable."""
    out=[]
    high=low=0
    trend=0
    def add(i,j,kind):
        out.append(dict(index=i,date=bars[i][0],price=bars[i][4],kind=kind,confirmed=bars[j][0]))
    for i,b in enumerate(bars):
        x=b[4]
        if x>bars[high][4]:
            high=i
        if x<bars[low][4]:
            low=i
        if trend<=0 and i>low and x-bars[low][4]>=abs(bars[low][4])*pct/100:
            add(low,i,'低')
            trend,high=1,i
        elif trend>=0 and i>high and bars[high][4]-x>=abs(bars[high][4])*pct/100:
            add(high,i,'高')
            trend,low=-1,i
    return out


def wave(points):
    if len(points)<6:
        return None
    p=points[-6:]
    sign=1 if p[0]['kind']=='低' else -1
    a,b,c,d,e,f=[sign*x['price'] for x in p]
    rules={'二浪未越起点':c>a,'三浪突破一浪且非最短':d>b and d-c>=min(b-a,f-e),
           '四浪与一浪不重叠':e>b,'五浪越过三浪终点':f>d}
    return dict(direction='上行' if sign==1 else '下行',rules=rules,match=all(rules.values()),points=p)


RATIOS=[0,.236,.382,.5,.618,.786,1,1.272,1.382,1.618,2,2.382,2.618]


def levels(a,b,c):
    return [dict(ratio=r,price=c+(b-a)*r) for r in RATIOS]


def parameters(data):
    s=symbol(data.get('symbol'))
    period=data.get('period','W')
    tools=data.get('tools',['波浪','斐波那契','均线','RSI'])
    if not isinstance(tools,list) or any(t not in TOOLS for t in tools):
        raise ValueError('请使用工具库中的指标')
    mode=data.get('mode','auto')
    if mode not in ('auto','manual'):
        raise ValueError('请检查锚点模式')
    p=dict(symbol=s,period=period,tools=list(dict.fromkeys(tools)),mode=mode,
           reversal=desk.number(data.get('reversal',8),.1,80,'反转幅度'),
           amplitude=desk.number(data.get('amplitude',12),.1,99,'振幅'),
           offset=desk.number(data.get('offset',0),0,200,'回看转折',True))
    if mode=='manual':
        points=data.get('anchors')
        if not isinstance(points,list) or len(points)!=3:
            raise ValueError('三点投影需要 A、B、C 三个价格')
        p['anchors']=[desk.number(x,-1e8,1e8,'锚点') for x in points]
        if p['anchors'][0]==p['anchors'][1]:
            raise ValueError('A 和 B 须为不同价格')
    return p


def analyze(data,full=False):
    p=parameters(data)
    m=market(p['symbol'],data.get('refresh') is True)
    bars=period_bars(m['bars'],p['period'],seven_days=p['symbol'].endswith('-USD'))
    if len(bars)<2:
        raise ValueError('完整周期不足，请切换周期')
    ind=indicators(bars)
    pts=pivots(bars,p['reversal'])
    selected=pts[:-p['offset']] if p['offset'] else pts
    proj=[]
    def add(name,anchors):
        proj.append(dict(name=name,anchors=anchors,levels=levels(*anchors)))
    if p['mode']=='manual':
        add('手工三点',p['anchors'])
    elif len(selected)>=3:
        add('最近三拐点',[x['price'] for x in selected[-3:]])
    if len(selected)>=2 and p['mode']=='auto':
        a,b=[x['price'] for x in selected[-2:]]
        add('末段回撤',[b,a,b])
    d,o,h,l,c=bars[-1]
    amp=p['amplitude']/100
    summary={**{k:v for k,v in m.items() if k!='bars'},'params':p,'last':ind[-1],'bar':bars[-1],
             'previous':ind[-2],'wave':wave(selected),'pivots':selected[-10:],'projections':proj,
             'amplitude':dict(openBand=[o*(1-amp),o*(1+amp)],closeBand=[c*(1-amp),c*(1+amp)]),
             'count':len(bars),'lastDaily':m['bars'][-1][0]}
    if full:
        summary.update(bars=bars,indicators=ind,allPoints=pts)
    return summary


def cycle(data):
    years=desk.number(data.get('years',54),40,70,'周期年数',True)
    anchor=desk.number(data.get('anchor',1945),1750,date.today().year,'参考谷年',True)
    src=macro._load_series('INDPRO',data.get('refresh') is True)
    months={}
    for x in src['observations']:
        y=int(x['date'][:4])
        if y<date.today().year:
            months.setdefault(y,[]).append(x['value'])
    annual={y:statistics.mean(v) for y,v in months.items() if len(v)==12}
    if len(annual)<11:
        raise ValueError('工业生产历史不足，不能做长周期对照')
    rate={y:100*((v/annual[y-10])**.1-1) for y,v in annual.items() if y-10 in annual}
    def curve(y,n):
        return -math.cos(2*math.pi*(y-anchor)/n)
    def compare(n):
        values=[curve(y,n) for y in rate]
        return dict(years=n,correlation=statistics.correlation(values,list(rate.values())),
                    spans=(max(rate)-min(rate))/n)
    options=[compare(n) for n in sorted({45,50,55,60,years})]
    return dict(years=years,anchor=anchor,url='https://fred.stlouisfed.org/series/INDPRO',
                fetched=src.get('fetched_at'),warnings=src['warnings'],comparison=options,
                values=[[y,annual[y],r,curve(y,years)] for y,r in sorted(rate.items())])


def schedule(data):
    """Evaluate only completed closes strictly after the frozen observation."""
    plans=data.get('plans')
    if not isinstance(plans,list) or len(plans)>100:
        raise ValueError('单批最多检查 100 条判断')
    cache={}
    results=[]
    for item in plans:
        s=symbol(item['symbol'])
        period=item['period']
        start=date.fromisoformat(item['start']).isoformat()
        expiry=date.fromisoformat(item['expiry']).isoformat()
        trigger=desk.number(item['trigger'],-1e8,1e8,'确认价')
        failure=desk.number(item['failure'],-1e8,1e8,'失效价')
        sign=1 if item['direction']=='above' else -1
        if sign*(trigger-failure)<=0 or start>=expiry:
            raise ValueError('确认价、失效价或跟踪期限无效')
        if s not in cache:
            try:
                cache[s]=market(s)
            except ValueError as exc:
                cache[s]=str(exc)
        m=cache[s]
        if isinstance(m,str):
            results.append(dict(status='缺测',warning=m))
            continue
        bars=period_bars(m['bars'],period,seven_days=s.endswith('-USD'))
        if not bars or bars[0][0]>start:
            results.append(dict(status='历史不足'))
            continue
        active=None
        touch=None
        daily_after=[b for b in m['bars'] if start<b[0]<=expiry]
        initial=None
        best=worst=0
        status='等待确认'
        stop=None
        previous=bars[0]
        n=0
        for row in bars:
            day,c=row[0],row[4]
            if day>expiry:
                status='到期已确认' if active else '到期未确认'
                break
            previous=row
            if day<=start:
                initial=c
                continue
            n+=1
            if initial:
                move=sign*(c-initial)/abs(initial)*100
                best=max(best,move)
                worst=min(worst,move)
            if sign*(c-failure)<=0:
                stop=day
                status='确认后失效' if active else '确认前失效'
                break
            if not active and sign*(c-trigger)>=0:
                active=day
                status='已确认'
            if day==expiry:
                status='到期已确认' if active else '到期未确认'
        touch=next((b[0] for b in daily_after if b[0]<=previous[0] and
                    (b[2]>=trigger if sign==1 else b[3]<=trigger)),None)
        results.append(dict(status=status,confirmation=active,invalidation=stop,date=previous[0],
                            touch=touch,favorable=best,adverse=worst,initial=initial,
                            close=previous[4],n=n,last=bars[-1][0],fetched=m.get('fetched')))
    return results


def refresh_board(data):
    ids=data.get('symbols',DEFAULT)
    if not isinstance(ids,list) or len(ids)>140:
        raise ValueError('刷新数量超出范围')
    ids=list(dict.fromkeys(map(symbol,ids)))
    result=[]
    for i in range(0,len(ids),40):
        result.extend(board(dict(symbols=ids[i:i+40],refresh=data.get('refresh') is True)))
    return result


def clarify_percent(question,args,context):
    """Two different percentage controls: a pivot reversal and an open/close band."""
    matches=re.findall(r'(\d+(?:\.\d+)?)\s*[%％]',question)
    if len(matches)!=1:
        return
    value=float(matches[0])
    wave=r'(?:反转|转折|波浪|划浪|数浪|ZIGZAG)'
    amount=r'\d+(?:\.\d+)?\s*[%％]'
    if re.search(wave+r'(?:反转|幅度|阈值|为|设为|设置|改成|用|按|调整为|\s)*'+amount+'|'+amount+r'(?:幅度|反转|阈值|测量|的|做|来|\s)*'+wave,question.upper()) and '振幅' not in question:
        args['reversal']=value
        args['amplitude']=context.get('amplitude',12)
    elif '振幅' in question and not re.search('反转|转折',question):
        args['amplitude']=value
        args['reversal']=context.get('reversal',8)


def technical_chat(data,ask,progress):
    context=data.get('technical') or {}
    request=dict(question=data['question'],current=context,history=str(data.get('history',''))[-2500:])
    prompt="""你负责为技术研究选择只读工具。禁止下单、执行代码和调用外部工具。依据用户问题仅返回JSON，不加代码围栏。
示例 {"symbol":"XAU","period":"W","tools":["波浪","斐波那契","RSI"],"reversal":8,"mode":"auto","amplitude":12}
周期 D W M。tools允许 波浪、斐波那契、均线、布林带、通道、ATR、RSI、MACD、波动率、康波。若问康波可附years(40至70)与anchor(谷年)，默认54与1945。
reversal 是波浪或 ZigZag 的反转幅度，例如用6%幅度测量波浪即 reversal=6。amplitude 只指开收盘上下振幅情景。不能混用。若讨论投影比例，不把比例当作这两项参数。
继承当前标的和未指定的参数。黄金默认伦敦金 XAU，期货 GC=F。手工三点用mode=manual和anchors三个数。更换标的请重置为auto。只解释时也返回相关工具。
可选跨资产代码如下。普通股票、ETF及沪深代码也可用。
"""
    progress("提取标的与指标")
    raw=ask(prompt+json.dumps({s:x['name'] for s,x in CATALOG.items()},ensure_ascii=False)+'\n'+json.dumps(request,ensure_ascii=False))
    args=json.loads(raw.strip().strip(chr(96)).removeprefix('json'))
    if not isinstance(args,dict):
        raise ValueError('未得到可执行的技术参数')
    args.pop('refresh',None)
    clarify_percent(data['question'],args,context)
    args.setdefault('symbol',context.get('symbol','XAU'))
    progress('计算技术图表')
    result=analyze(args)
    if '康波' in result['params']['tools']:
        co=cycle(args)
        rows=co.pop('values')
        result['cycle']={**co,'first':rows[0][0],'last':rows[-1][0]}
        result['params'].update(years=co['years'],anchor=co['anchor'])
    progress('核对关键点位',tool='technical',result=result)
    note="""你是技术研究助手，以下是数据，严禁调用外部工具或下单。以中文解释本次要求的指标，先注明来源、标的、币种、已完成周期与日期，使用提供的数据，说明相反解释和可跟踪的确认及失效条件。以非指令性假设讨论，不声称能预测或市场必到。ZigZag按收盘反转，拐点需到confirmed日才知道，wave只检查简化规则，不能自动定浪。波动率vol为20根对数收益标准差%。周期为人为正弦模板与工业生产十年年化增速的描述相关，不用于择时。用纯文本至多450字。
"""
    answer=ask(note+json.dumps(dict(question=data['question'],evidence=result),ensure_ascii=False))
    return dict(text=answer,tool='technical',result=result)
