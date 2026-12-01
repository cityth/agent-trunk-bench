#!/usr/bin/env node
/**
 * Zero-token deterministic regression sensor for benchmark CLI scripts (`run-bench.sh`,
 * `run-agy-sequence-v2.sh`, `run-agy-orchestrator-bench.sh`, `import-local-runs.sh`).
 * Never mutates the repository worktree or real user profile (`~/.gemini/`).
 *
 * Usage: node bench/verify-harness.mjs
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BENCH_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(BENCH_DIR, "..");

function runBash(scriptRel, args = []) {
  return spawnSync("bash", [path.join(REPO_ROOT, scriptRel), ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "verify-bench-harness-"));
const olderAutoDir = "/tmp/bench-track-d-orchestrator-99990101-000001";
const newerAutoDir = "/tmp/bench-track-d-orchestrator-99990102-000001";
const canTestAutoGlob =
  !fs.existsSync("/tmp/bench-track-d-step1-old-trunk/combined-runs-track-d.jsonl") &&
  !fs.existsSync(olderAutoDir) &&
  !fs.existsSync(newerAutoDir);

try {
  // 1. Shell syntax check across all bench/*.sh scripts
  for (const entry of fs.readdirSync(BENCH_DIR)) {
    if (entry.endsWith(".sh")) {
      const res = spawnSync("bash", ["-n", path.join(BENCH_DIR, entry)], { encoding: "utf8" });
      assert.equal(res.status, 0, `bash -n failed for ${entry}: ${res.stderr}`);
    }
  }

  // 2. run-bench.sh: --clean-gemini-dup forwarded on --host agy (agent-trunk) and --isolate-global on vanilla
  {
    const res = runBash("bench/run-bench.sh", [
      "--host", "agy", "--suite", "suite-1", "--profile", "agent-trunk",
      "--model", "gemini-4-neon-high", "--clean-gemini-dup", "--dry-run",
    ]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /run-agy-sequence-v2\.sh.*agent-trunk.*--clean-gemini-dup/);
  }
  {
    const res = runBash("bench/run-bench.sh", [
      "--host", "agy", "--suite", "suite-2", "--profile", "vanilla",
      "--model", "gemini-4-neon-high", "--dry-run",
    ]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /run-agy-sequence-v2\.sh.*vanilla.*--suite track-d.*--isolate-global/);
  }
  {
    const dryOut = path.join(tmpRoot, "orch-dry");
    const res = runBash("bench/run-bench.sh", [
      "--host", "agy-orchestrator", "--suite", "suite-2",
      "--clean-gemini-dup", "--out-dir", dryOut, "--dry-run",
    ]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /vanilla.*--isolate-global/);
    assert.match(res.stdout, /agent-trunk.*--clean-gemini-dup/);
  }

  // 3. run-bench.sh: fail closed (exit 2) on incompatible option combinations
  for (const badArgs of [
    ["--host", "claude", "--clean-gemini-dup", "--dry-run"],
    ["--host", "claude", "--profiles", "vanilla,agent-trunk", "--dry-run"],
    ["--host", "agy", "--profiles", "vanilla,agent-trunk", "--dry-run"],
    ["--host", "agy-orchestrator", "--profile", "vanilla", "--dry-run"],
  ]) {
    const res = runBash("bench/run-bench.sh", badArgs);
    assert.equal(res.status, 2, `Expected exit 2 for ${badArgs.join(" ")}, got ${res.status}`);
  }

  // 4. import-local-runs.sh: fail closed on missing explicit path
  {
    const dest = path.join(tmpRoot, "dest-missing");
    const validSuite1 = path.join(BENCH_DIR, "orchestrator-neon-agent-trunk.jsonl");
    const res = runBash("bench/import-local-runs.sh", [
      "--dest-dir", dest,
      "--step1-track-d", path.join(tmpRoot, "nonexistent.jsonl"),
      "--step2-suite1", validSuite1,
    ]);
    assert.equal(res.status, 1, "Expected exit 1 when explicit --step1-track-d does not exist");
  }

  // 5. import-local-runs.sh: never swallow local path leaks even when pre-existing dest file + valid step2 exist
  {
    const dest = path.join(tmpRoot, "dest-leak");
    fs.mkdirSync(dest, { recursive: true });
    fs.writeFileSync(path.join(dest, "orchestrator-neon-track-d-vanilla.jsonl"), '{"mode":"vanilla"}\n');
    const leakySrc = path.join(tmpRoot, "leaky.jsonl");
    fs.writeFileSync(
      leakySrc,
      JSON.stringify({ mode: "vanilla", worktree: "/Users/alice/secret/repo" }) + "\n",
    );
    const validSuite1 = path.join(BENCH_DIR, "orchestrator-neon-agent-trunk.jsonl");
    const res = runBash("bench/import-local-runs.sh", [
      "--dest-dir", dest,
      "--step1-track-d", leakySrc,
      "--step2-suite1", validSuite1,
    ]);
    assert.equal(res.status, 1, "Expected exit 1 on /Users/ path leak without swallowing error");
    assert.match(res.stderr, /contains local filesystem path/);
  }

  // 6. import-local-runs.sh: valid round-trip + latest timestamped directory selection
  {
    const dest = path.join(tmpRoot, "dest-ok");
    const validSuite1 = path.join(BENCH_DIR, "orchestrator-neon-agent-trunk.jsonl");
    if (canTestAutoGlob) {
      fs.mkdirSync(olderAutoDir, { recursive: true });
      fs.mkdirSync(newerAutoDir, { recursive: true });
      fs.writeFileSync(
        path.join(olderAutoDir, "combined-runs-track-d.jsonl"),
        JSON.stringify({ mode: "vanilla", trial: 1, tag: "older" }) + "\n",
      );
      fs.writeFileSync(
        path.join(newerAutoDir, "combined-runs-track-d.jsonl"),
        JSON.stringify({ mode: "vanilla", trial: 1, tag: "newer" }) + "\n" +
          JSON.stringify({ mode: "agent-trunk", trial: 1, tag: "newer" }) + "\n",
      );
      const res = runBash("bench/import-local-runs.sh", [
        "--dest-dir", dest,
        "--step2-suite1", validSuite1,
      ]);
      assert.equal(res.status, 0, `Valid import failed: ${res.stderr}`);
      const importedVanilla = fs.readFileSync(
        path.join(dest, "orchestrator-neon-track-d-vanilla.jsonl"),
        "utf8",
      );
      assert.match(importedVanilla, /"tag":"newer"/, "Expected latest timestamped /tmp directory to win");
      assert.match(res.stdout, /VERDICT: PASS/);
    } else {
      const explicitCombined = path.join(tmpRoot, "combined.jsonl");
      fs.writeFileSync(
        explicitCombined,
        JSON.stringify({ mode: "vanilla", trial: 1 }) + "\n" +
          JSON.stringify({ mode: "agent-trunk", trial: 1 }) + "\n",
      );
      const res = runBash("bench/import-local-runs.sh", [
        "--dest-dir", dest,
        "--step1-track-d", explicitCombined,
        "--step2-suite1", validSuite1,
      ]);
      assert.equal(res.status, 0, `Valid import failed: ${res.stderr}`);
      assert.match(res.stdout, /VERDICT: PASS/);
    }
  }

  console.log("verify-harness.mjs: ALL CLI isolation, flag-validation, and import checks PASSED.");
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  if (canTestAutoGlob) {
    fs.rmSync(olderAutoDir, { recursive: true, force: true });
    fs.rmSync(newerAutoDir, { recursive: true, force: true });
  }
}
