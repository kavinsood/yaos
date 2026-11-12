"""Control-plane tests use real child exits/files and a fake repair worker.

They neither launch nor impersonate Obsidian. Native integrity is verified by
its independent real-app suite; these checks verify dispatch and recovery.
"""
import importlib.util
import json
import os
import signal
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('release_supervisor', Path(__file__).with_name('obsidian-release-supervisor.py'))
S = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(S)
REAL_RUN = subprocess.run
REAL_QUIESCE = S.quiesce_unit
REAL_REQUIREMENTS = S.bench_requirement_failure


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
        self.requirements_patch = patch.object(S, 'bench_requirement_failure', return_value=None)
        self.requirements_patch.start()
        self.quiesce_patch = patch.object(S, 'quiesce_unit', side_effect=self.fake_quiesce)
        self.quiesce = self.quiesce_patch.start()
        self.verifier_patch = patch.object(S, 'verify_recovery_plan', side_effect=self.fake_verify_plan)
        self.verifier_patch.start()
        self.checker_patch = patch.object(S, 'checker_module', return_value=SimpleNamespace(check_plan=lambda *args, **kwargs: {'status': 'verified', 'errors': [], 'unsupported': [], 'strictStages': [], 'scripts': {}}))
        self.checker_patch.start()
        self.output = self.results / 'supervisor'
        self.plan = self.root / 'plan.json'

    def fake_verify_plan(self, decision, failure, plan_path):
        plan = S.read_json(plan_path)
        for index, stage in enumerate(plan['stages']):
            if stage['id'] == decision['replacement']['id']:
                plan['stages'][index] = decision['replacement']
        return plan, {'strictStages': [decision['replacement']['id']]}

    def fake_quiesce(self, unit, path):
        S.atomic_json(path, {'unit': unit, 'quiesced': True, 'before': [], 'after': []})
        return str(path)

    def tearDown(self):
        self.checker_patch.stop()
        self.verifier_patch.stop()
        self.quiesce_patch.stop()
        self.requirements_patch.stop()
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

    def test_active_unit_explicit_failed_child_manifest_is_failure(self):
        stage = self.failed_stage()
        status = Path(stage['statusFile'])
        status.parent.mkdir()
        status.write_text('running mixed validation')
        manifest = status.parent / 'mixed-validation/summary.json'
        S.atomic_json(manifest, {'status': 'failed', 'actualRandomMs': 0, 'cases': []})
        info = {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'running', 'Result': 'success'}
        self.assertEqual(S.outcome(info, stage), 'failed')
        failure = S.structured_failure(stage)
        self.assertEqual(failure['file'], str(manifest))
        self.assertEqual(failure['sha256'], S.digest(manifest))
        S.atomic_json(manifest, {'status': 'running', 'cases': []})
        self.assertEqual(S.outcome(info, stage), 'running')
        # Explicit custom producers use the same contract, not stderr matching.
        custom = status.parent / 'custom.json'
        S.atomic_json(custom, {'status': 'failed'})
        stage['failureFiles'] = [str(custom)]
        self.assertEqual(S.outcome(info, stage), 'failed')

    def test_parked_failed_child_is_quiesced_before_recovery_worker(self):
        stage, replacement = self.failed_stage(), self.replacement()
        S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': [stage]})
        supervisor = S.Supervisor(self.plan, self.output)
        supervisor.state['current'] = {'stage': stage, 'unit': 'yaos-parked.service', 'startedAt': 'fixture'}
        status = Path(stage['statusFile'])
        status.parent.mkdir()
        status.write_text('running mixed validation')
        S.atomic_json(status.parent / 'mixed-validation/summary.json', {'status': 'failed'})
        order = []
        units = {'yaos-parked.service': {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'running', 'Result': 'success'}}

        def quiesce(unit, path):
            order.append('quiesce-' + unit)
            return self.fake_quiesce(unit, path)

        def dispatch(args, **kwargs):
            if args[0] != 'systemd-run':
                if len(args) > 1 and args[1].endswith('freeze-active-bench.mjs'):
                    order.append('native-freeze')
                    S.atomic_json(args[2], {'processes': []})
                    return subprocess.CompletedProcess(args, 0)
                return REAL_RUN(args, **kwargs)
            unit = args[args.index('--unit') + 1] + '.service'
            command = args[args.index('--') + 1:]
            if '--worker' in command:
                order.append('worker')
                turn = Path(command[-1])
                failure = S.read_json(turn / 'failure.json')
                classification = turn / 'classification.json'
                S.atomic_json(classification, {'category': 'harness', 'reason': 'Explicit child failed verdict', 'supportingEvidence': ['mixed-validation/summary.json']})
                archive = self.root / 'archives' / 'parked.tar'
                archive.parent.mkdir()
                archive.write_bytes(b'full failed phase evidence')
                backup = turn / 'backup-proof.json'
                S.atomic_json(backup, {'githubDigestVerified': True, 'archive': archive.name, 'bytes': archive.stat().st_size, 'sha256': S.digest(archive)})
                S.atomic_json(turn / 'decision.json', {'schema': 1, 'failureId': failure['id'], 'action': 'retry', 'classificationFile': str(classification), 'backupProof': str(backup), 'replacement': replacement})
                result = 0
            else:
                result = REAL_RUN(command, capture_output=True).returncode
            units[unit] = {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'exited', 'Result': 'success', 'ExecMainStatus': str(result)}
            return subprocess.CompletedProcess(args, 0)

        with patch.object(S, 'unit_info', side_effect=lambda unit: units.get(unit, {'LoadState': 'not-found'})), patch.object(S, 'quiesce_unit', side_effect=quiesce), patch.object(S.subprocess, 'run', side_effect=dispatch):
            supervisor.run()
        supervisor.lock.close()
        self.assertEqual(order[:3], ['quiesce-yaos-parked.service', 'native-freeze', 'worker'])
        self.assertEqual(supervisor.state['completed'][0]['id'], stage['id'])
        failure_event = next(json.loads(line) for line in (self.output / 'journal.ndjson').read_text().splitlines() if json.loads(line)['type'] == 'phase.failed')
        self.assertEqual(failure_event['data']['trigger']['kind'], 'child-failed-status')

    def test_quiescence_stops_real_child_without_killing_it(self):
        child = subprocess.Popen([sys.executable, '-c', 'import sys;sys.stdin.read()'], stdin=subprocess.PIPE)
        info = {'LoadState': 'loaded', 'ActiveState': 'active', 'SubState': 'running', 'InvocationID': 'test-unit-lifetime', 'ControlGroup': '/fixture'}
        capture = self.results / 'quiesced.json'

        def stop(args, **kwargs):
            self.assertIn('--kill-whom=all', args)
            self.assertIn('--signal=SIGSTOP', args)
            already_stopped = S.process_identity(child.pid)['state'] == 'T'
            os.kill(child.pid, signal.SIGSTOP)
            if not already_stopped:
                os.waitpid(child.pid, os.WUNTRACED)
            return subprocess.CompletedProcess(args, 0)

        try:
            with patch.object(S, 'unit_info', return_value=info), patch.object(S, 'unit_processes', side_effect=lambda _: [S.process_identity(child.pid)]), patch.object(S.subprocess, 'run', side_effect=stop):
                REAL_QUIESCE('yaos-control-plane-test.service', capture)
                self.assertEqual(S.process_identity(child.pid)['state'], 'T')
                # A restart re-verifies the same lifetime without overwriting the
                # original process-capture receipt or starting another worker.
                first = capture.read_bytes()
                second = REAL_QUIESCE('yaos-control-plane-test.service', capture)
                self.assertNotEqual(second, str(capture))
                self.assertEqual(capture.read_bytes(), first)
            self.assertTrue(S.read_json(capture)['quiesced'])
        finally:
            os.kill(child.pid, signal.SIGKILL)
            child.wait()
            child.stdin.close()

    def test_missing_inhibitor_blocks_dispatch_before_any_phase_command(self):
        stage = self.replacement()
        S.atomic_json(self.plan, {'schema': 1, 'ready': True, 'stages': [stage]})
        supervisor = S.Supervisor(self.plan, self.output)
        with patch.object(S, 'bench_requirement_failure', return_value={'kind': 'bench-inhibitor-missing'}), patch.object(S.subprocess, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'bench-inhibitor-missing'):
                supervisor.launch(stage)
        supervisor.lock.close()
        run.assert_not_called()
        self.assertEqual(supervisor.state['current']['failureTrigger']['kind'], 'bench-inhibitor-missing')

    def test_inhibitor_guard_checks_uid_scope_mode_and_query_failure(self):
        row = {'who': 'YAOS-bench', 'uid': os.getuid(), 'pid': 1, 'mode': 'block', 'what': 'sleep:idle:handle-lid-switch'}
        def result(rows):
            return subprocess.CompletedProcess([], 0, stdout=json.dumps(rows))
        with patch.object(S.subprocess, 'run', return_value=result([row])):
            self.assertIsNone(REAL_REQUIREMENTS())
        for changed in [{'uid': os.getuid() + 1}, {'what': 'sleep'}, {'mode': 'delay'}, {'pid': 0}]:
            with patch.object(S.subprocess, 'run', return_value=result([{**row, **changed}])):
                self.assertEqual(REAL_REQUIREMENTS()['kind'], 'bench-inhibitor-missing')
        with patch.object(S.subprocess, 'run', side_effect=subprocess.TimeoutExpired('systemd-inhibit', 5)):
            self.assertEqual(REAL_REQUIREMENTS()['kind'], 'bench-inhibitor-query-unavailable')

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


class CompletedClockTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.patch = patch.object(S, 'ROOT', self.root)
        self.patch.start()
        self.stage = {'id': 'release-soak', 'command': ['/bin/true'],
                      'statusFile': str(self.root / 'results/release/status')}
        self.summary = self.root / 'results/release/soak/summary.json'
        self.report = {'status': 'passed', 'qualifies24h': True, 'validation': False,
                       'actualRandomMs': 86_400_001, 'buildSha256': 'exact-build', 'harnessTree': 'exact-harness'}
        S.atomic_json(self.summary, self.report)
        self.campaign = self.root / 'run/campaign.json'
        S.atomic_json(self.campaign, {'buildSha256': 'exact-build'})
        self.plan = {'schema': 1, 'campaign': str(self.campaign), 'stages': [self.stage]}
        self.clock = S.completed_clock(self.plan, [{'id': 'release-soak'}])

    def tearDown(self):
        self.patch.stop()
        self.temporary.cleanup()

    def test_downstream_metadata_repair_retains_clock_but_new_wrapper_is_rejected(self):
        failure = {'completedClock': self.clock}
        S.protect_completed_clock(failure, self.plan, 'harness', 'exact-harness')
        changed = {**self.plan, 'stages': [{**self.stage, 'command': ['/bin/false']}]}
        with self.assertRaisesRegex(ValueError, 'must be retained'):
            S.protect_completed_clock(failure, changed, 'harness', 'exact-harness')
        # A genuine integrity correction, new product or changed harness cannot inherit old time.
        S.protect_completed_clock(failure, changed, 'integrity', 'exact-harness')
        S.protect_completed_clock(failure, changed, 'harness', 'changed-harness')
        S.atomic_json(self.campaign, {'buildSha256': 'changed-build'})
        S.protect_completed_clock(failure, changed, 'harness', 'exact-harness')

    def test_completed_evidence_cannot_be_rewritten_to_justify_discarding_it(self):
        S.atomic_json(self.summary, {**self.report, 'actualRandomMs': 1})
        with self.assertRaisesRegex(ValueError, 'evidence changed'):
            S.protect_completed_clock({'completedClock': self.clock}, self.plan, 'harness', 'exact-harness')

    def test_failed_partial_validation_or_unrecorded_clocks_are_not_protected(self):
        self.assertIsNone(S.completed_clock(self.plan, []))
        for delta in [{'status': 'failed'}, {'actualRandomMs': 1000}, {'validation': True}, {'clockResetRequired': True}]:
            S.atomic_json(self.summary, {**self.report, **delta})
            with self.assertRaisesRegex(ValueError, 'qualifying clock'):
                S.completed_clock(self.plan, [{'id': 'release-soak'}])


if __name__ == '__main__':
    unittest.main()
