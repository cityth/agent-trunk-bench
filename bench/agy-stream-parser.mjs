#!/usr/bin/env node
/**
 * Shared Antigravity CLI (`agy --output-format stream-json` / `json`) parser.
 *
 * Extracts:
 *  - Deduplicated per-step token usage (fresh input, cache_read, output, thinking)
 *  - Exact tool call & file read counts
 *  - Per-actual-model step & token breakdown (`modelBreakdown`, `modelsObserved`)
 *    so Antigravity Orchestrator dynamic handoffs (e.g., Neon/Carbon <-> Hydrogen)
 *    and any subagent model downgrades are visible without guesswork.
 *  - Subagent / audit dispatch records (`subagentCalls`) with requested & observed models.
 *
 * Also runnable directly as a CLI inspector:
 *   node bench/agy-stream-parser.mjs <stream1.ndjson> [stream2.ndjson ...]
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const READ_TOOLS = new Set([
  "view_file",
  "read_file",
  "find_by_name",
  "grep_search",
  "list_dir",
  "view_file_outline",
  "view_code_item",
  "Read",
  "Grep",
  "Glob",
]);

const SUBAGENT_TOOL_RE = /(?:subagent|invoke_subagent|spawn_agent|task|agent_task|run_agent)/i;

function pickModelString(...candidates) {
  for (const val of candidates) {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed && trimmed !== "unknown" && trimmed !== "default") {
        return trimmed;
      }
    }
  }
  return null;
}

function extractModelFromObject(obj) {
  if (!obj || typeof obj !== "object") return null;
  return pickModelString(
    obj.actual_model,
    obj.actualModel,
    obj.resolved_model,
    obj.resolvedModel,
    obj.executor_model,
    obj.executorModel,
    obj.model_id,
    obj.modelId,
    obj.model_name,
    obj.modelName,
    obj.llm_model,
    obj.model,
    obj.usage?.model,
    obj.usage?.model_id,
    obj.usage?.model_name,
    obj.metadata?.model,
    obj.metadata?.model_name,
    obj.metadata?.executor_model,
    obj.model_info?.model,
    obj.model_info?.name,
  );
}

function ensureBucket(breakdown, modelName) {
  const key = modelName || "unspecified";
  if (!breakdown[key]) {
    breakdown[key] = {
      steps: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
    };
  }
  return breakdown[key];
}

function addUsageToBucket(bucket, usage) {
  const rawIn = Number(usage.input_tokens ?? usage.prompt_tokens ?? 0);
  const rawCache = Number(usage.cache_read_tokens ?? usage.cached_tokens ?? 0);
  const freshIn = rawIn >= rawCache ? rawIn - rawCache : rawIn;
  const out = Number(usage.output_tokens ?? usage.completion_tokens ?? 0);
  const think = Number(usage.thinking_tokens ?? usage.reasoning_tokens ?? 0);
  bucket.steps += Number(usage.steps ?? 1);
  bucket.inputTokens += freshIn;
  bucket.cacheReadTokens += rawCache;
  bucket.outputTokens += out;
  bucket.thinkingTokens += think;
  return { freshIn, rawCache, out, think };
}

function extractSubagentCalls(su, currentModel, streamLabel) {
  const toolName = su.tool_name ?? su.tool_info?.name ?? "";
  if (!toolName || !SUBAGENT_TOOL_RE.test(toolName)) return [];

  const params = su.tool_info?.parameters ?? su.tool_info?.args ?? su.parameters ?? {};
  const outputRaw = su.tool_info?.output ?? su.output ?? "";
  // Prefer subagent's own model (tool_info fields or output) before falling back to parent step model
  let subagentModel = extractModelFromObject(su.tool_info);
  if (!subagentModel && typeof outputRaw === "string" && outputRaw) {
    const m = /(?:"(?:actual_model|resolved_model|executor_model|model_name|model_id|model)"\s*:\s*"([^"]+)"|Sealed Backend:\s*([^\n]+))/i.exec(
      outputRaw,
    );
    if (m) subagentModel = (m[1] || m[2] || "").trim();
  }
  const parentModel = extractModelFromObject(su) ?? currentModel;
  const observedModel = subagentModel ?? (parentModel ? `unreported (parent: ${parentModel})` : "unspecified");

  const calls = [];
  if (Array.isArray(params.Subagents) && params.Subagents.length > 0) {
    for (const sub of params.Subagents) {
      calls.push({
        stream: streamLabel,
        toolName,
        role: String(sub.Role ?? sub.TypeName ?? sub.role ?? "subagent"),
        requestedModel: pickModelString(sub.Model, sub.model) ?? "inherit",
        actualModel: observedModel,
      });
    }
  } else {
    calls.push({
      stream: streamLabel,
      toolName,
      role: String(
        params.role ?? params.Role ?? params.subagent_type ?? params.type ?? params.TypeName ?? toolName,
      ),
      requestedModel: pickModelString(params.model, params.Model, params.tier) ?? "inherit",
      actualModel: observedModel,
    });
  }
  return calls;
}

function mergeResultModelUsage(breakdown, fileResult) {
  const usageMaps = [
    fileResult.model_usage,
    fileResult.modelUsage,
    fileResult.usage_by_model,
    fileResult.usageByModel,
    fileResult.usage?.by_model,
    fileResult.usage?.models,
  ];
  for (const map of usageMaps) {
    if (!map || typeof map !== "object" || Array.isArray(map)) continue;
    const entries = Object.entries(map);
    if (entries.length === 0) continue;
    // Prefer explicit per-model summary from terminal result when per-step events lacked model attribution
    const onlyUnspecified =
      Object.keys(breakdown).length === 0 ||
      (Object.keys(breakdown).length === 1 && breakdown.unspecified !== undefined);
    if (onlyUnspecified) {
      delete breakdown.unspecified;
      for (const [mName, u] of entries) {
        if (!u || typeof u !== "object") continue;
        const bucket = ensureBucket(breakdown, mName);
        addUsageToBucket(bucket, u);
      }
      return true;
    }
  }
  return false;
}

export function parseAgyStreamList(pathsInput) {
  const paths = Array.isArray(pathsInput)
    ? pathsInput.filter(Boolean)
    : String(pathsInput)
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);

  const sum = {
    input: 0,
    cacheCreate: 0,
    cacheRead: 0,
    output: 0,
    thinking: 0,
    costUsd: 0,
    seconds: 0,
    numTurns: 0,
    filesRead: 0,
    modelBreakdown: {},
    modelsObserved: [],
    subagentCalls: [],
    perStream: [],
  };

  for (const path of paths) {
    const text = readFileSync(path, "utf8");
    const label = basename(path);
    let stepUsageFound = false;
    let fileResult = null;
    let activeModel = null;
    const fileBreakdown = {};
    const fileSubagents = [];
    const modelTimeline = [];

    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let obj;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }

      // Track init / model-switch events
      if (obj.event === "init") {
        const initModel = extractModelFromObject(obj.init) ?? extractModelFromObject(obj);
        if (initModel) activeModel = initModel;
        continue;
      }
      if (obj.event === "model_switch" || obj.event === "handoff" || obj.event === "orchestrator_update") {
        const switched =
          extractModelFromObject(obj.model_switch) ??
          extractModelFromObject(obj.handoff) ??
          extractModelFromObject(obj.orchestrator_update) ??
          extractModelFromObject(obj);
        if (switched) activeModel = switched;
        continue;
      }

      // Single JSON envelope (--output-format json)
      if (!obj.event && obj.usage) {
        fileResult = obj;
        const m = extractModelFromObject(obj);
        if (m) activeModel = m;
        continue;
      }

      if (obj.event === "step_update" && obj.step_update) {
        const su = obj.step_update;
        const stepModel = extractModelFromObject(su) ?? extractModelFromObject(obj) ?? activeModel;
        if (stepModel && stepModel !== activeModel) {
          activeModel = stepModel;
        }
        if (su.state === "DONE") {
          if (su.step_type === "tool" && su.tool_name) {
            sum.numTurns += 1;
            if (READ_TOOLS.has(su.tool_name)) sum.filesRead += 1;
            const subs = extractSubagentCalls(su, stepModel, label);
            if (subs.length > 0) {
              fileSubagents.push(...subs);
              sum.subagentCalls.push(...subs);
            }
          }
          if (su.usage) {
            stepUsageFound = true;
            const resolved = stepModel ?? "unspecified";
            const { freshIn, rawCache, out, think } = addUsageToBucket(ensureBucket(fileBreakdown, resolved), su.usage);
            sum.input += freshIn;
            sum.cacheRead += rawCache;
            sum.output += out;
            sum.thinking += think;
            if (modelTimeline.length === 0 || modelTimeline[modelTimeline.length - 1] !== resolved) {
              modelTimeline.push(resolved);
            }
          }
        }
      } else if (obj.event === "result" && obj.result) {
        fileResult = obj.result;
        const m = extractModelFromObject(obj.result) ?? extractModelFromObject(obj);
        if (m && !activeModel) activeModel = m;
      }
    }

    if (fileResult) {
      sum.seconds += Math.round(Number(fileResult.duration_seconds ?? 0));
      const mergedFromResult = mergeResultModelUsage(fileBreakdown, fileResult);
      if (mergedFromResult && (modelTimeline.length === 0 || modelTimeline.every((m) => m === "unspecified"))) {
        modelTimeline.length = 0;
        modelTimeline.push(`${Object.keys(fileBreakdown).join(", ")} (from result summary)`);
      }
      if (!stepUsageFound && fileResult.usage) {
        const resolved = extractModelFromObject(fileResult) ?? activeModel ?? "unspecified";
        const { freshIn, rawCache, out, think } = addUsageToBucket(
          mergedFromResult ? { steps: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, thinkingTokens: 0 } : ensureBucket(fileBreakdown, resolved),
          fileResult.usage,
        );
        sum.input += freshIn;
        sum.cacheRead += rawCache;
        sum.output += out;
        sum.thinking += think;
        if (modelTimeline.length === 0) modelTimeline.push(resolved);
      }
    }

    // Merge fileBreakdown into run total modelBreakdown
    for (const [mName, stats] of Object.entries(fileBreakdown)) {
      const target = ensureBucket(sum.modelBreakdown, mName);
      target.steps += stats.steps;
      target.inputTokens += stats.inputTokens;
      target.cacheReadTokens += stats.cacheReadTokens;
      target.outputTokens += stats.outputTokens;
      target.thinkingTokens += stats.thinkingTokens;
    }

    sum.perStream.push({
      file: label,
      models: Object.keys(fileBreakdown),
      timeline: modelTimeline,
      subagents: fileSubagents,
    });
  }

  sum.modelsObserved = Object.keys(sum.modelBreakdown)
    .filter((m) => m !== "unspecified")
    .sort();
  if (sum.modelsObserved.length === 0 && sum.modelBreakdown.unspecified) {
    sum.modelsObserved = ["unspecified"];
  }

  return sum;
}

// Direct CLI mode: inspect one or more agy stream-json files
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("Usage: node bench/agy-stream-parser.mjs <stream1.ndjson> [stream2.ndjson ...]");
    process.exit(2);
  }
  const res = parseAgyStreamList(files);
  const totalSteps = Object.values(res.modelBreakdown).reduce((a, b) => a + b.steps, 0);
  const totalOut = Object.values(res.modelBreakdown).reduce((a, b) => a + b.outputTokens, 0);

  console.log("# Antigravity Stream Model Inspection\n");
  console.log(`- Files inspected: ${files.length}`);
  console.log(`- Models observed: ${res.modelsObserved.join(", ") || "none"}`);
  console.log(`- Tool calls: ${res.numTurns} | File reads: ${res.filesRead} | Wall seconds (reported): ${res.seconds}s\n`);

  console.log("| Actual Model | Steps (% share) | Fresh Input | Cache Read | Output (% share) | Thinking |");
  console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const [m, s] of Object.entries(res.modelBreakdown).sort((a, b) => b[1].outputTokens - a[1].outputTokens)) {
    const stepPct = totalSteps > 0 ? ((s.steps / totalSteps) * 100).toFixed(1) : "0.0";
    const outPct = totalOut > 0 ? ((s.outputTokens / totalOut) * 100).toFixed(1) : "0.0";
    console.log(
      `| \`${m}\` | ${s.steps} (${stepPct}%) | ${s.inputTokens.toLocaleString("en-US")} | ${s.cacheReadTokens.toLocaleString("en-US")} | ${s.outputTokens.toLocaleString("en-US")} (${outPct}%) | ${s.thinkingTokens.toLocaleString("en-US")} |`,
    );
  }

  console.log("\n## Per-Stream Model Handoff Timeline\n");
  for (const st of res.perStream) {
    console.log(`- \`${st.file}\`: ${st.timeline.join(" -> ") || "no usage steps"}`);
  }

  if (res.subagentCalls.length > 0) {
    console.log("\n## Subagent / Audit Dispatches\n");
    console.log("| Stream | Tool | Role | Requested Model | Observed Model |");
    console.log("| --- | --- | --- | --- | --- |");
    for (const c of res.subagentCalls) {
      console.log(`| \`${c.stream}\` | \`${c.toolName}\` | ${c.role} | \`${c.requestedModel}\` | \`${c.actualModel}\` |`);
    }
  }
}
