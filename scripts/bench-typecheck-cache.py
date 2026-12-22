#!/usr/bin/env python3
"""Measure five isolated cold/warm/incremental TypeScript cycles per revision.

Use the repository's pinned Node and Bun and Python 3.9 or later.
Pass --compare-ref to alternate the order of the two revisions on each cycle.
Only the temporary archive checkout is installed or edited. Commands use
argument lists with shell=False; no OS caches are flushed.
"""

import argparse
from contextlib import ExitStack, contextmanager
import hashlib
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tarfile
import tempfile
import time


SOURCE = Path("src/lib/financial/tcValido.ts")
REPLICAS = 5
BEFORE = b"return Number.isFinite(n) && n > 0 ? n : null;"
AFTER = b"return !Number.isFinite(n) || n <= 0 ? null : n;"


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def capture(argv, cwd, env):
    return subprocess.check_output(
        argv, cwd=cwd, env=env, text=True, stderr=subprocess.STDOUT, shell=False
    ).strip()


def optional_text(path):
    return path.read_text().strip() if path.is_file() else None


def extract_sources(archive, root):
    if hasattr(tarfile, "data_filter"):
        archive.extractall(root, filter="data")
        return
    # The Debian CI image ships Python 3.11 without extraction filters.
    # Copy only regular files into the new checkout. Never follow archive links.
    for entry in archive:
        if entry.isdir():
            continue
        target = (root / entry.name).resolve()
        if not entry.isfile() or not target.is_relative_to(root):
            raise ValueError(f"Unsupported source archive entry: {entry.name}")
        target.parent.mkdir(parents=True, exist_ok=True)
        with archive.extractfile(entry) as content:
            target.write_bytes(content.read())


def snapshot(paths, root):
    return {
        str(path.relative_to(root)): {
            "exists": path.is_file(),
            "bytes": path.stat().st_size if path.is_file() else None,
            "mtimeNs": path.stat().st_mtime_ns if path.is_file() else None,
            "sha256": sha256(path.read_bytes()) if path.is_file() else None,
        }
        for path in paths
    }


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", required=True, help="Committed Git ref to archive")
    parser.add_argument("--compare-ref", help="Second committed ref, using the same command")
    parser.add_argument(
        "--command", required=True,
        help='JSON argument list, for example ["bun", "run", "typecheck:ci"]',
    )
    parser.add_argument(
        "--cache-dir", required=True,
        help="Relative directory containing each project's .tsbuildinfo file",
    )
    parser.add_argument("--output", required=True, help="New evidence directory outside the repo")
    args = parser.parse_args()
    try:
        command = json.loads(args.command)
    except json.JSONDecodeError as error:
        parser.error(f"--command must be a JSON argument list: {error}")
    if not isinstance(command, list) or not command or any(
        not isinstance(part, str) or not part or "\0" in part for part in command
    ):
        parser.error("--command must be a nonempty list of nonempty strings")
    cache_dir = Path(args.cache_dir)
    if cache_dir.is_absolute() or ".." in cache_dir.parts or cache_dir == Path("."):
        parser.error("--cache-dir must be a relative directory without '..'")
    return args, command, cache_dir


@contextmanager
def prepare(revision, command, cache_dir, output):
    repo = Path(__file__).resolve().parents[1]
    if output.is_relative_to(repo):
        raise ValueError("--output must be outside the repository")
    if output.exists():
        raise ValueError("--output must be a new directory to preserve previous evidence")
    env = os.environ.copy()
    env.update(CI="true", SENTRY_AUTH_TOKEN="")
    node = capture(["node", "--version"], repo, env)
    bun = capture(["bun", "--version"], repo, env)
    ref = capture(
        ["git", "rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}"],
        repo, env,
    )
    output.mkdir(parents=True)
    results = []
    metadata = {
        "ref": revision,
        "sourceSHA": ref,
        "node": node,
        "bun": bun,
        "command": command,
        "cacheDir": str(cache_dir),
        "replicas": REPLICAS,
        "platform": platform.platform(),
        "cpuQuota": optional_text(Path("/sys/fs/cgroup/cpu.max")),
        "memoryLimit": optional_text(Path("/sys/fs/cgroup/memory.max")),
        "coldDefinition": "Delete all project .tsbuildinfo files; OS page cache is not flushed",
        "helperSHA256": sha256(Path(__file__).read_bytes()),
    }
    write_json(output / "metadata.json", metadata)
    with tempfile.TemporaryDirectory(prefix="elogistix-typecheck-") as temporary:
        temp = Path(temporary)
        root = temp / "checkout"
        root.mkdir()
        archive = temp / "source.tar"
        subprocess.run(
            ["git", "archive", "--format=tar", f"--output={archive}", ref],
            cwd=repo, env=env, check=True, shell=False,
        )
        with tarfile.open(archive) as source_archive:
            extract_sources(source_archive, root)
        expected_node = "v" + (root / ".node-version").read_text().strip().removeprefix("v")
        expected_bun = (root / ".bun-version").read_text().strip()
        if node != expected_node or bun != expected_bun:
            raise ValueError(f"Expected Node {expected_node} / Bun {expected_bun}; got {node} / {bun}")
        install_command = ["bun", "install", "--frozen-lockfile", "--ignore-scripts"]
        with (output / "install.log").open("w") as log:
            install = subprocess.run(
                install_command, cwd=root, env=env, stdout=log,
                stderr=subprocess.STDOUT, shell=False, timeout=1200,
            )
        metadata["install"] = {
            "command": install_command,
            "exitCode": install.returncode,
            "logSHA256": sha256((output / "install.log").read_bytes()),
        }
        write_json(output / "metadata.json", metadata)
        if install.returncode:
            raise RuntimeError("Frozen installation failed; inspect install.log")
        dependencies = json.loads((root / "package.json").read_text())["devDependencies"]
        compiler = "typescript7" if "typescript7" in dependencies else "typescript"
        typescript = json.loads((root / "node_modules" / compiler / "package.json").read_text())["version"]
        installed = capture(["node", f"node_modules/{compiler}/bin/tsc", "--version"], root, env)
        if installed != f"Version {typescript}":
            raise ValueError(f"Compiler version mismatch: {installed} vs {typescript}")
        source = root / SOURCE
        original = source.read_bytes()
        if original.count(BEFORE) != 1:
            raise ValueError("Equivalent tcValido body mutation no longer matches this ref")
        changed = original.replace(BEFORE, AFTER, 1)
        projects = json.loads((root / "tsconfig.json").read_text())["references"]
        caches = [root / cache_dir / Path(p["path"]).with_suffix(".tsbuildinfo").name for p in projects]
        if not caches or len(set(caches)) != len(caches):
            raise ValueError("Expected distinct root project cache files")
        inputs = [Path("package.json"), Path("bun.lock"), *(
            config.relative_to(root) for config in sorted(root.glob("tsconfig*.json"))
        )]
        runner = Path("scripts/ci/typecheck-incremental.mjs")
        if (root / runner).is_file():
            inputs.append(runner)
        metadata.update({
            "typescript": typescript,
            "compilerPackage": compiler,
            "toolingAPI": json.loads((root / "node_modules/typescript/package.json").read_text())["version"],
            "inputSHA256": {str(path): sha256((root / path).read_bytes()) for path in inputs},
            "incrementalChange": {
                "path": str(SOURCE),
                "before": BEFORE.decode(),
                "after": AFTER.decode(),
                "originalSHA256": sha256(original),
                "changedSHA256": sha256(changed),
                "publicSignatureChanged": False,
            },
        })
        write_json(output / "metadata.json", metadata)

        def measure(replica, phase):
            log_path = output / f"{replica}-{phase}.log"
            before = snapshot(caches, root)
            started = time.perf_counter()
            with log_path.open("w") as log:
                try:
                    result = subprocess.run(
                        command, cwd=root, env=env, stdout=log,
                        stderr=subprocess.STDOUT, shell=False, timeout=1200,
                    )
                    exit_code = result.returncode
                except subprocess.TimeoutExpired:
                    log.write("\nBenchmark timeout after 1200 seconds.\n")
                    exit_code = 124
            record = {
                "replica": replica, "phase": phase,
                "seconds": round(time.perf_counter() - started, 4),
                "exitCode": exit_code,
                "cacheBefore": before, "cacheAfter": snapshot(caches, root),
                "sourceSHA256": sha256(source.read_bytes()),
                "sourceMtimeNs": source.stat().st_mtime_ns,
                "log": log_path.name, "logSHA256": sha256(log_path.read_bytes()),
            }
            results.append(record)
            write_json(output / "results.json", results)
            summary = {key: record[key] for key in ("replica", "phase", "seconds", "exitCode")}
            print(json.dumps({"sourceSHA": ref, **summary}), flush=True)
            if exit_code:
                raise RuntimeError(f"Typecheck failed in replica {replica}, phase {phase}")
            if not all(cache.is_file() for cache in caches):
                raise RuntimeError("All configured .tsbuildinfo files must exist after typecheck")

        def cycle(replica):
            source.write_bytes(original)
            for cache in caches:
                cache.unlink(missing_ok=True)
            measure(replica, "cold")
            measure(replica, "warm")
            with tarfile.open(output / f"{replica}-clean-cache.tar", "w") as cache_archive:
                for cache in caches:
                    cache_archive.add(cache, arcname=str(cache.relative_to(root)))
            source.write_bytes(changed)
            measure(replica, "incremental")

        try:
            yield cycle
        finally:
            source.write_bytes(original)
    metadata["completed"] = True
    write_json(output / "metadata.json", metadata)
    print(f"Evidence: {output}")


def main():
    args, command, cache_dir = arguments()
    output = Path(args.output).resolve()
    if output.exists():
        raise ValueError("--output must be a new directory to preserve previous evidence")
    with ExitStack() as stack:
        revisions = [(args.ref, output)]
        if args.compare_ref:
            revisions = [(args.ref, output / "base"), (args.compare_ref, output / "candidate")]
        cycles = [
            stack.enter_context(prepare(ref, command, cache_dir, directory))
            for ref, directory in revisions
        ]
        for replica in range(1, REPLICAS + 1):
            for run in cycles if replica % 2 else reversed(cycles):
                run(replica)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        print(f"Benchmark stopped: {error}", file=sys.stderr)
        raise SystemExit(1) from error
