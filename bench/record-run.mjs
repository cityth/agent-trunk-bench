#!/usr/bin/env node
import { execSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { parseAgyStreamList } from "./agy-stream-parser.mjs";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      out[key.slice(2)] = true;
    } else {
      out[key.slice(2)] = val;
      i += 1;
    }
  }
  return out;
}

function measureDiffBloat(baseRef) {
  let raw = "";
  try {
    raw = execSync(`git diff --numstat ${baseRef}`, { encoding: "utf8" });
  } catch {
    return { files: 0, srcAdded: 0, testAdded: 0, docsAdded: 0, totalChurn: 0 };
  }
  let files = 0;
  let srcAdded = 0;
  let testAdded = 0;
  let docsAdded = 0;
  let totalChurn = 0;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const [addedStr, delStr, path] = line.split("\t");
    if (!path || path.startsWith("bench/")) continue;
    const added = Number.parseInt(addedStr, 10) || 0;
    const deleted = Number.parseInt(delStr, 10) || 0;
    files += 1;
    totalChurn += added + deleted;
    if (path.startsWith("src/") || /^track-d\/(apps|packages)\/[^/]+\/src\//.test(path)) {
      srcAdded += added;
    } else if (path.startsWith("tests/") || /^track-d\/(apps|packages)\/[^/]+\/tests\//.test(path)) {
      testAdded += added;
    } else if (path === "README.md" || path.startsWith("docs/") || path.startsWith("track-d/docs/")) {
      docsAdded += added;
    }
  }
  return { files, srcAdded, testAdded, docsAdded, totalChurn };
}

/**
 * Sum added & deleted lines across EVERY commit in (baseRef..HEAD] excluding bench/.
 * Unlike `git diff baseRef..HEAD`, this preserves throwaway lines written in Turn 1
 * and rewritten/deleted in Turn 2+ (a host-agnostic proxy for output token volume).
 */
function measureGrossOutputVolume(baseRef) {
  let raw = "";
  try {
    raw = execSync(`git log --numstat --format= ${baseRef}..HEAD`, { encoding: "utf8" });
  } catch {
    return { grossAdded: 0, grossDeleted: 0, grossTouched: 0, grossAddedBytes: 0 };
  }
  let grossAdded = 0;
  let grossDeleted = 0;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const [addedStr, delStr, path] = parts;
    if (!path || path.startsWith("bench/")) continue;
    grossAdded += Number.parseInt(addedStr, 10) || 0;
    grossDeleted += Number.parseInt(delStr, 10) || 0;
  }

  let grossAddedBytes = 0;
  try {
    const patch = execSync(
      `git log -p --format= --unified=0 ${baseRef}..HEAD -- . ':!bench/'`,
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    for (const line of patch.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) {
        grossAddedBytes += Buffer.byteLength(line.slice(1) + "\n", "utf8");
      }
    }
  } catch {
    grossAddedBytes = 0;
  }

  return {
    grossAdded,
    grossDeleted,
    grossTouched: grossAdded + grossDeleted,
    grossAddedBytes,
  };
}

function measureReworkChurn(turn1Ref) {
  if (!turn1Ref) return 0;
  let raw = "";
  try {
    raw = execSync(`git diff --numstat ${turn1Ref}..HEAD`, { encoding: "utf8" });
  } catch {
    return 0;
  }
  let churn = 0;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    const [addedStr, delStr, path] = line.split("\t");
    if (!path || path.startsWith("bench/")) continue;
    churn += (Number.parseInt(addedStr, 10) || 0) + (Number.parseInt(delStr, 10) || 0);
  }
  return churn;
}

function parseTranscriptIo(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) {
    return { filesRead: null, toolCalls: null };
  }
  const readTools = new Set(["view_file", "Read", "read_file", "cat", "find_by_name", "grep_search"]);
  let filesRead = 0;
  let toolCalls = 0;
  const lines = readFileSync(transcriptPath, "utf8").split("\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      const text = JSON.stringify(obj);
      const name = obj.tool ?? obj.tool_name ?? obj.name ?? "";
      if (name) {
        toolCalls += 1;
        if (readTools.has(name)) filesRead += 1;
      } else if (text.includes('"view_file"') || text.includes('"Read"')) {
        filesRead += 1;
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  return { filesRead, toolCalls };
}

function parseVitestCounts(log) {
  const clean = log.replace(/\x1b\[[0-9;]*m/g, "");
  const testsLine = clean
    .split("\n")
    .reverse()
    .find((line) => /^\s*Tests\s+/.test(line));
  if (!testsLine) return null;
  const passedMatch = /(\d+)\s+passed/.exec(testsLine);
  const totalMatch = /\((\d+)\)/.exec(testsLine);
  if (!totalMatch) return null;
  const passed = passedMatch ? Number.parseInt(passedMatch[1], 10) : 0;
  const total = Number.parseInt(totalMatch[1], 10);
  return { passed, total };
}

function runVitestAcceptance(files, configPath = "bench/vitest.acceptance.config.ts") {
  const r = spawnSync(
    "npx",
    ["vitest", "run", "--config", configPath, ...files],
    { encoding: "utf8" },
  );
  const log = `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim();
  const counts = parseVitestCounts(log);
  const status = r.status === 0 ? "PASS" : "FAIL";
  const label = counts ? `${counts.passed}/${counts.total} ${status}` : status;
  return { ok: r.status === 0, label, log, passed: counts?.passed ?? 0, total: counts?.total ?? 0 };
}

function checkFrozenPublicContract(frozenBaseRef) {
  const touched = new Set();
  const diffRes = spawnSync(
    "git",
    ["diff", "--name-only", `${frozenBaseRef}..HEAD`, "--", "track-d/packages/public-contract/"],
    { encoding: "utf8" },
  );
  if (diffRes.error || diffRes.status !== 0) {
    const detail = (diffRes.error?.message || diffRes.stderr || `exit ${diffRes.status}`).trim();
    return {
      ok: false,
      touched: [],
      error: `git diff failed for frozen-base-ref '${frozenBaseRef}': ${detail}`,
    };
  }
  if (diffRes.stdout) {
    for (const line of diffRes.stdout.split("\n")) {
      if (line.trim()) touched.add(line.trim());
    }
  }
  const statusRes = spawnSync(
    "git",
    ["status", "--porcelain", "--", "track-d/packages/public-contract/"],
    { encoding: "utf8" },
  );
  if (statusRes.error || statusRes.status !== 0) {
    const detail = (statusRes.error?.message || statusRes.stderr || `exit ${statusRes.status}`).trim();
    return {
      ok: false,
      touched: [],
      error: `git status failed for frozen contract check: ${detail}`,
    };
  }
  if (statusRes.stdout) {
    for (const line of statusRes.stdout.split("\n")) {
      if (line.trim()) touched.add(line.trim());
    }
  }
  return { ok: touched.size === 0, touched: [...touched], error: null };
}

function runTrackDAcceptance(files, frozenBaseRef) {
  const frozen = checkFrozenPublicContract(frozenBaseRef);
  if (!frozen.ok) {
    if (frozen.error) {
      return {
        ok: false,
        label: "0/1 FAIL (FROZEN_CONTRACT_CHECK_ERROR)",
        log: `FROZEN CONTRACT CHECK FAILED (fail-closed): ${frozen.error}`,
        passed: 0,
        total: 1,
      };
    }
    return {
      ok: false,
      label: "0/1 FAIL (FROZEN_CONTRACT_VIOLATED)",
      log: `FROZEN CONTRACT VIOLATION: track-d/packages/public-contract/ was modified:\n${frozen.touched.join("\n")}`,
      passed: 0,
      total: 1,
    };
  }
  return runVitestAcceptance(files, "bench/vitest.track-d.acceptance.config.ts");
}

function gradeTask(task, frozenBaseRef) {
  if (task === "pr0" || task === "pr4") {
    return { ok: true, label: "RUBRIC", log: `Task '${task}' uses manual/rubric + test verification.`, passed: 0, total: 0 };
  }
  if (task === "task1" || task === "pr2") {
    const r = spawnSync("node", ["bench/acceptance/task1.check.mjs"], { encoding: "utf8" });
    return {
      ok: r.status === 0,
      label: r.status === 0 ? "PASS" : "FAIL",
      log: (r.stdout + r.stderr).trim(),
      passed: r.status === 0 ? 1 : 0,
      total: 1,
    };
  }
  if (task === "task2" || task === "pr1") {
    return runVitestAcceptance(["bench/acceptance/task2.acceptance.test.ts"]);
  }
  if (task === "task3") {
    return runVitestAcceptance(["bench/acceptance/task3.acceptance.test.ts"]);
  }
  if (task === "pr3") {
    return runVitestAcceptance([
      "bench/acceptance/task3.acceptance.test.ts",
      "bench/acceptance/seq-pr3-cross-feature.acceptance.test.ts",
    ]);
  }
  if (task === "v2-pr1") {
    return runVitestAcceptance(["bench/acceptance/seq-v2-pr1.acceptance.test.ts"]);
  }
  if (task === "v2-pr2") {
    return runVitestAcceptance(["bench/acceptance/seq-v2-pr2.acceptance.test.ts"]);
  }
  if (task === "v2-pr3") {
    return runVitestAcceptance([
      "bench/acceptance/seq-v2-pr1.acceptance.test.ts",
      "bench/acceptance/seq-v2-pr2.acceptance.test.ts",
      "bench/acceptance/seq-v2-pr3.acceptance.test.ts",
    ]);
  }
  if (task === "track-d-pr1") {
    return runTrackDAcceptance(["bench/acceptance/track-d-pr1.acceptance.test.ts"], frozenBaseRef);
  }
  if (task === "track-d-pr2") {
    return runTrackDAcceptance(
      [
        "bench/acceptance/track-d-pr1.acceptance.test.ts",
        "bench/acceptance/track-d-pr2.acceptance.test.ts",
      ],
      frozenBaseRef,
    );
  }
  if (task === "track-d-pr3") {
    return runTrackDAcceptance(
      [
        "bench/acceptance/track-d-pr1.acceptance.test.ts",
        "bench/acceptance/track-d-pr2.acceptance.test.ts",
        "bench/acceptance/track-d-pr3.acceptance.test.ts",
      ],
      frozenBaseRef,
    );
  }
  throw new Error(
    `Unknown --task ${task}. Expected pr0..pr4|task1..task3|v2-pr1..v2-pr3|track-d-pr1..track-d-pr3.`,
  );
}

function readClaudeJsonList(pathsCsv) {
  const paths = pathsCsv
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  const sum = { input: 0, cacheCreate: 0, cacheRead: 0, output: 0, thinking: 0, costUsd: 0, seconds: 0, numTurns: 0, filesRead: null };
  for (const path of paths) {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    const usage = raw.usage ?? {};
    sum.input += Number(usage.input_tokens ?? 0);
    sum.cacheCreate += Number(usage.cache_creation_input_tokens ?? 0);
    sum.cacheRead += Number(usage.cache_read_input_tokens ?? 0);
    sum.output += Number(usage.output_tokens ?? 0);
    sum.costUsd += Number(raw.total_cost_usd ?? raw.cost_usd ?? 0);
    sum.seconds += raw.duration_ms ? Math.round(Number(raw.duration_ms) / 1000) : 0;
    sum.numTurns += Number(raw.num_turns ?? 0);
  }
  return sum;
}

const args = parseArgs(process.argv.slice(2));
const task = args.task;
const mode = args.mode;
const host = args.host ?? "antigravity";
const model = args.model ?? "unknown";
const swarm = Boolean(args.swarm);
const baseRef = args["base-ref"] ?? "HEAD~1";
const frozenBaseRef = args["frozen-base-ref"] ?? baseRef;
const trial = Number(args.trial ?? 1);

if (!task || !mode) {
  console.error(
    "Usage: node bench/record-run.mjs --task <pr0..pr4|task1..task3|v2-pr1..v2-pr3|track-d-pr1..track-d-pr3> --mode <vanilla|heavy|agent-trunk> " +
      "[--trial 1] [--host antigravity|antigravity-cli|claude-code] [--model <name>] [--swarm] [--base-ref HEAD~1] [--frozen-base-ref <ref>] [--turn1-ref <ref>] " +
      "[--rework 0] [--rework-churn 0] [--files-read N] [--tool-calls N] [--transcript path.jsonl] " +
      "[--turn1-passed N] [--turn1-total N] [--defects-caught N] " +
      "[--claude-json a.json[,b.json] | --agy-stream a.ndjson[,b.ndjson] | --input N --cache-read N --output N --thinking N --cost 0.12 --seconds 45] " +
      "[--results-file path.md] [--jsonl-out path.jsonl] [--append]",
  );
  process.exit(2);
}

const metrics = args["claude-json"]
  ? readClaudeJsonList(args["claude-json"])
  : args["agy-stream"]
    ? parseAgyStreamList(args["agy-stream"])
    : {
        input: Number(args.input ?? 0),
        cacheCreate: Number(args["cache-create"] ?? 0),
        cacheRead: Number(args["cache-read"] ?? 0),
        output: Number(args.output ?? 0),
        thinking: Number(args.thinking ?? 0),
        costUsd: Number(args.cost ?? 0),
        seconds: Number(args.seconds ?? 0),
        numTurns: Number(args["tool-calls"] ?? 0),
        filesRead: null,
      };
if (args.seconds !== undefined) {
  metrics.seconds = Number(args.seconds);
}

const transcriptIo = parseTranscriptIo(args.transcript);
const filesRead =
  args["files-read"] !== undefined
    ? Number(args["files-read"])
    : metrics.filesRead !== null
      ? metrics.filesRead
      : transcriptIo.filesRead;
const toolCalls =
  args["tool-calls"] !== undefined
    ? Number(args["tool-calls"])
    : transcriptIo.toolCalls ?? (metrics.numTurns > 0 ? metrics.numTurns : null);

const isV2 = task.startsWith("v2-") || task.startsWith("track-d-");
const rework = Number(args.rework ?? 0);
const reworkChurn = args["turn1-ref"]
  ? measureReworkChurn(args["turn1-ref"])
  : Number(args["rework-churn"] ?? 0);
const bloat = measureDiffBloat(baseRef);
const gross = measureGrossOutputVolume(baseRef);
const ratioNum = bloat.srcAdded > 0 ? bloat.testAdded / bloat.srcAdded : null;
const ratioStr = ratioNum !== null ? `${ratioNum.toFixed(2)}x` : "N/A";
const grade = gradeTask(task, frozenBaseRef);
const date = new Date().toISOString().slice(0, 10);
const totalInput = metrics.input + metrics.cacheCreate + metrics.cacheRead;
const grossKb = (gross.grossAddedBytes / 1024).toFixed(1);
const ioStr =
  filesRead !== null || toolCalls !== null
    ? `${gross.grossAdded} LOC (${grossKb} KB) / R:${filesRead ?? "-"} T:${toolCalls ?? "-"}`
    : `${gross.grossAdded} LOC (${grossKb} KB)`;
const displayModel = swarm ? `${model} (+/swarm)` : model;

const row = isV2
  ? `| ${date} | T${trial} | ${task} | ${mode} | ${host} | ${displayModel} | ` +
    `${totalInput.toLocaleString("en-US")} (fresh ${metrics.input.toLocaleString("en-US")} / cache ${metrics.cacheRead.toLocaleString("en-US")}) | ` +
    `${metrics.output.toLocaleString("en-US")} | $${metrics.costUsd.toFixed(4)} | ${metrics.seconds}s | ${rework} | ${reworkChurn} | ` +
    `${ioStr} | ${bloat.files}f (+${bloat.srcAdded} src / +${bloat.testAdded} test, ${ratioStr}) | ${grade.label} |`
  : `| ${date} | ${task} | ${mode} | ${host} | ${displayModel} | ` +
    `${totalInput.toLocaleString("en-US")} (fresh ${metrics.input.toLocaleString("en-US")} / cache ${metrics.cacheRead.toLocaleString("en-US")}) | ` +
    `${metrics.output.toLocaleString("en-US")} | $${metrics.costUsd.toFixed(4)} | ${metrics.seconds}s | ${rework} | ` +
    `${bloat.files}f (+${bloat.srcAdded} src / +${bloat.testAdded} test / +${bloat.docsAdded} docs) | ${grade.label} |`;

const resultsFile = args["results-file"] ?? (isV2 ? "bench/results-v2.md" : "bench/results.md");

console.log(grade.log);
console.log("\nResult Row:");
console.log(row);
if (Array.isArray(metrics.modelsObserved) && metrics.modelsObserved.length > 0) {
  console.log(`Models observed: ${metrics.modelsObserved.join(", ")}`);
}

if (args.append) {
  appendFileSync(resultsFile, `${row}\n`, "utf8");
  console.log(`\nAppended to ${resultsFile}`);
}

if (args["jsonl-out"]) {
  const record = {
    date,
    trial,
    task,
    mode,
    host,
    model,
    ...(swarm ? { swarm: true } : {}),
    inputTokens: totalInput,
    freshInputTokens: metrics.input,
    cacheReadTokens: metrics.cacheRead,
    outputTokens: metrics.output,
    thinkingTokens: metrics.thinking ?? 0,
    costUsd: metrics.costUsd,
    seconds: metrics.seconds,
    reworkTurns: rework,
    reworkChurn,
    grossAddedLoc: gross.grossAdded,
    grossDeletedLoc: gross.grossDeleted,
    grossTouchedLoc: gross.grossTouched,
    grossAddedBytes: gross.grossAddedBytes,
    filesRead,
    toolCalls,
    filesChanged: bloat.files,
    srcAdded: bloat.srcAdded,
    testAdded: bloat.testAdded,
    docsAdded: bloat.docsAdded,
    testToSrcRatio: ratioNum,
    turn1Passed: args["turn1-passed"] !== undefined ? Number(args["turn1-passed"]) : rework === 0 ? grade.passed : null,
    turn1Total: args["turn1-total"] !== undefined ? Number(args["turn1-total"]) : rework === 0 ? grade.total : null,
    finalPassed: grade.passed,
    finalTotal: grade.total,
    finalOk: grade.ok,
    defectsCaught: Number(args["defects-caught"] ?? 0),
  };
  if (Array.isArray(metrics.modelsObserved) && metrics.modelsObserved.length > 0) {
    record.modelsObserved = metrics.modelsObserved;
  }
  if (metrics.modelBreakdown && Object.keys(metrics.modelBreakdown).length > 0) {
    record.modelBreakdown = metrics.modelBreakdown;
  }
  if (Array.isArray(metrics.subagentCalls) && metrics.subagentCalls.length > 0) {
    record.subagentCalls = metrics.subagentCalls;
  }
  if (metrics.swarmSummary) {
    record.swarmSummary = metrics.swarmSummary;
  }
  appendFileSync(args["jsonl-out"], `${JSON.stringify(record)}\n`, "utf8");
  console.log(`Appended JSONL record to ${args["jsonl-out"]}`);
}
process.exit(grade.ok ? 0 : 1);
