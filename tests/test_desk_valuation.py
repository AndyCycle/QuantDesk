from pathlib import Path
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import desk_valuation as v


class InputTests(unittest.TestCase):
    def test_quote_metric_and_currency(self):
        text = '<title>Test</title>NASDAQ: AAPL · Real-Time Price · USD Compare 100 +1 (1%) At close: Dec 11, 2026, 4:00 PM EST Revenue (ttm) 500B +12.0% Net Income 100B EPS 5.00 Shares Out 20B PE Ratio 20 Forward PE 17'
        item=v.parse_summary(text,'AAPL',False)
        self.assertEqual((item['eps'],item['margin'],item['asof']),(5,20,'2026-12-11'))
        with self.assertRaises(ValueError):
            v.parse_summary(text,'NVDA',False)
        self.assertIsNone(v.parse_summary(text.replace(' EPS 5.00',''),'AAPL',False)['eps'])

    def test_alignment_and_proxy(self):
        m=dict(bars=[['2026-12-11',1,1,1,1,1,100]],name='a',url='local',fetched='today')
        f=dict(asof='2026-12-10',close=50,eps=5,pe=25)
        with patch.object(v.desk,'market',return_value=m),patch.object(v,'lookup',return_value=f):
            self.assertIsNone(v.inputs({'symbol':'AAPL'})['eps'])
            f['asof']='2026-12-11'
            self.assertIsNone(v.inputs({'symbol':'AAPL'})['eps'])
            self.assertEqual(v.inputs({'symbol':'^GSPC'})['eps'],4)
            f['close']=100
            self.assertEqual(v.inputs({'symbol':'AAPL'})['eps'],5)
            f['eps']=-5
            self.assertIsNone(v.inputs({'symbol':'AAPL'})['eps'])
            self.assertEqual(v.inputs({'symbol':'TLT'})['kind'],'unsupported')
