#!/usr/bin/env node
/**
 * Mechanical Rollback Gate for agent-trunk subtraction experiments (Step 2+).
 * Compares a baseline JSONL (e.g., old agent-trunk) against a candidate JSONL
 * (e.g., subtracted new agent-trunk) and fails closed (exit 1) if any quality
 * guardrail regresses:
 *   1. Turn 1 First-Pass Rate drops below baseline
 *   2. Rework Turns / Run increases above baseline
 *   3. Net test/src ratio worsens beyond allowed tolerance (default +15%)
 *   4. Independent audit dispatches disappear when baseline recorded them
 *
 * Usage:
 *   node bench/check-regression.mjs <baseline.jsonl> <candidate.jsonl> [--mode agent-trunk] [--max-test-ratio-increase 0.15]
 */
import { readFileSync } from "node:fs";

function parseArgs(argv) {
  const positional = [];
  const opts = {
    mode: "agent-trunk",
    maxTestRatioIncrease: 0.15,
    requireAudit: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--mode") {
      opts.mode = argv[++i] ?? "agent-trunk";
    } else if (a === "--max-test-ratio-increase") {
      opts.maxTestRatioIncrease = Number(argv[++i] ?? "0.15");
    } else if (a === "--require-audit") {
      opts.requireAudit = true;
    } else if (a === "-h" || a === "--help") {
      console.log(
        "Usage: node bench/check-regression.mjs <baseline.jsonl> <candidate.jsonl> [--mode agent-trunk] [--max-test-ratio-increase 0.15] [--require-audit]",
      );
      process.exit(0);
    } else if (!a.startsWith("--")) {
      positional.push(a);
    } else {
      console.error(`Unknown option: ${a}`);
      process.exit(2);
    }
  }
  return { positional, opts };
}

function loadRecords(filePath, modeFilter) {
  const lines = readFileSync(filePath, "utf8").split("\n").filter((l) => l.trim().length > 0);
  const all = lines.map((l) => JSON.parse(l));
  if (!modeFilter || modeFilter === "all") return all;
  return all.filter((r) => r.mode === modeFilter);
}

function mean(arr) {
  const valid = arr.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (valid.length === 0) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function aggregate(records) {
  const byTrial = new Map();
  for (const r of records) {
    const key = `${r.model ?? "unknown"}\t${r.trial ?? 1}`;
    if (!byTrial.has(key)) byTrial.set(key, []);
    byTrial.get(key).push(r);
  }

  const trials = [];
  let totalSubagentCalls = 0;
  let auditCalls = 0;
  let consistencyCalls = 0;

  for (const rows of byTrial.values()) {
    const t1Pass = rows.reduce((s, r) => s + (r.turn1Passed ?? 0), 0);
    const t1Tot = rows.reduce((s, r) => s + (r.turn1Total ?? 0), 0);
    const srcSum = rows.reduce((s, r) => s + (r.srcAdded ?? 0), 0);
    const testSum = rows.reduce((s, r) => s + (r.testAdded ?? 0), 0);

    for (const r of rows) {
      if (Array.isArray(r.subagentCalls)) {
        for (const call of r.subagentCalls) {
          totalSubagentCalls += 1;
          const role = String(call.role ?? call.toolName ?? "");
          if (/audit/i.test(role)) auditCalls += 1;
          if (/consisten/i.test(role)) consistencyCalls += 1;
        }
      }
    }

    trials.push({
      t1Rate: t1Tot > 0 ? (t1Pass / t1Tot) * 100 : null,
      reworkTurns: rows.reduce((s, r) => s + (r.reworkTurns ?? 0), 0),
      reworkChurn: rows.reduce((s, r) => s + (r.reworkChurn ?? 0), 0),
      grossLoc: rows.reduce((s, r) => s + (r.grossAddedLoc ?? 0), 0),
      grossKb: rows.reduce((s, r) => s + (r.grossAddedBytes ?? 0), 0) / 1024,
      testRatio: srcSum > 0 ? testSum / srcSum : null,
      inputTokens: rows.reduce((s, r) => s + (r.inputTokens ?? 0), 0),
      outputTokens: rows.reduce((s, r) => s + (r.outputTokens ?? 0), 0),
      thinkingTokens: rows.reduce((s, r) => s + (r.thinkingTokens ?? 0), 0),
      toolCalls: rows.some((r) => typeof r.toolCalls === "number")
        ? rows.reduce((s, r) => s + (r.toolCalls ?? 0), 0)
        : null,
      seconds: rows.reduce((s, r) => s + (r.seconds ?? 0), 0),
    });
  }

  return {
    trialCount: trials.length,
    prCount: records.length,
    t1Rate: mean(trials.map((t) => t.t1Rate)),
    reworkTurns: mean(trials.map((t) => t.reworkTurns)),
    reworkChurn: mean(trials.map((t) => t.reworkChurn)),
    grossLoc: mean(trials.map((t) => t.grossLoc)),
    grossKb: mean(trials.map((t) => t.grossKb)),
    testRatio: mean(trials.map((t) => t.testRatio)),
    inputTokens: mean(trials.map((t) => t.inputTokens)),
    outputTokens: mean(trials.map((t) => t.outputTokens)),
    thinkingTokens: mean(trials.map((t) => t.thinkingTokens)),
    toolCalls: mean(trials.map((t) => t.toolCalls)),
    seconds: mean(trials.map((t) => t.seconds)),
    totalSubagentCalls,
    auditCalls,
    consistencyCalls,
  };
}

function fmtDelta(baseVal, candVal, digits = 1, suffix = "") {
  if (baseVal === null || candVal === null) return "N/A";
  const diff = candVal - baseVal;
  const sign = diff > 0 ? "+" : "";
  if (baseVal === 0) {
    return diff === 0 ? `${sign}${diff.toFixed(digits)}${suffix} (0.0%)` : `${sign}${diff.toFixed(digits)}${suffix} (n/a)`;
  }
  const pct = ((diff / baseVal) * 100).toFixed(1);
  return `${sign}${diff.toFixed(digits)}${suffix} (${diff > 0 ? "+" : ""}${pct}%)`;
}

function fmtNum(val, digits = 1, suffix = "") {
  if (val === null || val === undefined) return "N/A";
  return `${val.toFixed(digits)}${suffix}`;
}

const { positional, opts } = parseArgs(process.argv.slice(2));
if (positional.length !== 2) {
  console.error(
    "Usage: node bench/check-regression.mjs <baseline.jsonl> <candidate.jsonl> [--mode agent-trunk] [--max-test-ratio-increase 0.15] [--require-audit]",
  );
  process.exit(2);
}
if (!Number.isFinite(opts.maxTestRatioIncrease) || opts.maxTestRatioIncrease < 0) {
  console.error(`Error: --max-test-ratio-increase must be a non-negative number (got '${opts.maxTestRatioIncrease}').`);
  process.exit(2);
}

const [baselinePath, candidatePath] = positional;
const baseRecords = loadRecords(baselinePath, opts.mode);
const candRecords = loadRecords(candidatePath, opts.mode);

if (baseRecords.length === 0) {
  console.error(`Error: no records found in baseline ${baselinePath} for mode='${opts.mode}'.`);
  process.exit(2);
}
if (candRecords.length === 0) {
  console.error(`Error: no records found in candidate ${candidatePath} for mode='${opts.mode}'.`);
  process.exit(2);
}

const base = aggregate(baseRecords);
const cand = aggregate(candRecords);

const failures = [];

if (base.t1Rate !== null && cand.t1Rate !== null && cand.t1Rate + 1e-9 < base.t1Rate) {
  failures.push(
    `Turn 1 First-Pass Rate regressed: ${cand.t1Rate.toFixed(1)}% < baseline ${base.t1Rate.toFixed(1)}%`,
  );
}

if (base.reworkTurns !== null && cand.reworkTurns !== null && cand.reworkTurns > base.reworkTurns + 1e-9) {
  failures.push(
    `Rework Turns / Run regressed: ${cand.reworkTurns.toFixed(2)} > baseline ${base.reworkTurns.toFixed(2)}`,
  );
}

if (base.testRatio !== null && cand.testRatio !== null) {
  const maxAllowed = base.testRatio * (1 + opts.maxTestRatioIncrease);
  if (cand.testRatio > maxAllowed + 1e-9) {
    failures.push(
      `Net test/src ratio regressed: ${cand.testRatio.toFixed(2)}x > allowed ${maxAllowed.toFixed(2)}x (baseline ${base.testRatio.toFixed(2)}x + ${(opts.maxTestRatioIncrease * 100).toFixed(0)}%)`,
    );
  }
}

if ((opts.requireAudit || base.auditCalls > 0) && cand.auditCalls === 0) {
  failures.push(
    `Independent audit dispatches dropped to 0 (baseline had ${base.auditCalls} audit calls across ${base.prCount} PRs)`,
  );
}

console.log(`# Step 2 Rollback Gate Report (mode: ${opts.mode})\n`);
console.log(`- Baseline:  \`${baselinePath}\` (${base.trialCount} trials / ${base.prCount} PRs)`);
console.log(`- Candidate: \`${candidatePath}\` (${cand.trialCount} trials / ${cand.prCount} PRs)\n`);
console.log("| Metric | Baseline | Candidate | Delta |");
console.log("| :--- | ---: | ---: | ---: |");
console.log(`| Turn 1 First-Pass Rate | ${fmtNum(base.t1Rate, 1, "%")} | ${fmtNum(cand.t1Rate, 1, "%")} | ${fmtDelta(base.t1Rate, cand.t1Rate, 1, " pt")} |`);
console.log(`| Rework Turns / Run | ${fmtNum(base.reworkTurns, 2)} | ${fmtNum(cand.reworkTurns, 2)} | ${fmtDelta(base.reworkTurns, cand.reworkTurns, 2)} |`);
console.log(`| Rework Churn (LOC) | ${fmtNum(base.reworkChurn, 0)} | ${fmtNum(cand.reworkChurn, 0)} | ${fmtDelta(base.reworkChurn, cand.reworkChurn, 0)} |`);
console.log(`| Net test/src Ratio | ${fmtNum(base.testRatio, 2, "x")} | ${fmtNum(cand.testRatio, 2, "x")} | ${fmtDelta(base.testRatio, cand.testRatio, 2, "x")} |`);
console.log(`| Gross Written LOC | ${fmtNum(base.grossLoc, 0)} | ${fmtNum(cand.grossLoc, 0)} | ${fmtDelta(base.grossLoc, cand.grossLoc, 0)} |`);
console.log(`| Gross Written KB | ${fmtNum(base.grossKb, 1)} | ${fmtNum(cand.grossKb, 1)} | ${fmtDelta(base.grossKb, cand.grossKb, 1)} |`);
console.log(`| Input Tokens | ${fmtNum(base.inputTokens, 0)} | ${fmtNum(cand.inputTokens, 0)} | ${fmtDelta(base.inputTokens, cand.inputTokens, 0)} |`);
console.log(`| Output Tokens | ${fmtNum(base.outputTokens, 0)} | ${fmtNum(cand.outputTokens, 0)} | ${fmtDelta(base.outputTokens, cand.outputTokens, 0)} |`);
console.log(`| Thinking Tokens | ${fmtNum(base.thinkingTokens, 0)} | ${fmtNum(cand.thinkingTokens, 0)} | ${fmtDelta(base.thinkingTokens, cand.thinkingTokens, 0)} |`);
console.log(`| Tool Calls | ${fmtNum(base.toolCalls, 0)} | ${fmtNum(cand.toolCalls, 0)} | ${fmtDelta(base.toolCalls, cand.toolCalls, 0)} |`);
console.log(`| Wall Time (s) | ${fmtNum(base.seconds, 0)} | ${fmtNum(cand.seconds, 0)} | ${fmtDelta(base.seconds, cand.seconds, 0)} |`);
console.log(`| Subagent Calls (Audit / Consistency) | ${base.totalSubagentCalls} (${base.auditCalls} / ${base.consistencyCalls}) | ${cand.totalSubagentCalls} (${cand.auditCalls} / ${cand.consistencyCalls}) | ${cand.totalSubagentCalls - base.totalSubagentCalls} |`);

console.log("");
if (failures.length === 0) {
  console.log("VERDICT: PASS (All quality guardrails held; subtraction safe to keep.)");
  process.exit(0);
} else {
  console.error("VERDICT: ROLLBACK (Quality guardrail regression detected!)");
  for (const f of failures) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}
