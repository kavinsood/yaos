import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(file))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


C = load('plan_check', 'release-plan-check.py')
S = load('supervisor_with_plan_check', 'obsidian-release-supervisor.py')


class PlanChecks(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.run = self.root / 'run'
        self.run.mkdir()
        self.results = self.root / 'results'
        self.results.mkdir()
        self.plan_path = self.run / 'plan.json'

    def tearDown(self):
        self.temporary.cleanup()

    def script(self, name, source):
        file = self.run / name
        file.write_text(source)
        return file

    def stage(self, file, name='phase'):
        return {'id': name, 'command': ['/bin/bash', str(file)], 'statusFile': str(self.results / name / 'status')}

    def report(self, stages, strict=('phase',)):
        plan = {'schema': 1, 'ready': True, 'stages': stages}
        self.plan_path.write_text(json.dumps(plan))
        return C.check_plan(plan, self.plan_path, strict, self.root, self.root)

    def test_resolves_assignments_and_rejects_real_self_resume_without_execution(self):
        file = self.script('bad.sh', f'''#!/bin/bash
root={self.root}
out="${{root}}/results/fresh"
touch "$root/APP_WAS_STARTED"
printf x --out "$out/checkpoints" --resume-from "${{out}}/checkpoints"
''')
        report = self.report([self.stage(file)])
        self.assertFalse(report['passed'])
        self.assertTrue(any('output equals resume source' in e['reason'] for e in report['errors']))
        self.assertFalse((self.root / 'APP_WAS_STARTED').exists())

    def test_stale_waitpass_fails_but_ordered_prior_output_or_passed_status_satisfies(self):
        producer = self.script('producer.sh', 'true\n')
        consumer = self.script('consumer.sh', f'waitpass "{self.results}/producer"\n')
        first = self.stage(producer, 'producer')
        second = self.stage(consumer)
        bad = self.report([second, first])
        self.assertTrue(any('unsatisfied prerequisite' in row['reason'] for row in bad['errors']))
        self.assertTrue(self.report([first, second])['passed'])
        status = self.results / 'producer/status'
        status.parent.mkdir()
        status.write_text('exit 0')
        self.assertTrue(self.report([second, first])['passed'])
        status.write_text('exit 1')
        self.assertFalse(self.report([second, first])['passed'])

    def test_bash_and_referenced_python_syntax_checked_without_invoking_backend(self):
        backend = self.script('backend.py', 'raise AssertionError("this must never execute")\n')
        wrapper = self.script('wrapper.sh', f'python3 "{backend}"\n')
        self.assertTrue(self.report([self.stage(wrapper)])['passed'])
        backend.write_text('def broken(:\n')
        report = self.report([self.stage(wrapper)])
        self.assertTrue(any('Python syntax' in row['reason'] for row in report['errors']))
        child = self.script('bad-child.sh', 'if then\n')
        wrapper.write_text(f'bash "{child}"\n')
        report = self.report([self.stage(wrapper)])
        self.assertTrue(any('Bash syntax' in row['reason'] for row in report['errors']))

    def test_unknown_dynamic_paths_are_audit_only_until_hash_bound_contract_resolves_them(self):
        file = self.script('dynamic.sh', f'root={self.root}\nout="$root/results/fresh"\nprintf x --out "$out/$label" --resume-from "$root/results/old/$label"\n')
        stage = self.stage(file)
        report = self.report([stage], strict=())
        self.assertEqual(report['status'], 'audit-only')
        self.assertNotIn('phase', report['verifiedStages'])
        self.assertFalse(self.report([stage])['passed'])
        stage['preflight'] = {'schema': 1, 'scripts': {str(file): C.sha(file)}, 'variables': {'label': ['one', 'two']}}
        self.assertTrue(self.report([stage])['passed'])
        stage['preflight']['variables']['out'] = str(self.results / 'different')
        self.assertFalse(self.report([stage])['passed'])

    def test_dynamic_script_reference_cannot_hide_behind_missing_suffix(self):
        file = self.script('dynamic-reference.sh', 'bash "$generated_script"\n')
        report = self.report([self.stage(file)])
        self.assertFalse(report['passed'])
        self.assertTrue(any('unresolved path' in row['reason'] for row in report['unsupported']))

    def test_contract_cannot_hide_a_literal_loop_configuration(self):
        file = self.script('loop.sh', 'for version in 1.14.5 1.15.0; do\nprintf x --out "/tmp/$version"\ndone\n')
        stage = self.stage(file)
        stage['preflight'] = {'schema': 1, 'scripts': {str(file): C.sha(file)}, 'variables': {'version': ['1.14.5']}}
        report = self.report([stage])
        self.assertFalse(report['passed'])
        self.assertTrue(any('contradicts finite source domain' in row['reason'] for row in report['errors']))

    def test_generated_output_cannot_target_an_owner_directory(self):
        file = self.script('outside.sh', 'printf x --out "/tmp/unrelated-owner-profile"\n')
        report = self.report([self.stage(file)])
        self.assertFalse(report['passed'])
        self.assertTrue(any('outside bench' in row['reason'] for row in report['errors']))

    def test_safe_backend_assertions_are_checked_not_executed(self):
        file = self.script('backend.py', 'raise AssertionError("never run a backend as a verifier")\n')
        status = self.results / 'backend-ready.json'
        status.write_text(json.dumps({'ready': False}))
        stage = {'id': 'phase', 'command': ['python3', str(file)], 'preflight': {'schema': 1, 'scripts': {str(file): C.sha(file)},
                 'assertions': [{'kind': 'jsonEquals', 'path': str(status), 'keys': ['ready'], 'value': True}]}}
        self.assertFalse(self.report([stage])['passed'])
        status.write_text(json.dumps({'ready': True}))
        self.assertTrue(self.report([stage])['passed'])

    def test_exact_plan_and_script_receipt_rejected_after_mutation(self):
        file = self.script('good.sh', 'true\n')
        stage = self.stage(file)
        receipt = self.report([stage])
        plan = json.loads(self.plan_path.read_text())
        C.verify_receipt(receipt, plan, self.plan_path, {'phase'})
        file.write_text('false\n')
        with self.assertRaisesRegex(ValueError, 'script changed'):
            C.verify_receipt(receipt, plan, self.plan_path, {'phase'})
        file.write_text('true\n')
        plan['stages'][0]['statusFile'] = str(self.results / 'other/status')
        with self.assertRaisesRegex(ValueError, 'exact plan'):
            C.verify_receipt(receipt, plan, self.plan_path, {'phase'})

    def test_supervisor_requires_receipt_and_rechecks_declared_candidate(self):
        file = self.script('good.sh', 'true\n')
        stage = self.stage(file)
        receipt = self.report([stage])
        path = self.results / 'verification.json'
        path.write_text(json.dumps(receipt))
        decision = {'replacement': stage}
        failure = {'stage': {'id': 'phase'}}
        with patch.object(S, 'ROOT', self.root), patch.object(S, 'REPO', self.root):
            with self.assertRaisesRegex(ValueError, 'verifier receipt'):
                S.verify_recovery_plan(decision, failure, self.plan_path)
            decision['planVerification'] = str(path)
            S.verify_recovery_plan(decision, failure, self.plan_path)
            file.write_text(f'out={self.results}/bad\nprintf x --out "$out" --resume-from "$out"\n')
            with self.assertRaisesRegex(ValueError, 'script changed'):
                S.verify_recovery_plan(decision, failure, self.plan_path)

    def test_supervisor_blocks_bad_generated_wrapper_before_dispatch(self):
        file = self.script('self-resume.sh', f'out={self.results}/new\nprintf x --out "$out" --resume-from "$out"\n')
        stage = self.stage(file)
        self.report([stage])
        with patch.object(S, 'ROOT', self.root), patch.object(S, 'REPO', self.root):
            supervisor = S.Supervisor(self.plan_path, self.results / 'controller')
            try:
                with self.assertRaisesRegex(ValueError, 'operational plan preflight'):
                    supervisor.launch(stage)
                self.assertEqual(supervisor.state['current']['failureTrigger']['kind'], 'operational-preflight-failed')
            finally:
                supervisor.lock.close()

    def test_cli_outputs_machine_json_and_fresh_receipt(self):
        file = self.script('cli.sh', 'true\n')
        self.report([self.stage(file)])
        receipt = self.results / 'cli-receipt.json'
        args = [sys.executable, str(Path(C.__file__)), '--plan', str(self.plan_path), '--mode', 'strict', '--bench-root', str(self.root), '--write-receipt', str(receipt)]
        result = subprocess.run(args, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(json.loads(result.stdout)['passed'])
        self.assertEqual(json.loads(receipt.read_text())['planSha256'], C.sha(self.plan_path))
        self.assertNotEqual(subprocess.run(args, text=True, capture_output=True).returncode, 0)


if __name__ == '__main__':
    unittest.main()
