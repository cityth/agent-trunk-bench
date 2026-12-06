#!/usr/bin/env node
/**
 * Aggregates N-trial sequence-v2 JSONL records into Mean (Min..Max) summary tables
 * so single-run LLM stochastic variance is averaged out honestly.
 *
 * Usage:
 *   node bench/summarize-runs.mjs <runs-v2.jsonl> [more.jsonl ...]
 */
import { readFileSync } from "node:fs";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: node bench/summarize-runs.mjs <runs-v2.jsonl> [...]");
  process.exit(2);
}

const records = [];
for (let fileIdx = 0; fileIdx < files.length; fileIdx += 1) {
  const file = files[fileIdx];
  const lines = readFileSync(file, "utf8").split("\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    records.push({ ...JSON.parse(line), __fileIdx: fileIdx });
  }
}

if (records.length === 0) {
  console.error("No JSONL records found.");
  process.exit(1);
}

function stats(values) {
  const valid = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (valid.length === 0) return null;
  const sum = valid.reduce((a, b) => a + b, 0);
  const mean = sum / valid.length;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  return { mean, min, max, n: valid.length };
}

function fmt(s, digits = 1, suffix = "") {
  if (!s) return "N/A";
  const m = s.mean.toFixed(digits);
  if (s.n === 1) return `${m}${suffix}`;
  const lo = s.min.toFixed(digits);
  const hi = s.max.toFixed(digits);
  return `${m}${suffix} (${lo}..${hi})`;
}

// Group cumulative 3-PR runs by (mode, model, swarm, file, trial, repeat) so separate trial:1 files never merge
const byGroup = new Map();
for (const r of records) {
  const baseModel = r.model ?? "unknown";
  const model = r.swarm ? `${baseModel} (+/swarm)` : baseModel;
  const key = `${r.mode}\t${model}`;
  if (!byGroup.has(key)) byGroup.set(key, { mode: r.mode, model, trials: new Map() });
  const trialMap = byGroup.get(key).trials;
  const baseTrialKey = `${r.__fileIdx}\t${r.trial ?? 1}`;
  let occ = 0;
  while (
    trialMap.has(`${baseTrialKey}\t${occ}`) &&
    r.task &&
    trialMap.get(`${baseTrialKey}\t${occ}`).some((existing) => existing.task === r.task)
  ) {
    occ += 1;
  }
  const trialKey = `${baseTrialKey}\t${occ}`;
  if (!trialMap.has(trialKey)) trialMap.set(trialKey, []);
  trialMap.get(trialKey).push(r);
}

console.log("# Sequence v2 Multi-Trial Summary (Mean & Min..Max)\n");
console.log(
  "| Profile | Model | Trials (`N`) | Turn 1 First-Pass Rate | Rework Turns / Run | Rework Churn (LOC) | Gross Written LOC (incl. rework) | Gross Written KB | Net Prod vs. Test (`test/src`) | Input Tokens | Output Tokens (Thinking) | Files Read / Tools | Wall Time (s) | Cost (USD) | Pre-Commit Audit Catches |",
);
console.log("| --- | --- | :---: | :---: | :---: | ---: | ---: | ---: | --- | ---: | ---: | :---: | ---: | ---: | :---: |");

for (const { mode, model, trials: trialMap } of byGroup.values()) {
  const trialTotals = [];
  for (const [_trial, rows] of trialMap.entries()) {
    const t1Pass = rows.reduce((s, r) => s + (r.turn1Passed ?? 0), 0);
    const t1Tot = rows.reduce((s, r) => s + (r.turn1Total ?? 0), 0);
    const srcSum = rows.reduce((s, r) => s + (r.srcAdded ?? 0), 0);
    const testSum = rows.reduce((s, r) => s + (r.testAdded ?? 0), 0);
    const hasBytes = rows.every((r) => typeof r.grossAddedBytes === "number" && r.grossAddedBytes > 0);
    const hasReads = rows.some((r) => typeof r.filesRead === "number");
    const hasTools = rows.some((r) => typeof r.toolCalls === "number");
    trialTotals.push({
      t1Rate: t1Tot > 0 ? (t1Pass / t1Tot) * 100 : null,
      reworkTurns: rows.reduce((s, r) => s + (r.reworkTurns ?? 0), 0),
      reworkChurn: rows.reduce((s, r) => s + (r.reworkChurn ?? 0), 0),
      grossAdded: rows.reduce((s, r) => s + (r.grossAddedLoc ?? 0), 0),
      grossKb: hasBytes ? rows.reduce((s, r) => s + r.grossAddedBytes, 0) / 1024 : null,
      srcSum,
      testSum,
      ratio: srcSum > 0 ? testSum / srcSum : null,
      inputTokens: rows.reduce((s, r) => s + (r.inputTokens ?? 0), 0),
      outputTokens: rows.reduce((s, r) => s + (r.outputTokens ?? 0), 0),
      thinkingTokens: rows.reduce((s, r) => s + (r.thinkingTokens ?? 0), 0),
      filesRead: hasReads ? rows.reduce((s, r) => s + (r.filesRead ?? 0), 0) : null,
      toolCalls: hasTools ? rows.reduce((s, r) => s + (r.toolCalls ?? 0), 0) : null,
      seconds: rows.reduce((s, r) => s + (r.seconds ?? 0), 0),
      costUsd: rows.reduce((s, r) => s + (r.costUsd ?? 0), 0),
      defectsCaught: rows.reduce((s, r) => s + (r.defectsCaught ?? 0), 0),
    });
  }

  const n = trialTotals.length;
  const sT1 = stats(trialTotals.map((t) => t.t1Rate));
  const sRework = stats(trialTotals.map((t) => t.reworkTurns));
  const sChurn = stats(trialTotals.map((t) => t.reworkChurn));
  const sGross = stats(trialTotals.map((t) => t.grossAdded));
  const sKb = stats(trialTotals.map((t) => t.grossKb));
  const sSrc = stats(trialTotals.map((t) => t.srcSum));
  const sTest = stats(trialTotals.map((t) => t.testSum));
  const sRatio = stats(trialTotals.map((t) => t.ratio));
  const sIn = stats(trialTotals.map((t) => t.inputTokens));
  const sOut = stats(trialTotals.map((t) => t.outputTokens));
  const sThink = stats(trialTotals.map((t) => t.thinkingTokens));
  const sRead = stats(trialTotals.map((t) => t.filesRead));
  const sTools = stats(trialTotals.map((t) => t.toolCalls));
  const sSec = stats(trialTotals.map((t) => t.seconds));
  const sCost = stats(trialTotals.map((t) => t.costUsd));
  const sDef = stats(trialTotals.map((t) => t.defectsCaught));

  const outCell = sThink && sThink.max > 0 ? `${fmt(sOut, 0)} (think ${fmt(sThink, 0)})` : fmt(sOut, 0);
  const ioCell = sRead || sTools ? `R:${fmt(sRead, 0)} / T:${fmt(sTools, 0)}` : "N/A";

  console.log(
    `| **${mode}** | \`${model}\` | ${n} | ${fmt(sT1, 1, "%")} | ${fmt(sRework, 2)} | ${fmt(sChurn, 0)} | ` +
      `${fmt(sGross, 0)} | ${fmt(sKb, 1)} | +${sSrc?.mean.toFixed(0) ?? 0} src / +${sTest?.mean.toFixed(0) ?? 0} test (${fmt(sRatio, 2, "x")}) | ` +
      `${fmt(sIn, 0)} | ${outCell} | ${ioCell} | ${fmt(sSec, 0)} | $${fmt(sCost, 4)} | ${fmt(sDef, 1)} |`,
  );
}

// Optional section 2: Per-Actual-Model Breakdown (for Orchestrator / multi-model runs)
const modelRows = [];
const subagentRows = [];
const swarmWorkerRows = [];

for (const { mode, model, trials: trialMap } of byGroup.values()) {
  const perActual = new Map();
  let groupTotalSteps = 0;
  let groupTotalOut = 0;
  const subCounts = new Map();
  const perWorkerModel = new Map();
  let workerTotalSteps = 0;
  let workerTotalOut = 0;

  for (const rows of trialMap.values()) {
    for (const r of rows) {
      if (r.modelBreakdown && typeof r.modelBreakdown === "object") {
        for (const [actualModel, st] of Object.entries(r.modelBreakdown)) {
          if (!perActual.has(actualModel)) {
            perActual.set(actualModel, { steps: 0, input: 0, cache: 0, output: 0, thinking: 0 });
          }
          const acc = perActual.get(actualModel);
          acc.steps += Number(st.steps ?? 0);
          acc.input += Number(st.inputTokens ?? 0);
          acc.cache += Number(st.cacheReadTokens ?? 0);
          acc.output += Number(st.outputTokens ?? 0);
          acc.thinking += Number(st.thinkingTokens ?? 0);
          groupTotalSteps += Number(st.steps ?? 0);
          groupTotalOut += Number(st.outputTokens ?? 0);
        }
      }
      if (r.swarmSummary?.workerModelBreakdown && typeof r.swarmSummary.workerModelBreakdown === "object") {
        for (const [actualModel, st] of Object.entries(r.swarmSummary.workerModelBreakdown)) {
          if (!perWorkerModel.has(actualModel)) {
            perWorkerModel.set(actualModel, { steps: 0, input: 0, cache: 0, output: 0, thinking: 0 });
          }
          const acc = perWorkerModel.get(actualModel);
          acc.steps += Number(st.steps ?? 0);
          acc.input += Number(st.inputTokens ?? 0);
          acc.cache += Number(st.cacheReadTokens ?? 0);
          acc.output += Number(st.outputTokens ?? 0);
          acc.thinking += Number(st.thinkingTokens ?? 0);
          workerTotalSteps += Number(st.steps ?? 0);
          workerTotalOut += Number(st.outputTokens ?? 0);
        }
      }
      if (Array.isArray(r.subagentCalls)) {
        for (const call of r.subagentCalls) {
          const skey = `${call.role ?? call.toolName ?? "subagent"}\t${call.requestedModel ?? "inherit"}\t${call.actualModel ?? "unspecified"}`;
          if (!subCounts.has(skey)) subCounts.set(skey, { calls: 0, steps: 0, output: 0 });
          const sc = subCounts.get(skey);
          sc.calls += 1;
          sc.steps += Number(call.steps ?? 0);
          sc.output += Number(call.outputTokens ?? 0);
        }
      }
    }
  }

  for (const [actualModel, acc] of [...perActual.entries()].sort((a, b) => b[1].output - a[1].output)) {
    const stepPct = groupTotalSteps > 0 ? ((acc.steps / groupTotalSteps) * 100).toFixed(1) : "0.0";
    const outPct = groupTotalOut > 0 ? ((acc.output / groupTotalOut) * 100).toFixed(1) : "0.0";
    modelRows.push(
      `| **${mode}** | \`${model}\` | \`${actualModel}\` | ${acc.steps} (${stepPct}%) | ${acc.input.toLocaleString("en-US")} | ${acc.cache.toLocaleString("en-US")} | ${acc.output.toLocaleString("en-US")} (${outPct}%) | ${acc.thinking.toLocaleString("en-US")} |`,
    );
  }
  for (const [actualModel, acc] of [...perWorkerModel.entries()].sort((a, b) => b[1].output - a[1].output)) {
    const stepPct = workerTotalSteps > 0 ? ((acc.steps / workerTotalSteps) * 100).toFixed(1) : "0.0";
    const outPct = workerTotalOut > 0 ? ((acc.output / workerTotalOut) * 100).toFixed(1) : "0.0";
    swarmWorkerRows.push(
      `| **${mode}** | \`${model}\` | \`${actualModel}\` | ${acc.steps} (${stepPct}%) | ${acc.input.toLocaleString("en-US")} | ${acc.cache.toLocaleString("en-US")} | ${acc.output.toLocaleString("en-US")} (${outPct}%) | ${acc.thinking.toLocaleString("en-US")} |`,
    );
  }
  for (const [skey, sc] of [...subCounts.entries()].sort((a, b) => b[1].calls - a[1].calls)) {
    const [role, reqModel, actModel] = skey.split("\t");
    const stepsCell = sc.steps > 0 ? String(sc.steps) : "-";
    const outCellSub = sc.output > 0 ? sc.output.toLocaleString("en-US") : "-";
    subagentRows.push(`| **${mode}** | \`${model}\` | ${role} | \`${reqModel}\` | \`${actModel}\` | ${sc.calls} | ${stepsCell} | ${outCellSub} |`);
  }
}

if (modelRows.length > 0) {
  console.log("\n## Observed Model Breakdown (Actual Models Used Across Trials)\n");
  console.log("| Profile | Requested Model | Actual Model Used | Steps (% share) | Fresh Input | Cache Read | Output (% share) | Thinking |");
  console.log("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const line of modelRows) console.log(line);
}

if (swarmWorkerRows.length > 0) {
  console.log("\n## Swarm Worker Observed Model Breakdown\n");
  console.log("| Profile | Requested Model | Worker Actual Model | Steps (% share) | Fresh Input | Cache Read | Output (% share) | Thinking |");
  console.log("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const line of swarmWorkerRows) console.log(line);
}

if (subagentRows.length > 0) {
  console.log("\n## Subagent / Swarm Worker Dispatches\n");
  console.log("| Profile | Requested Model | Subagent / Worker Role | Requested Model | Observed Model | Calls | Steps | Output Tokens |");
  console.log("| --- | --- | --- | --- | --- | ---: | ---: | ---: |");
  for (const line of subagentRows) console.log(line);
}
