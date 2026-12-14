from copy import deepcopy
import json
from pathlib import Path
import sys
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from research_council import evidence_digest, run_council


class CouncilTests(unittest.TestCase):
    def setUp(self):
        self.evidence = {'evidence_id': 'a' * 32, 'question': '研究问题', 'indicators': [{'id': 'T5YIFR', 'value': 2.4}]}
        self.members = [{'agent': {'id': f'agent{i}', 'type': 'codex', 'model': f'model{i}', 'reasoning_effort': 'medium'},
                         'role': f'审阅角色{i}'} for i in range(3)]
        self.chair = {'id': 'chair', 'model': 'chair-model', 'reasoning_effort': 'low'}
        self.snapshots, self.calls = [], []

    def run_discussion(self, fail=(), members=None):
        lock = threading.Lock()
        def invoke(agent, prompt):
            phase = prompt.split('讨论阶段：', 1)[1].split('\n', 1)[0]
            with lock:
                self.calls.append((agent['id'], phase, prompt))
            if (agent['id'], phase) in fail:
                raise OSError('SECRET_DO_NOT_LOG')
            return f'{agent["id"]}/{phase} 回答 [T5YIFR]'
        return run_council(self.evidence, members or self.members, self.chair, invoke,
                           lambda x: json.dumps(x, ensure_ascii=False), self.snapshots.append)

    def test_phases_use_same_evidence_and_complete_transcript(self):
        result = self.run_discussion()
        self.assertEqual(result['status'], 'completed')
        self.assertEqual(len(result['messages']), 7)
        self.assertEqual([x['phase'] for x in result['messages']], ['independent'] * 3 + ['review'] * 3 + ['synthesis'])
        digest = evidence_digest(self.evidence)
        for message in result['messages']:
            self.assertEqual(message['evidence_sha256'], digest)
            self.assertGreater(message['prompt_chars'], 0)
            self.assertGreater(message['output_chars'], 0)
            self.assertIsNotNone(message['duration_seconds'])
            self.assertIn('reasoning_effort', message)
            self.assertIsNone(message['token_usage'])
        for agent_id, phase, prompt in self.calls:
            self.assertIn(digest, prompt)
            self.assertIn('"value": 2.4', prompt)
            if phase == 'independent':
                self.assertNotIn('其他成员意见JSON', prompt)
            if phase == 'review':
                self.assertNotIn(f'{agent_id}/independent 回答', prompt)
            if phase == 'synthesis':
                self.assertIn('agent0/review 回答', prompt)
                self.assertIn('不投票', prompt)
        for snapshot in self.snapshots:
            if snapshot['phase'] == 'review':
                self.assertTrue(all(x['status'] == 'completed' for x in snapshot['messages'] if x['phase'] == 'independent'))
        self.assertEqual(result['chair_model'], 'chair-model')
        self.assertEqual(result['chair_reasoning_effort'], 'low')
        self.assertEqual(result['text'], 'chair/synthesis 回答 [T5YIFR]')

    def test_one_failed_independent_can_continue_with_two(self):
        result = self.run_discussion(fail={('agent0', 'independent')})
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(len(result['messages']), 6)
        self.assertNotIn(('agent0', 'review'), [(x[0], x[1]) for x in self.calls])
        self.assertNotIn('SECRET_DO_NOT_LOG', json.dumps(result))
        self.assertTrue(result['text'])

    def test_insufficient_independent_stops_before_review_and_chair(self):
        result = self.run_discussion(fail={('agent0', 'independent'), ('agent1', 'independent')})
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(result['phase'], 'done')
        self.assertEqual(result['messages'][2]['status'], 'completed')

    def test_failed_review_preserved_in_chair_context(self):
        result = self.run_discussion(fail={('agent0', 'review')})
        self.assertEqual(result['status'], 'partial')
        chair_prompt = next(prompt for _, phase, prompt in self.calls if phase == 'synthesis')
        self.assertIn('"status": "failed"', chair_prompt)
        self.assertTrue(result['text'])

    def test_chair_failure_preserves_completed_analysis(self):
        result = self.run_discussion(fail={('chair', 'synthesis')})
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(result['text'], '')
        self.assertEqual(sum(x['status'] == 'completed' for x in result['messages']), 6)

    def test_independent_runs_parallel_and_evidence_is_frozen(self):
        evidence_before = deepcopy(self.evidence)
        barrier = threading.Barrier(2)
        calls = []
        def invoke(agent, prompt):
            phase = prompt.split('讨论阶段：', 1)[1].split('\n', 1)[0]
            if phase == 'independent':
                barrier.wait(timeout=3)
                self.evidence['indicators'][0]['value'] = 999
            calls.append(prompt)
            return '独立结果'
        result = run_council(self.evidence, self.members[:2], self.chair, invoke, json.dumps, self.snapshots.append)
        self.assertEqual(result['status'], 'completed')
        self.assertEqual(result['evidence_sha256'], evidence_digest(evidence_before))
        self.assertTrue(all('"value": 2.4' in prompt for prompt in calls))
        self.assertTrue(all('"value": 999' not in prompt for prompt in calls))

    def test_rejects_duplicate_members(self):
        with self.assertRaises(ValueError):
            self.run_discussion(members=[self.members[0], self.members[0]])

    def test_digest_canonical_and_finite(self):
        self.assertEqual(evidence_digest({'a': 1, 'b': 2}), evidence_digest({'b': 2, 'a': 1}))
        with self.assertRaises(ValueError):
            evidence_digest({'invalid': float('nan')})


if __name__ == '__main__':
    unittest.main()
