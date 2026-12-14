import sys
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"))
import desk_technical as tech


def bars(values):
    return [[f'2026-01-{i+1:02d}',x,x+1,x-1,x] for i,x in enumerate(values)]


class TechnicalTest(unittest.TestCase):
    def test_separate_percentage_inputs(self):
        args={'reversal':8,'amplitude':6}
        tech.clarify_percent('请看白银现货周线，调用布林带和MACD，用6%幅度测量波浪。',args,{})
        self.assertEqual(args,dict(reversal=6,amplitude=12))
        tech.clarify_percent('黄金投影61.8%，再看波浪',args,{})
        self.assertEqual(args['reversal'],6)

    def test_chart_projections(self):
        for a,b,c,r,x in [(100,200,120,1.618,281.8),
                          (200,100,150,.618,88.2)]:
            row=next(v for v in tech.levels(a,b,c) if v['ratio']==r)
            self.assertAlmostEqual(row['price'],x,places=2)

    def test_confirm_later(self):
        b=bars([100,110,120,114,107,98,105,111])
        self.assertEqual(len(tech.pivots(b[:4],10)),1)
        pivot=tech.pivots(b,10)[1]
        self.assertEqual((pivot['date'],pivot['confirmed']),('2026-01-03','2026-01-05'))

    def test_calendar(self):
        b=bars([10]*10)
        self.assertEqual(tech.period_bars(b,'W',date(2026,1,9))[-1][0],'2026-01-04')
        self.assertEqual(tech.period_bars(b,'W',date(2026,1,10),True)[-1][0],'2026-01-04')
        self.assertFalse(tech.period_bars(b,'M',date(2026,1,10)))
        self.assertEqual(tech.period_bars(b,'M',date(2026,2,1))[0][1:],[10,11,9,10])

    def test_wave(self):
        def build(seq):
            return tech.wave([dict(price=p,kind='低' if i%2==0 else '高') for i,p in enumerate(seq)])
        self.assertTrue(build([100,120,110,150,130,165])['match'])
        self.assertFalse(build([100,120,110,150,117,165])['match'])
        self.assertFalse(build([100,120,118,127,125,150])['match'])

    def test_flat_and_monotone(self):
        x=tech.indicators(bars([10]*50))[-1]
        self.assertEqual((x['rsi'],x['atr'],x['dif'],x['vol']),(50,2,0,0))
        y=tech.indicators(bars(list(range(1,80))))[-1]
        self.assertEqual((y['rsi'],y['high20']),(100,79))

    def test_touch_close_failure_expiry(self):
        def status(values,expiry='2026-01-20',start='2026-01-02'):
            record=dict(symbol='XAU',direction='above',period='D',start=start,expiry=expiry,trigger=110,failure=90)
            with patch.object(tech,'market',return_value={'bars':bars(values)}):
                return tech.schedule(dict(plans=[record]))[0]
        self.assertEqual(status([101,105],start='2026-01-03')['status'],'等待确认')
        a=status([120,100,109,112,89,125])
        self.assertEqual((a['touch'],a['confirmation'],a['invalidation']),('2026-01-03','2026-01-04','2026-01-05'))
        self.assertEqual(a['status'],'确认后失效')
        self.assertEqual(status([120,100,89,112])['status'],'确认前失效')
        self.assertEqual(status([120,100,109,112],'2026-01-03')['status'],'到期未确认')

    def test_exclude_intraperiod_prices_before_freeze(self):
        rec=dict(symbol='XAU',direction='above',period='W',start='2026-01-06',expiry='2026-01-31',trigger=110,failure=90)
        history=bars([100]*4+[120,110]+[100]*6)
        with patch.object(tech,'market',return_value={'bars':history}):
            result=tech.schedule(dict(plans=[rec]))[0]
        self.assertIsNone(result['touch'])
        self.assertEqual(result['status'],'等待确认')
