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
  {
    const dryOut = path.join(tmpRoot, "swarm-dry");
    const res = runBash("bench/run-bench.sh", [
      "--host", "agy-swarm", "--suite", "suite-2",
      "--profiles", "vanilla,agent-trunk",
      "--compare-baseline", "gemini-4-neon-high",
      "--trials", "1", "--clean-gemini-dup", "--out-dir", dryOut, "--dry-run",
    ]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /vanilla gemini-pro-orchestrator-neon.*--swarm.*--isolate-global/);
    assert.match(res.stdout, /agent-trunk gemini-pro-orchestrator-neon.*--swarm.*--clean-gemini-dup/);
    assert.match(res.stdout, /agent-trunk gemini-4-neon-high.*--swarm.*--clean-gemini-dup/);
    const snap = fs.readFileSync(path.join(dryOut, "env-snapshot.txt"), "utf8");
    assert.match(snap, /Swarm:\s+1/);
  }
  {
    const res = runBash("bench/run-bench.sh", [
      "--host", "agy", "--swarm", "--suite", "suite-2", "--profile", "agent-trunk",
      "--model", "gemini-4-neon-high", "--print-timeout", "0", "--clean-gemini-dup", "--dry-run",
    ]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /run-agy-sequence-v2\.sh.*agent-trunk gemini-4-neon-high.*--swarm.*--print-timeout 0.*--clean-gemini-dup/);
  }

  // 3. run-bench.sh & sub-runners: fail closed (exit 2) on incompatible options and missing option values
  for (const badArgs of [
    ["--host", "claude", "--clean-gemini-dup", "--dry-run"],
    ["--host", "claude", "--profiles", "vanilla,agent-trunk", "--dry-run"],
    ["--host", "claude", "--swarm", "--dry-run"],
    ["--host", "claude", "--print-timeout", "0", "--dry-run"],
    ["--host", "agy", "--profiles", "vanilla,agent-trunk", "--dry-run"],
    ["--host", "agy", "--compare-baseline", "gemini-4-neon-high", "--dry-run"],
    ["--host", "agy-orchestrator", "--profile", "vanilla", "--dry-run"],
    ["--host", "agy-swarm", "--profile", "vanilla", "--dry-run"],
    ["--host", "agy", "--print-timeout", "--swarm"],
  ]) {
    const res = runBash("bench/run-bench.sh", badArgs);
    assert.equal(res.status, 2, `Expected exit 2 for ${badArgs.join(" ")}, got ${res.status}`);
  }
  for (const [script, badArgs] of [
    ["bench/run-agy-sequence-v2.sh", ["vanilla", "default", "main", "--print-timeout"]],
    ["bench/run-agy-sequence-v2.sh", ["vanilla", "default", "main", "--print-timeout", "--swarm"]],
    ["bench/run-agy-orchestrator-bench.sh", ["--print-timeout"]],
    ["bench/run-agy-orchestrator-bench.sh", ["--print-timeout", "--swarm"]],
  ]) {
    const res = runBash(script, badArgs);
    assert.equal(res.status, 2, `Expected exit 2 for ${script} ${badArgs.join(" ")}, got ${res.status}`);
    assert.match(res.stderr, /requires a non-empty value/, `Expected error message for ${script} ${badArgs.join(" ")}`);
  }

  // 4. agy-stream-parser.mjs & summarize-runs.mjs: Swarm worker transcript attribution, sanitization & non-collision
  {
    const fakeBrain = path.join(tmpRoot, "brain");
    const parentConv = "11111111-1111-1111-1111-111111111111";
    const workerConvA = "22222222-2222-2222-2222-222222222222";
    const workerConvB = "33333333-3333-3333-3333-333333333333";
    const parentLogDir = path.join(fakeBrain, parentConv, ".system_generated", "logs");
    const workerLogDirA = path.join(fakeBrain, workerConvA, ".system_generated", "logs");
    const workerLogDirB = path.join(fakeBrain, workerConvB, ".system_generated", "logs");
    fs.mkdirSync(parentLogDir, { recursive: true });
    fs.mkdirSync(workerLogDirA, { recursive: true });
    fs.mkdirSync(workerLogDirB, { recursive: true });

    fs.writeFileSync(
      path.join(parentLogDir, "transcript.jsonl"),
      JSON.stringify({ model: "gemini-4-neon-high", input_tokens: 2000, cache_read_tokens: 500, output_tokens: 400 }) + "\n",
    );
    const workerTranscriptA = path.join(workerLogDirA, "transcript.jsonl");
    fs.writeFileSync(
      workerTranscriptA,
      JSON.stringify({ model: "gemini-4-hydrogen-high", input_tokens: 1500, cache_read_tokens: 500, output_tokens: 250 }) + "\n" +
        JSON.stringify({ model: "gemini-4-neon-high", input_tokens: 1200, cache_read_tokens: 200, output_tokens: 300 }) + "\n",
    );
    const workerTranscriptB = path.join(workerLogDirB, "transcript.jsonl");
    fs.writeFileSync(
      workerTranscriptB,
      JSON.stringify({ model: "gemini-4-hydrogen-high", input_tokens: 900, cache_read_tokens: 100, output_tokens: 150 }) + "\n",
    );

    // 4a. Same-named distinct workers + local workspace path sanitization + transcript-path deduplication
    const streamPath = path.join(tmpRoot, "swarm-turn1.ndjson");
    const streamLines = [
      { event: "init", conversation_id: parentConv, init: { model: "gemini-pro-orchestrator-neon" } },
      {
        event: "step_update",
        step_update: {
          conversation_id: parentConv,
          step_index: 1,
          state: "DONE",
          step_type: "tool",
          tool_name: "swarm",
          tool_info: {
            name: "swarm",
            parameters: { action: "add", name: "impl", workspace: "share" },
            output: JSON.stringify({ name: "impl", conversationId: workerConvA }),
          },
        },
      },
      {
        event: "step_update",
        step_update: {
          conversation_id: parentConv,
          step_index: 2,
          state: "DONE",
          step_type: "tool",
          tool_name: "swarm",
          tool_info: {
            name: "swarm",
            parameters: { action: "add", name: "impl", workspace: "/Users/alice/repo/.worktrees/impl-2" },
            output: JSON.stringify({ name: "impl", conversationId: workerConvB, workspace: "/Users/alice/repo/.worktrees/impl-2" }),
          },
        },
      },
      {
        event: "step_update",
        step_update: {
          conversation_id: parentConv,
          step_index: 3,
          state: "DONE",
          step_type: "tool",
          tool_name: "swarm",
          tool_info: {
            name: "swarm",
            parameters: { action: "status" },
            output: JSON.stringify([
              { name: "coordinator", conversationId: parentConv, state: "working" },
              { name: "impl", conversationId: workerConvA, transcript: workerTranscriptA, state: "waiting" },
              { name: "impl-dup-transcript", transcript: workerTranscriptA, state: "waiting" },
            ]),
          },
        },
      },
      {
        event: "result",
        result: {
          conversation_id: parentConv,
          duration_seconds: 42,
          usage: { input_tokens: 2000, cache_read_tokens: 500, output_tokens: 400 },
        },
      },
    ];
    fs.writeFileSync(streamPath, streamLines.map((o) => JSON.stringify(o)).join("\n") + "\n");

    // 4b. Plain-text output after `swarm add` (without convId): coordinator convId listed first must NOT hijack worker[0]
    const plainStreamPath = path.join(tmpRoot, "swarm-plain.ndjson");
    const plainLines = [
      { event: "init", conversation_id: parentConv, init: { model: "gemini-pro-orchestrator-neon" } },
      {
        event: "step_update",
        step_update: {
          conversation_id: parentConv,
          step_index: 1,
          state: "DONE",
          step_type: "tool",
          tool_name: "swarm",
          tool_info: {
            name: "swarm",
            parameters: { action: "add", name: "impl", workspace: "share" },
            output: "spawned worker impl",
          },
        },
      },
      {
        event: "step_update",
        step_update: {
          conversation_id: parentConv,
          step_index: 2,
          state: "DONE",
          step_type: "tool",
          tool_name: "swarm",
          tool_info: {
            name: "swarm",
            parameters: { action: "status" },
            output: `coordinator conversation_id: ${parentConv}.\nworkerA conversation_id: ${workerConvA}.\nworkerB conversation_id: ${workerConvB}.`,
          },
        },
      },
      {
        event: "step_update",
        step_update: {
          conversation_id: parentConv,
          step_index: 3,
          state: "DONE",
          step_type: "tool",
          tool_name: "manage_task",
          tool_info: { name: "manage_task", parameters: { Action: "list" }, output: "[]" },
        },
      },
      {
        event: "result",
        result: { conversation_id: parentConv, duration_seconds: 10, usage: { input_tokens: 500, output_tokens: 100 } },
      },
    ];
    fs.writeFileSync(plainStreamPath, plainLines.map((o) => JSON.stringify(o)).join("\n") + "\n");

    const prevBrain = process.env.AGY_BRAIN_DIR;
    process.env.AGY_BRAIN_DIR = fakeBrain;
    try {
      const { parseAgyStreamList } = await import("./agy-stream-parser.mjs");
      const parsed = parseAgyStreamList([streamPath]);
      assert.ok(parsed.swarmSummary, "Expected swarmSummary to be populated");
      assert.equal(parsed.swarmSummary.toolCalls, 3);
      assert.equal(parsed.swarmSummary.workersSpawned, 2, "Same-named distinct workers preserved & transcript-only duplicate deduped");
      assert.deepEqual(parsed.swarmSummary.workspaces, ["custom", "share"]);
      assert.equal(parsed.swarmSummary.workerModelBreakdown["gemini-4-hydrogen-high"].steps, 2);
      assert.equal(parsed.swarmSummary.workerModelBreakdown["gemini-4-neon-high"].steps, 1);
      assert.equal(parsed.subagentCalls.length, 2);
      assert.equal(parsed.subagentCalls[0].outputTokens, 550);
      assert.equal(parsed.subagentCalls[1].outputTokens, 150);
      assert.doesNotMatch(JSON.stringify(parsed.subagentCalls), /transcript\.jsonl|\/Users\//, "No local paths leaked in subagentCalls");
      assert.doesNotMatch(JSON.stringify(parsed.swarmSummary), /\/Users\//, "No local paths leaked in swarmSummary");

      const parsedPlain = parseAgyStreamList([plainStreamPath]);
      assert.equal(parsedPlain.swarmSummary.workersSpawned, 2, "Coordinator excluded and both plain-text workers kept");
      assert.equal(parsedPlain.subagentCalls.length, 2);
      assert.equal(parsedPlain.subagentCalls[0].role, "impl", "worker[0] role preserved when coordinator convId appears first in plain text");
      assert.equal(parsedPlain.subagentCalls[0].workspace, "share", "worker[0] workspace preserved");
      assert.equal(parsedPlain.subagentCalls[0].conversationId, workerConvA, "Trailing period stripped from conversationId");
      assert.equal(parsedPlain.subagentCalls[1].conversationId, workerConvB);
      assert.equal(parsedPlain.subagentCalls[0].outputTokens, 550);
      assert.equal(parsedPlain.subagentCalls[1].outputTokens, 150);

      const synthJsonlA = path.join(tmpRoot, "compare-a.jsonl");
      const synthJsonlB = path.join(tmpRoot, "compare-b.jsonl");
      const baseRec = {
        trial: 1, task: "track-d-pr1", mode: "vanilla", model: "gemini-pro-orchestrator-neon",
        inputTokens: 1000, outputTokens: 200, seconds: 30, reworkTurns: 0, reworkChurn: 0,
        grossAddedLoc: 100, grossAddedBytes: 2048, srcAdded: 60, testAdded: 40, turn1Passed: 1, turn1Total: 1,
      };
      const swarmRec = {
        ...baseRec,
        swarm: true,
        swarmSummary: parsed.swarmSummary,
        subagentCalls: parsed.subagentCalls,
      };
      fs.writeFileSync(synthJsonlA, JSON.stringify(baseRec) + "\n" + JSON.stringify(swarmRec) + "\n");
      fs.writeFileSync(synthJsonlB, JSON.stringify(swarmRec) + "\n");
      const sumRes = spawnSync("node", [path.join(BENCH_DIR, "summarize-runs.mjs"), synthJsonlA, synthJsonlB], { encoding: "utf8" });
      assert.equal(sumRes.status, 0, sumRes.stderr);
      assert.match(sumRes.stdout, /`gemini-pro-orchestrator-neon` \| 1 \|/);
      assert.match(sumRes.stdout, /`gemini-pro-orchestrator-neon \(\+\/swarm\)` \| 2 \|/, "Separate trial:1 files must count as N=2, not sum into N=1");
      assert.match(sumRes.stdout, /## Swarm Worker Observed Model Breakdown/);
    } finally {
      if (prevBrain === undefined) delete process.env.AGY_BRAIN_DIR;
      else process.env.AGY_BRAIN_DIR = prevBrain;
    }
  }

  // 5. import-local-runs.sh: fail closed on missing explicit path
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

  // 6. import-local-runs.sh: never swallow local path leaks even when pre-existing dest file + valid step2 exist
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

  // 7. import-local-runs.sh: valid round-trip + latest timestamped directory selection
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

  // 8. import-local-runs.sh: --swarm-only / --swarm-track-d trial renumbering & fail-closed path leak guard
  {
    const dest = path.join(tmpRoot, "dest-swarm");
    const sw1 = path.join(tmpRoot, "swarm-run1.jsonl");
    const sw2 = path.join(tmpRoot, "swarm-run2.jsonl");
    const swLeaky = path.join(tmpRoot, "swarm-leaky.jsonl");
    const mkRow = (mode, task, model = "gemini-pro-orchestrator-neon") => ({
      trial: 1, task, mode, model, swarm: true,
      inputTokens: 1000, outputTokens: 200, seconds: 30, reworkTurns: 0, reworkChurn: 0,
      grossAddedLoc: 100, grossAddedBytes: 2048, srcAdded: 60, testAdded: 40, turn1Passed: 1, turn1Total: 1,
    });
    fs.writeFileSync(
      sw1,
      JSON.stringify(mkRow("vanilla", "track-d-pr1")) + "\n" +
        JSON.stringify(mkRow("agent-trunk", "track-d-pr1")) + "\n",
    );
    fs.writeFileSync(
      sw2,
      JSON.stringify(mkRow("vanilla", "track-d-pr1")) + "\n" +
        JSON.stringify(mkRow("agent-trunk", "track-d-pr1", "gemini-4-neon-high")) + "\n",
    );
    fs.writeFileSync(
      swLeaky,
      JSON.stringify({ ...mkRow("vanilla", "track-d-pr1"), leak: "/Users/alice/tmp" }) + "\n",
    );

    const resOk = runBash("bench/import-local-runs.sh", [
      "--dest-dir", dest, "--swarm-only",
      "--swarm-track-d", sw1, "--swarm-track-d", sw2,
    ]);
    assert.equal(resOk.status, 0, `Swarm import failed: ${resOk.stderr}`);
    const vanRows = fs
      .readFileSync(path.join(dest, "orchestrator-neon-track-d-swarm-vanilla.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.deepEqual(vanRows.map((r) => r.trial), [1, 2], "Separate trial:1 files must be renumbered sequentially 1..N");
    assert.ok(fs.existsSync(path.join(dest, "orchestrator-neon-track-d-swarm-agent-trunk.jsonl")));
    assert.ok(fs.existsSync(path.join(dest, "gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl")));

    const resLeak = runBash("bench/import-local-runs.sh", [
      "--dest-dir", path.join(tmpRoot, "dest-swarm-leak"), "--swarm-only",
      "--swarm-track-d", swLeaky,
    ]);
    assert.equal(resLeak.status, 1, "Expected exit 1 on path leak in --swarm-track-d");
    assert.match(resLeak.stderr, /contains local filesystem path/);
  }

  console.log("verify-harness.mjs: ALL CLI isolation, flag-validation, Swarm parser, and import checks PASSED.");
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  if (canTestAutoGlob) {
    fs.rmSync(olderAutoDir, { recursive: true, force: true });
    fs.rmSync(newerAutoDir, { recursive: true, force: true });
  }
}
