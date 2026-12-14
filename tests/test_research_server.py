import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.request import Request, urlopen
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import research_server as server
from research_council import evidence_digest


class ResearchServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f'http://127.0.0.1:{cls.http.server_port}'

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()

    def test_private_files_not_served(self):
        for path in ('/data/research-private/agents.json', '/tools/research_server.py',
                     '/src/../data/research-private/agents.json', '/.git/config'):
            with self.assertRaises(HTTPError) as cm:
                urlopen(self.base + path)
            self.assertEqual(cm.exception.code, 404)
            cm.exception.close()

    def test_cross_origin_and_rebinding_blocked(self):
        for headers in ({'Origin': 'https://evil.invalid'}, {'Host': 'evil.invalid'},
                        {'Sec-Fetch-Site': 'cross-site'}):
            with self.assertRaises(HTTPError) as cm:
                urlopen(Request(self.base + '/api/agents', headers=headers))
            self.assertEqual(cm.exception.code, 400)
            cm.exception.close()

    def test_agent_config_rejects_credentials_and_insecure_remote(self):
        base = {'id': 'test', 'name': 'Test', 'type': 'openai-compatible', 'model': 'test', 'api_key_env': 'TEST_KEY'}
        for url in ('https://user:password@example.com/v1', 'http://example.com/v1',
                    'https://example.com/v1?key=secret', 'file:///tmp'):
            with self.assertRaises(ValueError):
                server.validate_agent({**base, 'base_url': url})
        self.assertEqual(server.validate_agent({**base, 'base_url': 'http://127.0.0.1:1234/v1/'})['base_url'],
                         'http://127.0.0.1:1234/v1')
        with self.assertRaises(ValueError):
            server.validate_agent({**base, 'base_url': 'https://example.com/v1', 'reasoning_effort': 'medium'})

    def test_prompt_uses_saved_evidence_and_omits_raw_history(self):
        evidence = {'question': '测试', 'indicators': [{'id': 'T5YIFR', 'value': 2.4, 'history': ['DO_NOT_INCLUDE']}]}
        prompt = server.make_prompt(evidence)
        self.assertIn('T5YIFR', prompt)
        self.assertIn('2.4', prompt)
        self.assertNotIn('DO_NOT_INCLUDE', prompt)
        self.assertIn('OLS', prompt)

    def test_job_failure_does_not_leak_unexpected_exception(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(server, 'PRIVATE', Path(directory)), \
             patch.object(server, 'run_codex', side_effect=OSError('SECRET_KEY_VALUE')):
            server.JOBS['test'] = {'status': 'queued'}
            server.execute_job('test', {'id': 'codex'}, {'indicators': []})
            self.assertEqual(server.JOBS['test']['status'], 'failed')
            self.assertNotIn('SECRET_KEY_VALUE', json.dumps(server.JOBS['test']))
            del server.JOBS['test']

    def test_rejects_nonfinite_json(self):
        with self.assertRaises(ValueError):
            server.dumps({'bad': float('nan')})

    def test_codex_model_profile_and_explicit_reasoning(self):
        profile = server.validate_agent({'id': 'council-one', 'name': '模型一', 'type': 'codex',
                                         'model': 'gpt-6-luna', 'reasoning_effort': 'medium'})
        self.assertEqual(profile['base_url'], '')
        self.assertEqual(profile['api_key_env'], '')
        captured = []
        class FakeProcess:
            returncode = 0
            def __init__(self, command, **kwargs):
                captured.append(command)
                Path(command[command.index('--output-last-message') + 1]).write_text('模型结果', encoding='utf-8')
            def communicate(self, *args, **kwargs):
                return '', ''
        with patch.object(server, 'codex_command', return_value=['codex.exe']), patch.object(server.subprocess, 'Popen', FakeProcess):
            self.assertEqual(server.run_codex('资料', 'gpt-6-luna', 'medium'), '模型结果')
        self.assertIn('model_reasoning_effort="medium"', captured[0])
        self.assertEqual(captured[0][captured[0].index('--model') + 1], 'gpt-6-luna')

    def test_model_cache_returns_only_visible_candidates_unverified(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(server.os.environ, {'CODEX_HOME': directory}):
            Path(directory, 'models_cache.json').write_text(json.dumps({'models': [
                {'slug': 'one', 'display_name': 'One', 'visibility': 'list'},
                {'slug': 'hidden', 'visibility': 'hide'}]}), encoding='utf-8')
            models = server.codex_models()
            self.assertEqual([x['id'] for x in models], ['one'])
            self.assertFalse(models[0]['verified'])

    def test_restart_marks_interrupted_without_replay(self):
        job_id = 'e' * 32
        with tempfile.TemporaryDirectory() as directory, patch.object(server, 'PRIVATE', Path(directory)), patch.object(server, 'invoke_agent') as invoke:
            path = Path(directory) / 'runs' / (job_id + '.json')
            server.save_json(path, {'job_id': job_id, 'kind': 'council', 'status': 'running', 'phase': 'review',
                                    'messages': [{'status': 'completed', 'text': '已完成意见'}, {'status': 'running', 'text': ''}]})
            restored = server.get_job(job_id)
            self.assertEqual(restored['status'], 'partial')
            self.assertTrue(restored['interrupted'])
            self.assertEqual(restored['interrupted_phase'], 'review')
            self.assertEqual(restored['messages'][1]['status'], 'failed')
            self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['status'], 'partial')
            invoke.assert_not_called()

    def test_council_validation_rejects_duplicate_ids_and_bad_roles(self):
        for members in ([{'agent_id': 'codex', 'role': '审阅'}] * 2,
                        [{'agent_id': 'codex', 'role': ''}, {'agent_id': 'other', 'role': '审阅'}]):
            with self.assertRaises(ValueError):
                server.validate_council({'members': members, 'chair_agent_id': 'codex'})

    def test_council_http_lifecycle_export_and_evidence_integrity(self):
        evidence_id = 'f' * 32
        evidence = {'evidence_id': evidence_id, 'question': '讨论验证', 'indicators': []}
        class ImmediatePool:
            def submit(self, function, *args):
                function(*args)
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(server, 'PRIVATE', Path(directory) / 'private'), \
             patch.object(server, 'EXPORTS', Path(directory) / 'exports'), \
             patch.object(server, 'configured_agents', return_value=[{'id': 'second', 'type': 'codex', 'model': 'model2'}]), \
             patch.object(server, 'POOL', ImmediatePool()), \
             patch.object(server, 'invoke_agent', return_value='证据回答 [T5YIFR]'):
            server.save_json(server.evidence_path(evidence_id), evidence)
            payload = {'evidence_id': evidence_id, 'members': [{'agent_id': 'codex', 'role': '机制'},
                                                               {'agent_id': 'second', 'role': '统计'}], 'chair_agent_id': 'codex'}
            request = Request(self.base + '/api/council', data=json.dumps(payload).encode(), headers={'Content-Type': 'application/json'})
            with urlopen(request) as response:
                self.assertEqual(response.status, 202)
                job_id = json.load(response)['job_id']
            try:
                with urlopen(self.base + '/api/jobs/' + job_id) as response:
                    job = json.load(response)
                self.assertEqual(job['status'], 'completed')
                self.assertEqual(len(job['messages']), 5)
                self.assertEqual(job['evidence_sha256'], evidence_digest(evidence))
                request = Request(self.base + '/api/export', data=json.dumps({'job_id': job_id, 'format': 'council-json'}).encode(),
                                  headers={'Content-Type': 'application/json'})
                with urlopen(request) as response:
                    exported = json.load(response)
                bundle = json.loads(Path(exported['path']).read_text(encoding='utf-8'))
                self.assertEqual(bundle['evidence_snapshot'], evidence)
                self.assertEqual(len(bundle['messages']), 5)
                server.save_json(server.evidence_path(evidence_id), {**evidence, 'question': 'changed'})
                with self.assertRaises(ValueError):
                    server.council_export(job_id)
            finally:
                server.JOBS.pop(job_id, None)

    def test_saved_evidence_and_job_restore_by_id(self):
        evidence_id, job_id = 'a' * 32, 'b' * 32
        with tempfile.TemporaryDirectory() as directory, patch.object(server, 'PRIVATE', Path(directory)):
            server.save_json(server.evidence_path(evidence_id), {'evidence_id': evidence_id, 'question': '恢复验证'})
            server.save_json(Path(directory) / 'runs' / (job_id + '.json'), {'status': 'completed', 'text': '恢复完成'})
            with urlopen(self.base + '/api/evidence/' + evidence_id) as response:
                self.assertEqual(json.load(response)['question'], '恢复验证')
            with urlopen(self.base + '/api/jobs/' + job_id) as response:
                self.assertEqual(json.load(response)['text'], '恢复完成')

    def test_evidence_restore_checks_expected_council_hash(self):
        evidence_id = 'd' * 32
        evidence = {'evidence_id': evidence_id, 'question': '相同证据验证'}
        with tempfile.TemporaryDirectory() as directory, patch.object(server, 'PRIVATE', Path(directory)):
            server.save_json(server.evidence_path(evidence_id), evidence)
            digest = evidence_digest(evidence)
            route = self.base + '/api/evidence/' + evidence_id
            with urlopen(route + '?sha256=' + digest) as response:
                self.assertEqual(json.load(response), evidence)
            for query in ('?sha256=invalid', '?sha256=', '?sha256=' + digest + '&sha256=' + digest):
                with self.assertRaises(HTTPError) as cm:
                    urlopen(route + query)
                self.assertEqual(cm.exception.code, 400)
                cm.exception.close()
            server.save_json(server.evidence_path(evidence_id), {**evidence, 'question': '磁盘已替换'})
            with self.assertRaises(HTTPError) as cm:
                urlopen(route + '?sha256=' + digest)
            self.assertEqual(cm.exception.code, 400)
            cm.exception.close()

    def test_compatible_protocol_on_local_mock(self):
        received = []
        class MockAPI(server.BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass
            def do_POST(self):
                received.append((self.path, json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
                body = json.dumps({'choices': [{'message': {'content': '本地协议测试通过'}}]}).encode()
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        mock = server.ThreadingHTTPServer(('127.0.0.1', 0), MockAPI)
        thread = threading.Thread(target=mock.serve_forever, daemon=True)
        thread.start()
        try:
            text = server.run_compatible({'base_url': f'http://127.0.0.1:{mock.server_port}/v1',
                                          'model': 'test-model', 'api_key_env': ''}, '证据')
            self.assertEqual(text, '本地协议测试通过')
            self.assertEqual(received[0][0], '/v1/chat/completions')
            self.assertEqual(received[0][1]['messages'][0]['content'], '证据')
        finally:
            mock.shutdown()
            mock.server_close()

    def test_export_writes_selected_evidence_to_local_file(self):
        evidence_id = 'c' * 32
        with tempfile.TemporaryDirectory() as directory, \
             patch.object(server, 'PRIVATE', Path(directory) / 'private'), \
             patch.object(server, 'EXPORTS', Path(directory) / 'exports'):
            server.save_json(server.evidence_path(evidence_id), {'evidence_id': evidence_id, 'question': '导出验证'})
            request = Request(self.base + '/api/export', data=json.dumps({'evidence_id': evidence_id, 'format': 'json'}).encode(),
                              headers={'Content-Type': 'application/json'})
            with urlopen(request) as response:
                result = json.load(response)
            self.assertEqual(json.loads(Path(result['path']).read_text(encoding='utf-8'))['question'], '导出验证')


if __name__ == '__main__':
    unittest.main()
