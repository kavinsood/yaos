"""Control-plane tests use real child exits/files and a fake repair worker.

They neither launch nor impersonate Obsidian. Native integrity is verified by
its independent real-app suite; these checks verify dispatch and recovery.
"""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('release_supervisor', Path(__file__).with_name('obsidian-release-supervisor.py'))
S = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(S)
REAL_RUN = subprocess.run


class SupervisorTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.results = self.root / 'results'
        self.results.mkdir()
        self.root_patch = patch.object(S, 'ROOT', self.root)
        self.root_patch.start()
        self.apps_patch = patch.object(S, 'bench_apps', return_value=[])
        self.apps_patch.start()
        self.output = self.results / 'supervisor'
        self.plan = self.root / 'plan.json'

    def tearDown(self):
        self.apps_patch.stop()
        self.root_patch.stop()
        self.temporary.cleanup()

    def failed_stage(self):
        status = self.results / 'failed' / 'status'
        code = f"from pathlib import Path;p=Path({str(status)!r});p.parent.mkdir();p.write_text('exit 7');raise SystemExit(7)"
        return {'id': 'native-case', 'command': [sys.executable, '-c', code], 'statusFile': str(status)}

    def replacement(self):
        status = self.results / 'fresh' / 'status'
        code = f"from pathlib import Path;p=Path({str(status)!r});p.parent.mkdir();p.write_text('exit 0')"
        return {'id': 'native-case', 'command': [sys.executable, '-c', code], 'statusFile': str(status)}

    def decision_fixture(self, category='harness', processes=None):
        self.output.mkdir()
        failure = {'id': 'known-failure', 'freezeFile': 'frozen.json', 'stage': self.failed_stage()}
        S.atomic_json(self.output / 'frozen.json', {'processes': processes or []})
        classification = self.results / 'classification.json'
        S.atomic_json(classification, {'category': category, 'reason': 'Actual intentional subprocess exit', 'supportingEvidence': ['failed-command.json']})
        archive = self.root / 'archives' / 'fixture.tar'
        archive.parent.mkdir(exist_ok=True)
        archive.write_bytes(b'preserved failed native evidence')
        backup = self.results / 'backup-proof.json'
        S.atomic_json(backup, {'githubDigestVerified': True, 'archive': archive.name, 'bytes': archive.stat().st_size, 'sha256': S.digest(archive)})
        decision = {'schema': 1, 'failureId': failure['id'], 'action': 'retry',
                    'classificationFile': str(classification), 'backupProof': str(backup), 'replacement': self.replacement()}
        return failure, decision

    def test_real_failed_child_invokes_repair_and_only_fresh_replacement(self):
        stage = self.failed_stage()
        replacement = self.replacement()
        S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': [stage]})
        units, launches = {}, []
        supervisor = S.Supervisor(self.plan, self.output, poll=0.001)
        fake_worker = self.root / 'fake-worker.py'
        fake_worker.write_text('''import json,sys,hashlib
from pathlib import Path
turn=Path(sys.argv[1]);failure=json.loads((turn/'failure.json').read_text());replacement=json.loads(sys.argv[2]);classification=turn/'classification.json'
classification.write_text(json.dumps({'category':'harness','reason':'Controlled child exited7; fresh replacement verified','supportingEvidence':['failed subprocess exit7']}))
root=Path(sys.argv[3]);archive=root/'archives'/'fake-native-evidence.tar';archive.parent.mkdir(exist_ok=True);archive.write_bytes(b'preserved failed subprocess state');backup=turn/'backup-proof.json';backup.write_text(json.dumps({'githubDigestVerified':True,'archive':archive.name,'bytes':archive.stat().st_size,'sha256':hashlib.sha256(archive.read_bytes()).hexdigest()}))
(turn/'decision.json').write_text(json.dumps({'schema':1,'failureId':failure['id'],'action':'retry','classificationFile':str(classification),'backupProof':str(backup),'replacement':replacement}))
''')

        def dispatch(args, **kwargs):
            if args[0] == 'systemd-run':
                unit = args[args.index('--unit') + 1] + '.service'
                launches.append(unit)
                command = args[args.index('--') + 1:]
                if '--worker' in command:
                    command = [sys.executable, str(fake_worker), command[-1], json.dumps(replacement), str(self.root)]
                run = REAL_RUN(command, capture_output=True, text=True)
                units[unit] = {'LoadState': 'loaded', 'ActiveState': 'active' if run.returncode == 0 else 'failed',
                               'SubState': 'exited' if run.returncode == 0 else 'failed',
                               'Result': 'success' if run.returncode == 0 else 'exit-code', 'ExecMainStatus': str(run.returncode)}
                return subprocess.CompletedProcess(args, 0)
            if len(args) > 1 and args[1].endswith('freeze-active-bench.mjs'):
                S.atomic_json(args[2], {'names': [], 'processes': []})
                return subprocess.CompletedProcess(args, 0)
            return REAL_RUN(args, **kwargs)

        with patch.object(S, 'unit_info', side_effect=lambda unit: units.get(unit, {'LoadState': 'not-found'})), patch.object(S.subprocess, 'run', side_effect=dispatch):
            supervisor.run()
        supervisor.lock.close()
        self.assertEqual(supervisor.state['status'], 'completed')
        self.assertEqual(Path(stage['statusFile']).read_text(), 'exit 7')
        self.assertEqual(Path(replacement['statusFile']).read_text(), 'exit 0')
        self.assertEqual(len(launches), 3)  # failed native command, repair, fresh command
        records = [json.loads(line)['type'] for line in (self.output / 'journal.ndjson').read_text().splitlines()]
        self.assertIn('failure.frozen', records)
        self.assertIn('recovery.accepted', records)
        self.assertEqual(records[-1], 'pipeline.completed')

    def test_restart_adopts_inflight_unit_instead_of_dispatching_again(self):
        stage = {'id': 'case', 'existingUnit': 'yaos-existing.service', 'statusFile': str(self.results / 'case-status')}
        S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': [stage]})
        first = S.Supervisor(self.plan, self.output)
        first.launch(stage)
        first.lock.close()
        second = S.Supervisor(self.plan, self.output)
        info = {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'running', 'Result': 'success', 'ExecMainStatus': '0'}

        def finish(_):
            Path(stage['statusFile']).write_text('exit 0')
            info.update(ActiveState='inactive', SubState='dead')

        with patch.object(S, 'unit_info', return_value=info), patch.object(S.time, 'sleep', side_effect=finish), patch.object(S.subprocess, 'run') as run:
            second.run()
        second.lock.close()
        run.assert_not_called()
        self.assertEqual(len(second.state['completed']), 1)

    def test_restart_adopts_active_repair_worker_without_second_agent(self):
        stage, replacement = self.failed_stage(), self.replacement()
        S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': [stage]})
        first = S.Supervisor(self.plan, self.output)
        turn = self.output / 'existing-worker'
        turn.mkdir()
        classification = turn / 'classification.json'
        S.atomic_json(classification, {'category': 'harness', 'reason': 'Intentional test failure', 'supportingEvidence': ['failed command']})
        archive = self.root / 'archives' / 'worker-restart.tar'
        archive.parent.mkdir(exist_ok=True)
        archive.write_bytes(b'preserved failed evidence')
        backup = turn / 'backup-proof.json'
        S.atomic_json(backup, {'githubDigestVerified': True, 'archive': archive.name, 'bytes': archive.stat().st_size, 'sha256': S.digest(archive)})
        decision = turn / 'decision.json'
        S.atomic_json(decision, {'schema': 1, 'failureId': 'first-failure', 'action': 'retry',
                               'classificationFile': str(classification), 'backupProof': str(backup), 'replacement': replacement})
        S.atomic_json(self.output / 'frozen.json', {'processes': []})
        failure = {'id': 'first-failure', 'stage': stage, 'freezeFile': 'frozen.json', 'turns': 1,
                   'worker': {'unit': 'yaos-repair-existing.service', 'turn': str(turn), 'decision': str(decision), 'launched': True}}
        first.state['current'] = {'stage': stage, 'unit': 'yaos-failed.service', 'failure': failure}
        first.save('recovering')
        first.lock.close()
        second = S.Supervisor(self.plan, self.output)
        info = {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'running', 'Result': 'success', 'ExecMainStatus': '0'}
        with patch.object(S, 'unit_info', return_value=info), patch.object(S.time, 'sleep', side_effect=lambda _: info.update(SubState='exited')), patch.object(S.subprocess, 'run') as run:
            self.assertTrue(second.recover())
        second.lock.close()
        run.assert_not_called()
        self.assertIsNone(second.state['current'])
        self.assertEqual(second.state['attempts']['native-case'], 1)

    def test_global_lease_prevents_two_release_controllers(self):
        first = S.Supervisor(self.plan, self.output)
        try:
            with self.assertRaises(BlockingIOError):
                S.Supervisor(self.plan, self.results / 'other-supervisor')
        finally:
            first.lock.close()

    def test_unknown_cannot_retry_and_existing_failed_output_is_never_reused(self):
        failure, decision = self.decision_fixture(category='unknown')
        with self.assertRaisesRegex(ValueError, 'unclassified'):
            S.validate_decision(decision, failure, self.output)
        S.atomic_json(decision['classificationFile'], {'category': 'harness', 'reason': 'verified', 'supportingEvidence': ['actual log']})
        decision['replacement']['statusFile'] = failure['stage']['statusFile']
        with self.assertRaisesRegex(ValueError, 'fresh'):
            S.validate_decision(decision, failure, self.output)

    def test_frozen_failure_requires_matching_verified_archive_bytes(self):
        failure, decision = self.decision_fixture(processes=[123])
        archive = self.root / 'archives' / 'physical.tar'
        archive.parent.mkdir(exist_ok=True)
        archive.write_bytes(b'complete physical state')
        backup = self.results / 'backup.json'
        S.atomic_json(backup, {'githubDigestVerified': True, 'archive': archive.name, 'bytes': archive.stat().st_size, 'sha256': S.digest(archive)})
        decision['backupProof'] = str(backup)
        self.assertEqual(S.validate_decision(decision, failure, self.output)['action'], 'retry')
        archive.write_bytes(b'altered physical state')
        with self.assertRaisesRegex(ValueError, 'backup no longer matches'):
            S.validate_decision(decision, failure, self.output)

    def test_cold_native_failure_requires_backup_even_without_frozen_pids(self):
        failure, decision = self.decision_fixture()
        del decision['backupProof']
        with self.assertRaisesRegex(ValueError, 'verified private evidence backup'):
            S.validate_decision(decision, failure, self.output)

    def test_changed_completed_stage_runs_fresh_but_unaffected_pass_is_retained(self):
        old_stage = self.failed_stage()
        changed = self.replacement()
        unchanged = {'id': 'retained', 'command': [sys.executable, '-c', 'raise SystemExit(0)']}
        S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': [unchanged, changed]})
        supervisor = S.Supervisor(self.plan, self.output)
        supervisor.state['completed'] = [{'id': unchanged['id'], 'specHash': S.stamp(unchanged)},
                                        {'id': old_stage['id'], 'specHash': S.stamp(old_stage)}]
        supervisor.save('completed earlier inputs')
        old_unit = f"yaos-release-{S.stamp(str(self.output))[:8]}-g0-{old_stage['id']}-a0.service"
        units, dispatched = {old_unit: {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'exited', 'Result': 'success', 'ExecMainStatus': '0'}}, []

        def dispatch(args, **kwargs):
            self.assertEqual(args[0], 'systemd-run')
            dispatched.append(args[args.index('--') + 1:])
            child = REAL_RUN(dispatched[-1], capture_output=True)
            unit = args[args.index('--unit') + 1] + '.service'
            self.assertNotIn(unit, units, 'invalidated phase must get a fresh systemd unit too')
            units[unit] = {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'exited',
                           'Result': 'success', 'ExecMainStatus': str(child.returncode)}
            return subprocess.CompletedProcess(args, 0)

        with patch.object(S, 'unit_info', side_effect=lambda unit: units[unit]), patch.object(S.subprocess, 'run', side_effect=dispatch):
            supervisor.run()
        supervisor.lock.close()
        self.assertEqual(dispatched, [changed['command']])
        self.assertEqual(supervisor.state['completed'][0]['id'], 'retained')
        self.assertEqual(supervisor.state['invalidated'][0]['id'], old_stage['id'])
        self.assertEqual(Path(changed['statusFile']).read_text(), 'exit 0')

    def test_integrity_requires_native_fix_proof_and_new_product_clock(self):
        failure, decision = self.decision_fixture(category='integrity')
        with self.assertRaisesRegex(ValueError, 'fix commit'):
            S.validate_decision(decision, failure, self.output)
        classification = S.read_json(decision['classificationFile'])
        classification['correctionCommit'] = '1234567'
        S.atomic_json(decision['classificationFile'], classification)
        regression = self.results / 'native-regression.json'
        S.atomic_json(regression, {'passed': True, 'native': True, 'violations': 0})
        decision['nativeRegressionProof'] = str(regression)
        with self.assertRaisesRegex(ValueError, 'invalidate'):
            S.validate_decision(decision, failure, self.output)
        decision.update(restartPlan=True, releaseClockReset=True)
        self.assertEqual(S.validate_decision(decision, failure, self.output)['action'], 'retry')

    def test_incomplete_plan_cannot_report_pipeline_complete(self):
        S.atomic_json(self.plan, {'schema': 1, 'ready': False, 'stages': []})
        supervisor = S.Supervisor(self.plan, self.output)
        seen = []

        def complete(_):
            seen.append(supervisor.state['status'])
            S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': []})

        with patch.object(S.time, 'sleep', side_effect=complete):
            supervisor.run()
        supervisor.lock.close()
        self.assertEqual(seen, ['waiting for remaining plan stages'])


if __name__ == '__main__':
    unittest.main()
