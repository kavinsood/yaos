#!/usr/bin/env python3
"""Read-only plan/script verifier. It never sources wrappers or starts apps."""
import argparse
import ast
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys

BENCH = Path.home() / 'yaos-bench'
REPO = Path(__file__).resolve().parents[1]
VARIABLE = re.compile(r'\$\{([A-Za-z_]\w*)(?://([^/]*)/([^}]*))?\}|\$([A-Za-z_]\w*)')
SCRIPT = re.compile(r'(?:^|/)[^/]+\.(?:sh|py|mjs|js|env)$')


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def safe_path(value, bench):
    path = Path(value).resolve()
    if not path.is_relative_to(bench.resolve()):
        raise ValueError('operational path outside bench: ' + str(path))
    return path


def expanded(value, bindings, declarations, trail=()):
    if value in declarations:
        values = declarations[value]
        return [str(v) for v in values] if isinstance(values, list) else [str(values)]
    match = VARIABLE.search(value)
    if not match:
        return None if '$' in value or '`' in value else [value]
    key = match.group(1) or match.group(4)
    if key not in bindings or key in trail:
        return None
    values = bindings[key] if isinstance(bindings[key], list) else [bindings[key]]
    resolved = []
    for item in values:
        pieces = expanded(str(item), bindings, declarations, trail + (key,))
        if pieces is None:
            return None
        for piece in pieces:
            if match.group(2) is not None:
                piece = piece.replace(match.group(2), match.group(3))
            remainder = expanded(value[:match.start()] + piece + value[match.end():], bindings, declarations, trail)
            if remainder is None:
                return None
            resolved += remainder
            if len(resolved) > 512:
                return None
    return list(dict.fromkeys(resolved))


def logical_lines(source):
    pending, first, heredoc = '', 0, None
    for number, line in enumerate(source.splitlines(), 1):
        if heredoc:
            if line.strip() == heredoc:
                heredoc = None
            continue
        if not pending:
            first = number
        pending += line[:-1] + ' ' if line.endswith('\\') else line
        if line.endswith('\\'):
            continue
        yield first, pending
        found = re.search(r'<<-?\s*[\'\"]?([A-Za-z_]\w*)[\'\"]?', pending)
        if found:
            heredoc = found.group(1)
        pending = ''


def check_plan(plan, plan_path=None, strict_stages=(), bench=BENCH, repo=REPO):
    bench, repo = Path(bench).resolve(), Path(repo).resolve()
    errors, unsupported, scripts, stage_reports = [], [], {}, []
    strict = set(strict_stages)
    stages = plan.get('stages', [])
    ids = [stage.get('id') for stage in stages]
    if plan.get('schema') != 1 or not isinstance(stages, list) or len(ids) != len(set(ids)):
        raise ValueError('invalid plan schema or duplicate stages')
    if not strict.issubset(set(ids)):
        raise ValueError('strict stage does not exist')
    earlier = set()
    status_owners = {}

    for stage in stages:
        identifier = stage['id']
        metadata = stage.get('preflight', {})
        stage_errors, stage_unknown = [], []
        references = set()
        seen = set()
        if metadata and metadata.get('schema') != 1:
            stage_errors.append('unsupported preflight schema')
        declarations = metadata.get('paths', {})
        declared_variables = metadata.get('variables', {})
        if not isinstance(declarations, dict) or not isinstance(declared_variables, dict):
            stage_errors.append('preflight paths/variables must be maps')
            declarations, declared_variables = {}, {}
        for key, value in declarations.items():
            values = value if isinstance(value, list) else [value]
            if not isinstance(key, str) or not values or any(not isinstance(item, str) or not Path(item).is_absolute() or '$' in item or '`' in item for item in values):
                stage_errors.append('declared paths must contain nonempty resolved absolute string paths')
        for key, value in declared_variables.items():
            values = value if isinstance(value, list) else [value]
            if not isinstance(key, str) or not values or any(not isinstance(item, str) for item in values):
                stage_errors.append('declared variables must be nonempty string domains')
        expected_scripts = metadata.get('scripts', {})
        if not isinstance(expected_scripts, dict):
            stage_errors.append('preflight scripts must map absolute paths to SHA-256')
            expected_scripts = {}
        for path, expected in expected_scripts.items():
            if not isinstance(path, str) or not Path(path).is_absolute() or not isinstance(expected, str) or not re.fullmatch(r'[a-f0-9]{64}', expected):
                stage_errors.append('script contract requires absolute path and SHA-256')
                continue
            file = Path(path).resolve()
            if not file.is_file() or sha(file) != expected:
                stage_errors.append('declared script changed or missing: ' + str(file))
            else:
                references.add(file)

        def prerequisite(value, origin):
            file = safe_path(value, bench)
            status = file if file.name == 'status' else file / 'status'
            if status.is_file() and status.read_text().strip() == 'exit 0':
                return
            if str(status) in earlier:
                return
            stage_errors.append('stale or unsatisfied prerequisite: ' + str(status) + ' (' + origin + ')')

        def paths(token, bindings, origin):
            values = expanded(token, bindings, declarations)
            if values is None:
                stage_unknown.append('unresolved path ' + token + ' (' + origin + ')')
                return []
            result = []
            for value in values:
                if not Path(value).is_absolute():
                    value = str(repo / value)
                result.append(str(Path(value).resolve()))
            return result

        def inspect(file):
            file = Path(file).resolve()
            if file in seen:
                return
            seen.add(file)
            if not file.is_file():
                stage_errors.append('missing referenced script: ' + str(file))
                return
            scripts[str(file)] = sha(file)
            source = file.read_text()
            if file.suffix == '.py':
                try:
                    tree = ast.parse(source, filename=str(file))
                except SyntaxError as error:
                    stage_errors.append('Python syntax: ' + str(error))
                    return
                # Literal script references are hashed and syntax-checked, never imported.
                for item in ast.walk(tree):
                    if isinstance(item, ast.Constant) and isinstance(item.value, str) and SCRIPT.search(item.value) and '\n' not in item.value:
                        candidate = Path(item.value)
                        if not candidate.is_absolute():
                            candidate = repo / candidate
                        if candidate.is_file():
                            inspect(candidate)
                return
            if file.suffix in ['.mjs', '.js']:
                # JS is an opaque backend, not a shell wrapper. Hash it; explicit
                # metadata assertions cover its generated operational paths.
                return
            if file.suffix not in ['.sh', '.env']:
                stage_unknown.append('unsupported script type: ' + str(file))
                return
            parsed = subprocess.run(['/bin/bash', '-n', str(file)], capture_output=True, text=True, timeout=10)
            if parsed.returncode:
                stage_errors.append('Bash syntax: ' + parsed.stderr.strip())
                return
            lines = list(logical_lines(source))
            bindings = {'root': str(bench)}
            # Finite literal loop domains support version/profile/seed wrappers.
            for _, line in lines:
                match = re.match(r'\s*for\s+([A-Za-z_]\w*)\s+in\s+([^;]+);?\s*do\s*$', line)
                if match:
                    try:
                        values = shlex.split(match.group(2))
                    except ValueError:
                        continue
                    if values and all('$' not in v and '`' not in v for v in values):
                        bindings[match.group(1)] = values
            for key, value in declared_variables.items():
                if key in bindings:
                    domain = value if isinstance(value, list) else [value]
                    actual = bindings[key] if isinstance(bindings[key], list) else [bindings[key]]
                    if sorted(map(str, domain)) != sorted(map(str, actual)):
                        stage_errors.append('declared variable contradicts finite source domain: ' + key)
            bindings.update(declared_variables)
            for number, line in lines:
                origin = str(file) + ':' + str(number)
                assignment = re.match(r'^\s*(?:export\s+|local\s+)?([A-Za-z_]\w*)=(.*)$', line)
                if assignment:
                    try:
                        tokens = shlex.split(assignment.group(2), comments=True)
                    except ValueError:
                        tokens = []
                    if len(tokens) == 1:
                        key, value = assignment.group(1), tokens[0]
                        if key in declared_variables:
                            resolved = expanded(value, bindings, declarations)
                            declared = declared_variables[key]
                            declared = declared if isinstance(declared, list) else [declared]
                            if resolved is not None and sorted(resolved) != sorted(map(str, declared)):
                                stage_errors.append('declared variable contradicts source: ' + key + ' (' + origin + ')')
                        else:
                            bindings[key] = value
                try:
                    tokens = shlex.split(line, comments=True)
                except ValueError:
                    continue
                outputs, resumes = [], []
                for position, token in enumerate(tokens):
                    if token in ['--out', '--resume-from'] and position + 1 < len(tokens):
                        resolved = paths(tokens[position + 1], bindings, origin)
                        (outputs if token == '--out' else resumes).extend(resolved)
                    elif token.startswith('--out=') or token.startswith('--resume-from='):
                        flag, value = token.split('=', 1)
                        resolved = paths(value, bindings, origin)
                        (outputs if flag == '--out' else resumes).extend(resolved)
                    if token == 'waitpass' and position + 1 < len(tokens):
                        for value in paths(tokens[position + 1], bindings, origin):
                            prerequisite(value, origin)
                    # Invocation/source literal references; skip option values
                    # and arbitrary prose to avoid treating output names as code.
                    if token in ['bash', '/bin/bash', 'python3', 'python', 'node', '.', 'source'] and position + 1 < len(tokens):
                        target = tokens[position + 1]
                        if target.startswith('-'):
                            continue
                        # Even a suffix-less $script must resolve: otherwise
                        # a dynamic invocation could evade reference checking.
                        resolved_targets = paths(target, bindings, origin)
                        for value in resolved_targets:
                            if SCRIPT.search(value) or token in ['.', 'source']:
                                inspect(value)
                            else:
                                stage_unknown.append('unresolved script backend contract ' + target + ' (' + origin + ')')
                for path in outputs + resumes:
                    if not Path(path).is_relative_to(bench):
                        stage_errors.append('operational output/resume path outside bench: ' + path + ' (' + origin + ')')
                for path in set(outputs) & set(resumes):
                    stage_errors.append('output equals resume source: ' + path + ' (' + origin + ')')
            if metadata and str(file) not in expected_scripts:
                stage_errors.append('declared preflight must bind script SHA-256: ' + str(file))

        command = stage.get('command', [])
        if stage.get('existingUnit'):
            # Adoption is operationally reviewed; it cannot prove unrecorded code.
            if not metadata:
                stage_unknown.append('adopted unit has no declared script contract')
        elif command:
            executable = Path(command[0]).name
            if executable in ['bash', 'python', 'python3', 'node'] and len(command) > 1 and not command[1].startswith('-'):
                file = Path(command[1])
                inspect(file if file.is_absolute() else repo / file)
            elif executable.endswith(('.sh', '.py')):
                inspect(command[0])
            else:
                stage_unknown.append('command backend needs explicit preflight script contract')
        else:
            stage_errors.append('stage has no executable command or adopted unit')
        for file in references:
            inspect(file)
        for value in metadata.get('prerequisites', []):
            prerequisite(value, 'declared contract')
        for contract in metadata.get('outputs', []):
            output = safe_path(contract['out'], bench)
            resume = safe_path(contract['resumeFrom'], bench) if contract.get('resumeFrom') else None
            if resume == output:
                stage_errors.append('declared output equals resume source: ' + str(output))
        for assertion in metadata.get('assertions', []):
            file = safe_path(assertion['path'], bench)
            kind = assertion.get('kind')
            if kind == 'exists':
                if not file.exists():
                    stage_errors.append('backend assertion missing: ' + str(file))
            elif kind == 'jsonEquals':
                try:
                    value = json.loads(file.read_text())
                    for key in assertion.get('keys', []):
                        value = value[key]
                    if value != assertion['value']:
                        stage_errors.append('backend JSON assertion differs: ' + str(file))
                except (OSError, KeyError, IndexError, TypeError, json.JSONDecodeError):
                    stage_errors.append('backend JSON assertion unavailable: ' + str(file))
            else:
                stage_errors.append('unsupported backend assertion kind: ' + str(kind))
        errors.extend({'stage': identifier, 'reason': value} for value in stage_errors)
        unsupported.extend({'stage': identifier, 'reason': value} for value in stage_unknown)
        stage_reports.append({'id': identifier, 'status': 'failed' if stage_errors else 'unsupported' if stage_unknown else 'verified',
                              'declaredContract': bool(metadata), 'strict': identifier in strict})
        if stage.get('statusFile'):
            status = safe_path(stage['statusFile'], bench)
            if str(status) in status_owners:
                errors.append({'stage': identifier, 'reason': 'duplicate phase status output: ' + str(status)})
            status_owners[str(status)] = identifier
            earlier.add(str(status))
    blocked = [row for row in unsupported if row['stage'] in strict]
    return {'schema': 1, 'status': 'failed' if errors else 'unsupported' if blocked else 'verified' if not unsupported else 'audit-only',
            'passed': not errors and not blocked, 'planFingerprint': fingerprint(plan),
            'planSha256': sha(plan_path) if plan_path else None, 'scripts': scripts,
            'verifiedStages': [row['id'] for row in stage_reports if row['status'] == 'verified'],
            'strictStages': sorted(strict), 'stages': stage_reports, 'errors': errors, 'unsupported': unsupported,
            'limits': 'Static path/graph/syntax checks and explicitly declared read-only contracts; never executes wrapper/backend scenario commands.'}


def verify_receipt(receipt, plan, plan_path, required_stages):
    if receipt.get('schema') != 1 or not receipt.get('passed'):
        raise ValueError('plan verifier did not pass')
    if receipt.get('planFingerprint') != fingerprint(plan) or receipt.get('planSha256') != sha(plan_path):
        raise ValueError('verifier receipt does not bind this exact plan')
    if not set(required_stages).issubset(set(receipt.get('strictStages', []))) or not set(required_stages).issubset(set(receipt.get('verifiedStages', []))):
        raise ValueError('new/changed stages lack strict supported verification')
    for path, expected in receipt.get('scripts', {}).items():
        if not Path(path).is_file() or sha(path) != expected:
            raise ValueError('verified operational script changed: ' + path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', required=True)
    parser.add_argument('--stages', default='')
    parser.add_argument('--mode', choices=['audit', 'strict'], default='audit')
    parser.add_argument('--write-receipt')
    parser.add_argument('--bench-root', default=str(BENCH))
    args = parser.parse_args()
    try:
        path = Path(args.plan).resolve()
        plan = json.loads(path.read_text())
        selected = args.stages.split(',') if args.stages else [row['id'] for row in plan['stages']]
        report = check_plan(plan, path, selected if args.mode == 'strict' else (), Path(args.bench_root))
        if args.write_receipt:
            target = safe_path(args.write_receipt, Path(args.bench_root))
            target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, 'w') as stream:
                json.dump(report, stream, indent=2)
                stream.write('\n')
                stream.flush()
                os.fsync(stream.fileno())
    except (ValueError, KeyError, TypeError, AttributeError, OSError, subprocess.TimeoutExpired) as error:
        report = {'schema': 1, 'status': 'failed', 'passed': False, 'errors': [{'reason': str(error)}]}
    print(json.dumps(report))
    raise SystemExit(0 if report['passed'] else 1)


if __name__ == '__main__':
    main()
