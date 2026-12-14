from datetime import date, timedelta
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import desk_engine as d
import desk_chat


def history(s='SPY', months=3, shock=None):
    bars = []
    for i in range(31*months):
        dt = date(2025,1,1)+timedelta(days=i)
        if dt.weekday() >= 5 or dt.month > months:
            continue
        close = (shock or {}).get(str(dt),100)
        bars.append([str(dt),close,close,close,close,1,close])
    return dict(symbol=s,bars=bars,name=s,url='example',fetched='today',currency='USD')


class DeskTest(unittest.TestCase):
    def test_close_signal_is_not_a_fill(self):
        feed = lambda s: history(shock={'2025-01-31':110,'2025-02-03':150})
        v=d.simulate(dict(period=2,cost=0),feed)
        self.assertEqual(v['trades'][0]['signal'],'2025-01-31')
        self.assertEqual(v['trades'][0]['date'],'2025-02-03')
        self.assertAlmostEqual(v['strategy']['end_value'],100000*100/150)

    def test_fees_cash_and_benchmark(self):
        v=d.simulate(dict(rule='fixed',cost=100,weights=[50]),history)
        self.assertAlmostEqual(v['strategy']['end_value'],100000/1.005)
        self.assertAlmostEqual(v['fees'],100000-100000/1.005)
        self.assertEqual(v['benchmark']['end_value'],100000)

    def test_unequal_performance_changes_rebalance(self):
        p=dict(symbols=['SPY','TLT'],rule='fixed',weights=[60,40],capital=1000,cost=0)
        v=d.paper(p,None,lambda s:history(s,2))
        self.assertEqual(v['amounts'],[600,400,0])
        new=d.paper(p,v,lambda s:history(s,3,{'2025-03-31':150} if s=='SPY' else {}))
        self.assertEqual(new['current'],[900,400,0])
        self.assertEqual(new['amounts'],[780,520,0])
        self.assertEqual(new['nav'],1300)

    def test_mixed_or_leveraged(self):
        for p in [dict(symbols=['QQQ','510300']),dict(weights=[101]),dict(weights=[-5]),dict(symbols=['SPY','spy'])]:
            with self.assertRaises(ValueError):
                d.simulate(p,history)

    def test_event_entry_overlap_and_pending(self):
        h=history(shock={'2025-01-03':110,'2025-01-06':90,'2025-01-07':110,'2025-03-31':110})
        with patch.object(d,'market',return_value=h):
            result=d.factor(dict(expression='A',threshold=105,horizon=2))
            self.assertEqual(result['sample'],1)
            self.assertEqual(result['events'][0]['entry'],'2025-01-06')
            self.assertAlmostEqual(result['mean'],100*(100/90-1))
            self.assertIsNone(result['events'][-1]['entry'])
            with self.assertRaises(ValueError):
                d.factor(dict(expression='A.__class__'))

    def test_model_may_not_execute_orders(self):
        with patch.object(d,'market',return_value=history()):
            with self.assertRaisesRegex(ValueError,'不支持'):
                desk_chat.chat(dict(symbol='SPY',question='买入'),lambda q:'{"tool":"order"}',lambda x:None)
