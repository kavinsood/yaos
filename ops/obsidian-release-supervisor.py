#!/usr/bin/env python3
"""Keep one native release phase running; preserve failures and invoke recovery.

The agent supplies a classified, evidenced decision. This process never retries
native failures merely because their stderr resembles a known error.
"""
import argparse
import datetime
import fcntl
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time

ROOT = Path.home() / 'yaos-bench'
REPO = Path(__file__).resolve().parents[1]
NODE = ROOT / 'tools/node-v24.22.2-linux-x64/bin/node'


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def stamp(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def atomic_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    temporary = path.with_name(path.name + '.new')
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, 'w') as stream:
        json.dump(value, stream, indent=2)
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)
    descriptor = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def read_json(path):
    return json.loads(Path(path).read_text())


def isolated(path, directory='results'):
    value = Path(path).resolve()
    if not value.is_relative_to((ROOT / directory).resolve()):
        raise ValueError(f'path must be inside bench {directory}: {value}')
    return value


def validate_plan(plan):
    if plan.get('schema') != 1 or not isinstance(plan.get('stages'), list):
        raise ValueError('unsupported release plan')
    identifiers = []
    for stage in plan['stages']:
        if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,90}', stage.get('id', '')):
            raise ValueError('invalid stage id')
        identifiers.append(stage['id'])
        if bool(stage.get('existingUnit')) == bool(stage.get('command')):
            raise ValueError('stage needs exactly one existingUnit or command')
        if stage.get('command'):
            if not isinstance(stage['command'], list) or not all(isinstance(v, str) and v for v in stage['command']):
                raise ValueError('command must be a nonempty argument array')
        if stage.get('existingUnit') and not re.fullmatch(r'yaos-[a-z0-9-]+\.service', stage['existingUnit']):
            raise ValueError('only named YAOS units can be adopted')
        if stage.get('statusFile'):
            isolated(stage['statusFile'])
        if not isinstance(stage.get('failureFiles', []), list):
            raise ValueError('failureFiles must be explicit JSON paths')
        for file in stage.get('failureFiles', []):
            isolated(file)
    if len(identifiers) != len(set(identifiers)):
        raise ValueError('duplicate stage ids')
    return plan


def unit_info(unit):
    result = subprocess.run(['systemctl', '--user', 'show', unit, '-p', 'LoadState', '-p', 'ActiveState',
                             '-p', 'SubState', '-p', 'Result', '-p', 'ExecMainStatus', '-p', 'InvocationID', '-p', 'ControlGroup', '-p', 'MainPID'],
                            text=True, capture_output=True, check=False)
    return dict(line.split('=', 1) for line in result.stdout.splitlines() if '=' in line)


def structured_failure(stage):
    """Read explicit producer verdicts, not stderr text or a liveness guess."""
    if stage.get('statusFile'):
        file = isolated(stage['statusFile'])
        if file.is_file():
            value = file.read_text().strip()
            if re.fullmatch(r'exit [1-9][0-9]*', value):
                return {'kind': 'phase-exit-status', 'file': str(file), 'value': value, 'sha256': digest(file)}
    files = list(stage.get('failureFiles', []))
    if stage.get('statusFile'):
        base = isolated(stage['statusFile']).parent
        files += [str(base / 'mixed-validation/summary.json'), str(base / 'soak/summary.json')]
    for value in dict.fromkeys(files):
        file = isolated(value)
        if not file.is_file():
            continue
        try:
            raw = file.read_bytes()
            report = json.loads(raw)
        except (json.JSONDecodeError, UnicodeDecodeError):
            # Producers can briefly truncate before rewriting. A partial read is
            # not a failure verdict; retry the next poll.
            continue
        if isinstance(report, dict) and report.get('status') == 'failed':
            return {'kind': 'child-failed-status', 'file': str(file), 'value': 'failed',
                    'sha256': hashlib.sha256(raw).hexdigest(), 'bytes': len(raw)}
    return None


def bench_requirement_failure():
    try:
        result = subprocess.run(['systemd-inhibit', '--list', '--json=short'], capture_output=True, text=True, check=False, timeout=5)
    except (OSError, subprocess.TimeoutExpired) as error:
        return {'kind': 'bench-inhibitor-query-unavailable', 'error': str(error)}
    try:
        rows = json.loads(result.stdout)
    except json.JSONDecodeError:
        rows = []
    if not isinstance(rows, list):
        rows = []
    if result.returncode == 0 and any(isinstance(row, dict) and row.get('who') == 'YAOS-bench' and row.get('uid') == os.getuid()
            and row.get('mode') == 'block' and isinstance(row.get('pid'), int) and row['pid'] > 0
            and {'sleep', 'idle', 'handle-lid-switch'}.issubset(set(row.get('what', '').split(':')))
            for row in rows):
        return None
    return {'kind': 'bench-inhibitor-missing', 'requirement': 'YAOS-bench current-user sleep:idle:handle-lid-switch block inhibitor',
            'commandExit': result.returncode}


def process_identity(pid):
    try:
        fields = Path('/proc', str(pid), 'stat').read_text().rsplit(') ', 1)[1].split()
        args = Path('/proc', str(pid), 'cmdline').read_bytes()
        return {'pid': pid, 'startTicks': fields[19], 'state': fields[0], 'commandSha256': hashlib.sha256(args).hexdigest()}
    except (FileNotFoundError, ProcessLookupError):
        return None


def unit_processes(info, cgroup_root=Path('/sys/fs/cgroup')):
    group = info.get('ControlGroup')
    if not group:
        if info.get('ActiveState') in ['active', 'activating', 'reloading']:
            raise ValueError('active failed unit has no inspectable control group')
        return []
    root = cgroup_root.resolve()
    path = (root / group.lstrip('/')).resolve()
    if not path.is_relative_to(root) or path == root:
        raise ValueError('invalid unit control group')
    if not path.exists():
        return []
    pids = set()
    for file in [path / 'cgroup.procs', *path.glob('**/cgroup.procs')]:
        try:
            pids.update(int(line) for line in file.read_text().splitlines() if line)
        except FileNotFoundError:
            pass
    return [value for pid in sorted(pids) if (value := process_identity(pid))]


def quiesce_unit(unit, capture):
    """Stop the failed wrapper, Node child, and apps without destroying evidence."""
    if not re.fullmatch(r'yaos-[a-z0-9-]+\.service', unit):
        raise ValueError('refusing to quiesce a non-YAOS unit')
    before = unit_info(unit)
    processes = unit_processes(before)
    if any(value['pid'] == os.getpid() for value in processes):
        raise ValueError('refusing to stop the release controller itself')
    capture = Path(capture)
    if capture.exists():
        original = read_json(capture)
        if processes and original.get('unitInfo', {}).get('InvocationID') != before.get('InvocationID'):
            raise ValueError('failed unit invocation changed before preservation')
        capture = capture.with_name(capture.stem + '-check-' + str(time.time_ns()) + '.json')
    receipt = {'unit': unit, 'at': now(), 'unitInfo': before, 'before': processes, 'quiesced': False}
    atomic_json(capture, receipt)
    if processes:
        subprocess.run(['systemctl', '--user', 'kill', '--kill-whom=all', '--signal=SIGSTOP', unit], check=True,
                       stdout=subprocess.DEVNULL)
        deadline = time.monotonic() + 2
        while True:
            after = unit_info(unit)
            if after.get('InvocationID') != before.get('InvocationID'):
                raise ValueError('unit invocation changed during quiescence')
            stopped = unit_processes(after)
            if all(value['state'] in ['T', 't', 'Z'] for value in stopped):
                break
            if time.monotonic() >= deadline:
                raise ValueError('failed phase still has progressing processes after SIGSTOP')
            time.sleep(0.02)
    else:
        stopped = []
    receipt.update(quiesced=True, after=stopped, completedAt=now())
    atomic_json(capture, receipt)
    return str(capture)


def outcome(info, stage):
    if structured_failure(stage):
        return 'failed'
    status = None
    if stage.get('statusFile') and Path(stage['statusFile']).is_file():
        status = Path(stage['statusFile']).read_text().strip()
    if info.get('ActiveState') in ['activating', 'reloading'] or (
            info.get('ActiveState') == 'active' and info.get('SubState') != 'exited'):
        return 'running'
    if info.get('Result') == 'success' and info.get('ExecMainStatus', '0') == '0' and (
            info.get('ActiveState') == 'inactive' or info.get('SubState') == 'exited'):
        return 'passed' if not stage.get('statusFile') or status == 'exit 0' else 'failed'
    # A completed transient adopted unit may have been garbage-collected. Its
    # native phase status remains mandatory; never launch it a second time.
    if info.get('LoadState') == 'not-found' and stage.get('existingUnit') and status == 'exit 0':
        return 'passed'
    return 'failed'


def bench_apps():
    names = []
    for process in Path('/proc').iterdir():
        if not process.name.isdecimal():
            continue
        try:
            args = process.joinpath('cmdline').read_bytes().split(b'\0')
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
        if args and args[0].startswith(str(ROOT / 'apps').encode() + b'/') and any(
                value.startswith(('--user-data-dir=' + str(ROOT / 'profiles') + '/').encode()) for value in args):
            names.append(int(process.name))
    return names


def validate_decision(decision, failure, state_dir, require_idle=True):
    if decision.get('schema') != 1 or decision.get('failureId') != failure['id']:
        raise ValueError('recovery decision does not identify this failure')
    if decision.get('action') == 'needs_owner':
        if not decision.get('ownerAction') or not decision.get('whyOnlyOwner'):
            raise ValueError('owner-only action and reason required')
        return decision
    if decision.get('action') != 'retry':
        raise ValueError('recovery must continue investigating or provide a retry/owner decision')
    classification_path = isolated(decision['classificationFile'])
    classification = read_json(classification_path)
    if classification.get('category') not in ['harness', 'integrity', 'independent']:
        raise ValueError('unclassified failures cannot advance dependent tests')
    if not classification.get('reason') or not classification.get('supportingEvidence'):
        raise ValueError('classification requires reasoning and evidence')
    frozen = read_json(Path(state_dir) / failure['freezeFile'])
    if frozen.get('processes') or failure['stage'].get('statusFile'):
        if not decision.get('backupProof'):
            raise ValueError('failed native/status phase needs a verified private evidence backup')
        proof = read_json(isolated(decision['backupProof']))
        if proof.get('githubDigestVerified') is not True:
            raise ValueError('failed native state needs a verified private backup')
        name = proof.get('archive', proof.get('asset', ''))
        if Path(name).name != name or not name:
            raise ValueError('invalid archive name')
        archive = ROOT / 'archives' / name
        if archive.stat().st_size != proof['bytes'] or digest(archive) != proof['sha256']:
            raise ValueError('physical backup no longer matches its verification receipt')
    if classification['category'] == 'integrity':
        if not re.fullmatch(r'[a-f0-9]{7,40}', classification.get('correctionCommit', '')):
            raise ValueError('integrity retry requires its fix commit')
        proof = read_json(isolated(decision['nativeRegressionProof']))
        if not (proof.get('passed') is True and proof.get('native') is True and proof.get('violations') == 0):
            raise ValueError('integrity retry requires an actual passing native regression')
        if decision.get('restartPlan') is not True or decision.get('releaseClockReset') is not True:
            raise ValueError('integrity fixes invalidate the earlier product and release clock')
    if failure.get('quiesceFile'):
        receipt = read_json(Path(state_dir) / failure['quiesceFile'])
        if receipt.get('quiesced') is not True:
            raise ValueError('failed unit must be quiesced before recovery admission')
        for old in receipt.get('after', []):
            current = process_identity(old['pid'])
            if current and current['startTicks'] == old['startTicks'] and current['state'] != 'Z':
                raise ValueError('failed wrapper/Node unit must be safely retired before retry')
    if require_idle and bench_apps():
        raise ValueError('all native diagnostic/failure apps must be safely retired before retry')
    replacement = decision['replacement']
    validate_plan({'schema': 1, 'stages': [replacement]})
    if replacement['id'] != failure['stage']['id'] and not decision.get('restartPlan'):
        raise ValueError('replacement must identify the failed stage')
    if replacement.get('existingUnit'):
        raise ValueError('a failed native unit cannot be adopted as its own retry')
    if replacement.get('statusFile'):
        if replacement['statusFile'] == failure['stage'].get('statusFile') or Path(replacement['statusFile']).exists():
            raise ValueError('native retry needs a fresh status/output path')
    elif not (classification['category'] == 'harness' and decision.get('idempotentRetry') is True):
        raise ValueError('a statusless operational retry needs explicit idempotence evidence')
    return decision


def checker_module():
    path = Path(__file__).with_name('release-plan-check.py')
    spec = importlib.util.spec_from_file_location('release_plan_check', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def completed_clock(plan, completed):
    """Protect actual completed random work from downstream operational churn."""
    stage = next((s for s in plan['stages'] if s['id'] == 'release-soak'), None)
    if not stage or not stage.get('statusFile') or not any(s['id'] == 'release-soak' for s in completed):
        return None
    file = isolated(stage['statusFile']).parent / 'soak/summary.json'
    report = read_json(file)
    if not (report.get('status') == 'passed' and report.get('qualifies24h') is True
            and report.get('validation') is False and report.get('actualRandomMs', 0) >= 86_400_000
            and not report.get('clockResetRequired')):
        raise ValueError('completed release receipt does not have a qualifying clock')
    return {'stage': stage, 'file': str(file), 'sha256': digest(file),
            'buildSha256': report['buildSha256'], 'harnessTree': report['harnessTree']}


def protect_completed_clock(failure, plan, category, harness_tree):
    clock = failure.get('completedClock')
    if not clock or category == 'integrity':
        return
    if digest(isolated(clock['file'])) != clock['sha256']:
        raise ValueError('completed clock evidence changed during recovery')
    campaign = read_json(plan['campaign']) if plan.get('campaign') else {}
    if clock['harnessTree'] == harness_tree and clock['buildSha256'] == campaign.get('buildSha256'):
        stage = next((s for s in plan['stages'] if s['id'] == 'release-soak'), None)
        if stage != clock['stage']:
            raise ValueError('unchanged-build/harness completed clock must be retained for downstream recovery')


def verify_recovery_plan(decision, failure, plan_path):
    plan = validate_plan(read_json(plan_path))
    replacement = decision['replacement']
    if next((stage for stage in plan['stages'] if stage['id'] == replacement['id']), None) != replacement:
        raise ValueError('update the candidate plan with its replacement before verifying recovery')
    if failure.get('completedClock'):
        tree = subprocess.check_output(['git', 'rev-parse', 'HEAD:e2e/obsidian'], cwd=REPO, text=True).strip()
        category = read_json(isolated(decision['classificationFile']))['category']
        protect_completed_clock(failure, plan, category, tree)
    before = {stage['id']: stage for stage in failure.get('planSnapshot', {}).get('stages', [])}
    required = {replacement['id']}
    required.update(stage['id'] for stage in plan['stages'] if stage['id'] not in before or stamp(stage) != stamp(before[stage['id']]))
    if not before:
        # Historical failures captured before verifier deployment have no
        # earlier complete plan snapshot; never invent that provenance.
        required = {replacement['id']}
    if not decision.get('planVerification'):
        raise ValueError('recovery requires an exact-plan/script verifier receipt')
    receipt = read_json(isolated(decision['planVerification']))
    checker = checker_module()
    checker.verify_receipt(receipt, plan, plan_path, required)
    fresh = checker.check_plan(plan, plan_path, required, bench=ROOT, repo=REPO)
    if not fresh['passed'] or fresh['scripts'] != receipt['scripts']:
        raise ValueError('candidate plan no longer satisfies its verified operational contracts')
    return plan, fresh


class Supervisor:
    def __init__(self, plan, output, poll=10):
        self.plan_path = Path(plan).resolve()
        self.output = isolated(output)
        self.output.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.output.chmod(0o700)
        self.state_path = self.output / 'state.json'
        self.poll = poll
        self.state = read_json(self.state_path) if self.state_path.exists() else {
            'schema': 1, 'startedAt': now(), 'completed': [], 'attempts': {}, 'current': None, 'status': 'starting'}
        (ROOT / 'run').mkdir(parents=True, exist_ok=True, mode=0o700)
        self.lock = (ROOT / 'run/active-release-supervisor.lock').open('a')
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except Exception:
            self.lock.close()
            raise

    def save(self, status=None):
        if status:
            self.state['status'] = status
        self.state['updatedAt'] = now()
        atomic_json(self.state_path, self.state)

    def event(self, kind, data):
        descriptor = os.open(self.output / 'journal.ndjson', os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
        with os.fdopen(descriptor, 'a') as stream:
            stream.write(json.dumps({'at': now(), 'type': kind, 'data': data}) + '\n')
            stream.flush()
            os.fsync(stream.fileno())

    def launch(self, stage):
        attempt = self.state['attempts'].get(stage['id'], 0)
        unit = stage.get('existingUnit') or f"yaos-release-{stamp(str(self.output))[:8]}-g{self.state.get('generation', 0)}-{stage['id']}-a{attempt}.service"
        current = {'stage': stage, 'unit': unit, 'attempt': attempt, 'startedAt': now(), 'launched': False}
        self.state['current'] = current
        self.save('launching ' + stage['id'])
        self.event('phase.intent', current)
        plan = validate_plan(read_json(self.plan_path))
        strict = {stage['id']} if stage.get('preflight') or stage['id'] in self.state.get('strictStages', []) else set()
        report = checker_module().check_plan(plan, self.plan_path, strict, bench=ROOT, repo=REPO)
        file = self.output / ('preflight-' + stage['id'] + '-a' + str(attempt) + '.json')
        atomic_json(file, report)
        current['planVerification'] = str(file)
        self.event('phase.preflight', {'stage': stage['id'], 'receipt': str(file), 'status': report['status']})
        errors = [row for row in report['errors'] if row['stage'] == stage['id']]
        unsupported = [row for row in report['unsupported'] if row['stage'] == stage['id']]
        if errors or (strict and unsupported):
            current['failureTrigger'] = {'kind': 'operational-preflight-failed', 'receipt': str(file)}
            self.save('operational preflight failed before dispatch')
            raise ValueError('operational plan preflight failed')
        requirement = bench_requirement_failure()
        if requirement:
            current['failureTrigger'] = requirement
            self.save('bench requirement failed before dispatch')
            raise ValueError(requirement['kind'])
        if not stage.get('existingUnit'):
            if stage.get('statusFile') and Path(stage['statusFile']).exists():
                raise ValueError('new phase output already exists; refusing overwrite')
            # Keep completed/failed units loaded and preserve frozen child apps.
            # On controller restart the same unit is inspected, never rerun.
            subprocess.run(['systemd-run', '--user', '--unit', unit.removesuffix('.service'),
                            '--property=Type=exec', '--property=RemainAfterExit=yes',
                            '--property=KillMode=process', '--property=CPUQuota=200%',
                            '--property=MemoryMax=8G', '--working-directory=' + str(REPO),
                            '--', *stage['command']], check=True, stdout=subprocess.DEVNULL)
        current['launched'] = True
        self.save('running ' + stage['id'])
        self.event('phase.started', current)

    def freeze(self, failure):
        file = self.output / failure['freezeFile']
        if file.exists():
            return
        subprocess.run([str(NODE), str(ROOT / 'run/freeze-active-bench.mjs'), str(file)],
                       cwd=REPO, check=True, stdout=subprocess.DEVNULL)
        self.event('failure.frozen', {'failureId': failure['id'], 'file': str(file)})

    def recovery_prompt(self, failure, decision_path):
        return f'''You are the unattended YAOS release recovery worker. The owner explicitly said:
"resume the fucking release run! if the run breaks, do what we had said - dont sit idle!!"
The main release supervisor is alive and waiting for YOUR evidenced decision. Do the work,
not a status-only response. Read CLAUDE.md, docs/REAL-APP-RETRY.md, docs/REAL-APP-REPLAY.md
and docs/handoff/linux-progress.md. Work only on this repo/private synthetic bench. Never
touch owner vaults/profiles, push public repos, or communicate with other people.

Plan: {self.plan_path}
Supervisor state: {self.state_path}
Current failure: {json.dumps(failure)}
Frozen process capture: {self.output / failure['freezeFile']}
Quiesced failed wrapper/Node/app unit: {self.output / failure['quiesceFile']}
All its processes are stopped before this worker starts. Preserve its full unit/process
receipt and raw child-failure manifest with the private backup. After backup verification,
retire the old failed unit's processes as well as its apps; never resume its parked wrapper.
The bench requires a persistent current-user YAOS-bench sleep:idle:handle-lid-switch block
inhibitor. Restore that authorized bench service if missing; do not bypass awake checks.
Latest additional frozen diagnostic state: {failure.get("latestFreezeFile", "none")}
Parent recovery notes, if present: {self.output / "parent-recovery-notes.json"}. Read these first, verify their stage identity/evidence, and reuse completed parent repairs rather than repeating them.
Previous recovery attempts and results are under {self.output}. Read those if this is a continuation.

Keep failed raw evidence failed. Investigate unknown native failures immediately; dependent
experiments stay stopped. Verify full private GitHub backup (all physical profiles, vaults,
keys and exact build) BEFORE resuming/retiring frozen apps. Classify from evidence, never
stderr-pattern matching. Fix demonstrated harness faults and rerun only affected cases in
FRESH labels/directories. Retain valid unaffected passes. Actual integrity failures require
root cause, product fix, real-app regression and reset/invalidation of old-product release
credit. One experiment, max three apps; Node24 and YAOS_TEST_JOBS=YAOS_SIM_JOBS=1.
The owner's latest resumption lifts the historical timeout hold only; NEW unknown failures
are not harmless merely because a retry passes. Do not ask the owner to classify/debug.
Only actual login/authorization/money/product decisions are owner-only exceptions.
Do not create another supervisor or recursively invoke codex. This supervisor owns sequencing.
Do not stop or restart its own service. It preserves frozen apps while you investigate.

HARNESS RECOVERY LANE (owner-authorized 2026-11-13): after a
proven harness fault, verified preservation and focused passing native fix proof, restart
the qualifying 24-hour run BEFORE broader affected permanent/plugin/native-context checks.
Explicitly defer those checks; final full qualification still requires their actual current
inputs. Do not globally reset the product, carry historical clock credit, or admit NEW
unknown failures. Product integrity failures retain the stricter fix/regression/reset rule.

Use {ROOT / 'run/make-soak-recovery-admission-20261113-v34.mjs'} --request
FRESH_IMMUTABLE_REQUEST_JSON --out FRESH_ADMISSION_JSON with Node24. Read the
working example {ROOT / 'run/soak-recovery-request-20261113-v34.json'} and the
actual schema in e2e/obsidian/soak-admission.mjs. The original baseline is historical;
never label changed-input checks current. Full physical preservation, harness-only
classification, both pinned native proofs, captured scoped module hashes, complete
recordings and independent stopped models are mandatory. No failed clock time carries.
For a deferred failed phase, keep a fresh replacement under its original stage ID,
but put the fresh admitted release-soak stage BEFORE broader affected revalidation.
Keep all mandatory stages after the soak and the strict deferred-completion/full-suite
qualification/finalizer guards. Use the current v34 plan/campaign/tail as the template.
Do not regenerate a complete native gate before the clock merely because a shared
harness import changed; its affected missing checks can run after the new clock.
If focused native proof cannot establish a harness-only correction, investigate rather
than claiming fast admission. Do not change the product or weaken a validator to qualify.
If a downstream archive/qualification/plan failure occurs AFTER a passed 24-hour clock,
retain that completed clock, admission and release-soak specification when its exact build
and harness inputs remain unchanged. Repair/revalidate only the affected downstream work.
Do not regenerate release-soak merely because operational campaign metadata changed.
The controller rejects discarding an unchanged completed clock; integrity failures and
actual product/harness input changes still invalidate affected credit.

Fix/revalidate the failing phase and update the external plan/campaign with fresh immutable
scripts/output paths. The controller retains unchanged stage specifications. If a completed
stage reads inputs you changed (including campaign paths), give that affected stage a fresh
immutable script/output specification too, so its receipt is invalidated. Include dependent
archive/projection/qualification/clock stages; changing a file at the same command path does
not invalidate its receipt. Preserve truly unaffected stages. Do not launch the replacement
full phase: the supervisor will. You may
run necessary serial diagnostics/regressions after safely releasing preserved resources.
Never weaken qualify-suite or release-hour checks. Once safe, write {decision_path} atomically:
{{"schema":1,"failureId":"{failure['id']}","action":"retry",
 "classificationFile":"ABSOLUTE_BENCH_RESULTS/failure-classification.json",
 "backupProof":"ABSOLUTE_BENCH_RESULTS/verified-backup.json",
 "replacement":{{"id":"{failure['stage']['id']}","command":["/bin/bash","FRESH_SCRIPT"],"statusFile":"FRESH_OUT/status"}},
 "idempotentRetry":false,"restartPlan":false,
 "planVerification":"ABSOLUTE_BENCH_RESULTS/fresh-plan-verifier-receipt.json"}}
Before writing the decision, update the candidate plan with the exact replacement and run:
python3 ops/release-plan-check.py --plan {self.plan_path} --mode strict \
 --stages FAILED_AND_OTHER_CHANGED_STAGE_IDS --write-receipt FRESH_BENCH_RESULTS_RECEIPT
Include that receipt as planVerification. Every new/changed stage must be strictly supported;
ambiguous dynamic wrappers need explicit stage.preflight metadata bound to script hashes.
See ops/README.md. Do not declare unknown paths valid or execute backend apps as a preflight.
A classification needs category harness/integrity/independent, reason and supportingEvidence.
Unknown cannot retry. Every failed stage with a statusFile (including validators failing
after apps already stopped), and every frozen-process capture, needs backupProof containing
{{"githubDigestVerified":true,"archive":"NAME","bytes":N,"sha256":"HEX"}} and actual
local bytes must match. For integrity fixes also supply correctionCommit in classification,
nativeRegressionProof with {{"passed":true,"native":true,"violations":0}}, restartPlan:true
and releaseClockReset:true; update the whole campaign plan to invalidate prior-product passes.
A statusless archive/certificate phase can use idempotentRetry:true only with demonstrated
harness cause and safe idempotence. If a genuine owner-only action blocks you, action needs_owner
requires ownerAction and whyOnlyOwner. Otherwise keep investigating; do not return just a plan.
'''

    def recover(self):
        current = self.state['current']
        failure = current.get('failure')
        if failure is None:
            failure = {'id': stamp([current['stage'], current['startedAt']])[:24],
                       'stage': current['stage'], 'unit': current['unit'], 'at': now(),
                       'freezeFile': 'failure-' + stamp(current)[:16] + '-frozen.json',
                       'quiesceFile': 'failure-' + stamp(current)[:16] + '-unit-quiesced.json',
                       'trigger': current.get('failureTrigger') or structured_failure(current['stage']),
                       'planSnapshot': read_json(self.plan_path), 'turns': 0}
            failure['completedClock'] = completed_clock(failure['planSnapshot'], self.state['completed'])
            current['failure'] = failure
            self.save('preserving failure ' + current['stage']['id'])
            self.event('phase.failed', failure)
        failure.setdefault('quiesceFile', 'failure-' + failure['id'] + '-unit-quiesced.json')
        quiesce = quiesce_unit(current['unit'], self.output / failure['quiesceFile'])
        failure['latestQuiesceFile'] = quiesce
        self.event('failure.unit-quiesced', {'failureId': failure['id'], 'file': quiesce})
        self.freeze(failure)
        while True:
            worker = failure.get('worker')
            if worker is None:
                failure['turns'] += 1
                turn = self.output / f"recovery-{failure['id']}-{failure['turns']}"
                turn.mkdir(mode=0o700)
                worker = {'unit': f"yaos-repair-{stamp(str(self.output))[:8]}-{failure['id']}-{failure['turns']}.service",
                          'turn': str(turn), 'decision': str(turn / 'decision.json'), 'launched': False}
                failure['worker'] = worker
                atomic_json(turn / 'failure.json', failure)
                (turn / 'prompt.txt').write_text(self.recovery_prompt(failure, Path(worker['decision'])))
                self.save('starting recovery ' + current['stage']['id'])
            turn, decision_path = Path(worker['turn']), Path(worker['decision'])
            info = unit_info(worker['unit'])
            if info.get('LoadState') == 'not-found' and not worker['launched']:
                subprocess.run(['systemd-run', '--user', '--unit', worker['unit'].removesuffix('.service'),
                                '--property=Type=exec', '--property=RemainAfterExit=yes',
                                '--property=KillMode=process', '--property=CPUQuota=200%',
                                '--property=MemoryMax=8G', '--working-directory=' + str(REPO),
                                '--', sys.executable, str(Path(__file__).resolve()), '--worker', str(turn)],
                               check=True, stdout=subprocess.DEVNULL)
                worker['launched'] = True
                self.save('recovering ' + current['stage']['id'])
                continue
            if outcome(info, {}) == 'running':
                self.save('recovering ' + current['stage']['id'])
                time.sleep(self.poll)
                continue
            try:
                if outcome(info, {}) != 'passed':
                    raise ValueError('recovery transport/unit failed: ' + json.dumps(info))
                decision = validate_decision(read_json(decision_path), failure, self.output)
                if decision['action'] == 'needs_owner':
                    self.state['ownerAction'] = decision
                    self.save('needs owner action')
                    self.event('owner.required', decision)
                    return False
                plan, verification = verify_recovery_plan(decision, failure, self.plan_path)
                self.state['strictStages'] = sorted(set(self.state.get('strictStages', [])) | set(verification['strictStages']))
                if decision.get('restartPlan'):
                    if any(stage.get('existingUnit') for stage in plan['stages']):
                        raise ValueError('new-product plan must replace earlier adopted native units')
                    self.state['completed'] = []
                    self.state['generation'] = self.state.get('generation', 0) + 1
                index = next(i for i, stage in enumerate(plan['stages']) if stage['id'] == decision['replacement']['id'])
                plan['stages'][index] = decision['replacement']
                atomic_json(self.plan_path, plan)
                self.event('recovery.accepted', {'failureId': failure['id'], 'decision': str(decision_path)})
                key = decision['replacement']['id']
                self.state['attempts'][key] = self.state['attempts'].get(key, 0) + 1
                self.state['current'] = None
                self.save('recovery ready')
                return True
            except (ValueError, KeyError, OSError, json.JSONDecodeError, StopIteration) as error:
                self.event('recovery.incomplete', {'turn': str(turn), 'reason': str(error)})
                failure['worker'] = None
                extra = self.output / f"recovery-{failure['id']}-{failure['turns']}-frozen.json"
                if not extra.exists():
                    subprocess.run([str(NODE), str(ROOT / 'run/freeze-active-bench.mjs'), str(extra)], cwd=REPO, check=True, stdout=subprocess.DEVNULL)
                failure['latestFreezeFile'] = str(extra)
                self.state['lastRecoveryError'] = str(error)
                self.save('continuing recovery ' + current['stage']['id'])
                time.sleep(min(600, 45 * (2 ** min(failure['turns'] - 1, 4))))

    def run(self):
        while True:
            if self.state.get('ownerAction'):
                self.save('needs owner action')
                time.sleep(60)
                continue
            plan = validate_plan(read_json(self.plan_path))
            stages = {stage['id']: stage for stage in plan['stages']}
            unchanged = []
            for receipt in self.state['completed']:
                stage = stages.get(receipt['id'])
                if stage is not None and receipt['specHash'] == stamp(stage):
                    unchanged.append(receipt)
                else:
                    invalidated = {**receipt, 'invalidatedAt': now(), 'reason': 'stage execution inputs changed',
                                   'replacementSpecHash': stamp(stage) if stage else None}
                    self.state.setdefault('invalidated', []).append(invalidated)
                    key = receipt['id']
                    self.state['attempts'][key] = self.state['attempts'].get(key, 0) + 1
                    self.event('phase.invalidated', invalidated)
            if unchanged != self.state['completed']:
                self.state['completed'] = unchanged
                self.save('refreshing changed stages')
            current = self.state['current']
            if current:
                if current.get('failure'):
                    self.recover()
                    continue
                info = unit_info(current['unit'])
                result = outcome(info, current['stage'])
                trigger = structured_failure(current['stage'])
                if result == 'running' and not trigger:
                    trigger = bench_requirement_failure()
                if trigger:
                    current['failureTrigger'] = trigger
                    result = 'failed'
                if result == 'running':
                    self.state['unitInfo'] = info
                    self.save('running ' + current['stage']['id'])
                    time.sleep(self.poll)
                    continue
                if result == 'passed':
                    receipt = {'id': current['stage']['id'], 'specHash': stamp(current['stage']),
                               'unit': current['unit'], 'finishedAt': now()}
                    self.state['completed'].append(receipt)
                    self.event('phase.passed', receipt)
                    self.state['current'] = None
                    self.save('advancing')
                    continue
                self.recover()
                continue
            completed = {row['id']: row for row in self.state['completed']}
            next_stage = next((stage for stage in plan['stages'] if stage['id'] not in completed), None)
            if next_stage is None:
                if plan.get('ready') is True:
                    self.save('completed')
                    self.event('pipeline.completed', {'stages': len(completed)})
                    return
                self.save('waiting for remaining plan stages')
                time.sleep(self.poll)
                continue
            try:
                self.launch(next_stage)
            except Exception as error:
                self.state['lastLaunchError'] = str(error)
                self.save('phase launch failed')
                self.recover()


def run_worker(turn):
    turn = isolated(turn)
    environment = {**os.environ, 'DBUS_SESSION_BUS_ADDRESS': 'unix:path=/run/user/1000/bus',
                   'YAOS_GITHUB_DBUS_ADDRESS': 'unix:path=/run/user/1000/bus',
                   'YAOS_TEST_JOBS': '1', 'YAOS_SIM_JOBS': '1'}
    descriptor = os.open(turn / 'prompt.txt', os.O_RDONLY)
    os.dup2(descriptor, 0)
    descriptor = os.open(turn / 'events.ndjson', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.dup2(descriptor, 1)
    descriptor = os.open(turn / 'stderr.log', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.dup2(descriptor, 2)
    os.execvpe('codex', ['codex', 'exec', '-C', str(REPO), '-s', 'danger-full-access', '-c',
                       'approval_policy="never"', '--json', '-o', str(turn / 'last-message.txt'), '-'], environment)


def canary(output):
    output = isolated(output)
    if not output.name.startswith('release-supervisor-canary-') or output.exists():
        raise ValueError('canary requires a fresh release-supervisor-canary-* directory')
    output.mkdir(mode=0o700)
    failed = subprocess.run([sys.executable, '-c', 'raise SystemExit(7)'], check=False)
    atomic_json(output / 'failed-command.json', {'returncode': failed.returncode, 'intentional': True})
    failure = {'id': 'control-plane-canary', 'stage': {'id': 'canary', 'command': [sys.executable, '-c', 'raise SystemExit(7)']},
               'freezeFile': 'no-native-processes.json'}
    atomic_json(output / failure['freezeFile'], {'names': [], 'processes': [], 'reason': 'Control-plane probe owns no native apps; none inspected or changed'})
    turn = output / 'worker'
    turn.mkdir(mode=0o700)
    decision_path = turn / 'decision.json'
    replacement = {'id': 'canary', 'command': [sys.executable, '-c', 'raise SystemExit(0)']}
    (turn / 'prompt.txt').write_text(f"""This is a CONTROL-PLANE CANARY, not a real native-app failure.
A deliberately failing subprocess exited 7; proof is {output / 'failed-command.json'}.
Do not inspect/freeze/stop/start any bench apps: unrelated native testing is running.
Do not read or modify project files/Git or anything outside {output}; do not invoke codex.
Only write {output / 'classification.json'} with category harness, a reason explaining
this intentional controller test, and supportingEvidence referencing failed-command.json.
Then write {decision_path} as JSON:
{{"schema":1,"failureId":"control-plane-canary","action":"retry",
"classificationFile":"{output / 'classification.json'}","replacement":{json.dumps(replacement)},
"idempotentRetry":true,"restartPlan":false}}
The parent will validate your evidence and execute the harmless successful replacement.
No native apps or owner data belong to this probe. Reply briefly when both files exist.
""")
    worker = subprocess.run([sys.executable, str(Path(__file__).resolve()), '--worker', str(turn)], check=False)
    if worker.returncode != 0:
        raise ValueError('canary worker failed; inspect its private stderr/events')
    decision = validate_decision(read_json(decision_path), failure, output, require_idle=False)
    passed = subprocess.run(decision['replacement']['command'], check=False)
    if failed.returncode != 7 or passed.returncode != 0:
        raise ValueError('canary failed to recover its intentional subprocess failure')
    receipt = {'passed': True, 'intentionalFailureExit': 7, 'replacementExit': 0,
               'realRecoveryWorker': True, 'nativeAppsTouched': False, 'decision': str(decision_path), 'at': now()}
    atomic_json(output / 'canary-receipt.json', receipt)
    print(json.dumps(receipt))


def main():
    os.umask(0o077)
    if len(sys.argv) == 3 and sys.argv[1] == '--canary':
        canary(sys.argv[2])
        return
    if len(sys.argv) == 3 and sys.argv[1] == '--worker':
        run_worker(sys.argv[2])
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', required=True)
    parser.add_argument('--out', required=True)
    parser.add_argument('--poll', type=float, default=10)
    args = parser.parse_args()
    if args.poll <= 0:
        parser.error('poll must be positive')
    Supervisor(args.plan, args.out, args.poll).run()


if __name__ == '__main__':
    main()
