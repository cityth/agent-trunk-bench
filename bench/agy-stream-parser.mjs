#!/usr/bin/env node
/**
 * Shared Antigravity CLI (`agy --output-format stream-json` / `json`) parser.
 *
 * Extracts:
 *  - Deduplicated per-step token usage (fresh input, cache_read, output, thinking)
 *  - Exact tool call & file read counts
 *  - Per-actual-model step & token breakdown (`modelBreakdown`, `modelsObserved`),
 *    automatically reading local `agy` `transcript.jsonl` files when available
 *    (`~/.gemini/antigravity-cli/brain/<conversation_id>/.system_generated/logs/transcript.jsonl`)
 *    so Orchestrator dynamic handoffs (e.g., `gemini-4-neon-high` <-> `gemini-4-hydrogen-high`)
 *    are measured accurately even when `stream-json` only emits the wrapper slug.
 *  - Subagent / audit dispatch records (`subagentCalls`) from both `step_type: "subagent"`
 *    (`subagent_info.subagents[]`) and tool-style calls, resolving actual subagent models
 *    and token totals from each subagent's `log_uri` `transcript.jsonl` when present.
 *
 * Also runnable directly as a CLI inspector:
 *   node bench/agy-stream-parser.mjs <stream1.ndjson> [stream2.ndjson ...]
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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

const SUBAGENT_TOOL_RE = /(?:subagent|invoke_subagent|spawn_agent|agent_task|run_agent|^task$)/i;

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

function resolveTranscriptPath(conversationId, logUri = null) {
  if (typeof logUri === "string" && logUri.trim()) {
    try {
      const p = logUri.startsWith("file://") ? fileURLToPath(logUri) : logUri;
      if (existsSync(p)) return p;
    } catch {
      // fall through to conversationId lookup
    }
  }
  if (!conversationId) return null;
  const brainRoots = [
    process.env.AGY_BRAIN_DIR,
    join(homedir(), ".gemini", "antigravity-cli", "brain"),
    join(homedir(), ".gemini", "antigravity", "brain"),
  ].filter(Boolean);
  for (const root of brainRoots) {
    const candidate = join(root, conversationId, ".system_generated", "logs", "transcript.jsonl");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Parse a local Antigravity `transcript.jsonl` where each model step emits:
 *   { model, input_tokens, cache_read_tokens, output_tokens, thinking?, ... }
 */
export function parseAgyTranscript(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return null;
  const breakdown = {};
  const timeline = [];
  let matchedSteps = 0;

  const text = readFileSync(transcriptPath, "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    const model = pickModelString(obj.model, obj.model_name, obj.model_id);
    if (!model) continue;
    matchedSteps += 1;
    const rawIn = Number(obj.input_tokens ?? 0);
    const rawCache = Number(obj.cache_read_tokens ?? 0);
    // In agy transcript.jsonl, input_tokens is already fresh (non-cached) or total;
    // normalize consistently with stream-json (if rawIn >= rawCache and rawCache > 0, keep fresh delta,
    // except when rawIn < rawCache which confirms input_tokens is already fresh).
    const freshIn = rawIn >= rawCache ? rawIn - rawCache : rawIn;
    const out = Number(obj.output_tokens ?? 0);
    const think = typeof obj.thinking_tokens === "number" ? obj.thinking_tokens : 0;
    const bucket = ensureBucket(breakdown, model);
    bucket.steps += 1;
    bucket.inputTokens += freshIn;
    bucket.cacheReadTokens += rawCache;
    bucket.outputTokens += out;
    bucket.thinkingTokens += think;
    if (timeline.length === 0 || timeline[timeline.length - 1] !== model) {
      timeline.push(model);
    }
  }

  if (matchedSteps === 0) return null;
  const models = Object.keys(breakdown).sort();
  return { breakdown, timeline, models, steps: matchedSteps };
}

function extractSubagentInfoCalls(su, currentModel, streamLabel) {
  const subs = su.subagent_info?.subagents;
  if (!Array.isArray(subs) || subs.length === 0) return [];
  const calls = [];
  for (const sub of subs) {
    const convId = sub.conversation_id ?? null;
    const logUri = sub.log_uri ?? null;
    const tPath = resolveTranscriptPath(convId, logUri);
    const tStats = parseAgyTranscript(tPath);
    const observedModel = tStats
      ? tStats.models.join(", ")
      : extractModelFromObject(sub) ?? (currentModel ? `unreported (parent: ${currentModel})` : "unspecified");
    const subTotals = tStats
      ? Object.values(tStats.breakdown).reduce(
          (acc, s) => ({
            steps: acc.steps + s.steps,
            inputTokens: acc.inputTokens + s.inputTokens,
            cacheReadTokens: acc.cacheReadTokens + s.cacheReadTokens,
            outputTokens: acc.outputTokens + s.outputTokens,
          }),
          { steps: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 },
        )
      : null;

    calls.push({
      stream: streamLabel,
      toolName: su.tool_name ?? "invoke_subagent",
      role: String(sub.role ?? sub.type_name ?? "subagent"),
      typeName: sub.type_name ?? null,
      conversationId: convId,
      requestedModel: pickModelString(sub.model, sub.requested_model) ?? "inherit",
      actualModel: observedModel,
      ...(subTotals ? { steps: subTotals.steps, inputTokens: subTotals.inputTokens, cacheReadTokens: subTotals.cacheReadTokens, outputTokens: subTotals.outputTokens } : {}),
    });
  }
  return calls;
}

function extractToolSubagentCalls(su, currentModel, streamLabel) {
  const toolName = su.tool_name ?? su.tool_info?.name ?? "";
  if (!toolName || !SUBAGENT_TOOL_RE.test(toolName)) return [];

  const params = su.tool_info?.parameters ?? su.tool_info?.args ?? su.parameters ?? {};
  const outputRaw = su.tool_info?.output ?? su.output ?? "";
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

function tryParseJsonLoose(text) {
  if (typeof text !== "string") return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Also handle NDJSON or embedded JSON blocks in tool output
    const items = [];
    for (const line of trimmed.split("\n")) {
      const t = line.trim();
      if (!t || (t[0] !== "{" && t[0] !== "[")) continue;
      try {
        items.push(JSON.parse(t));
      } catch {
        // ignore non-JSON lines
      }
    }
    return items.length > 0 ? items : null;
  }
}

const SYMBOLIC_WORKSPACES = new Set(["inherit", "share", "branch"]);

function sanitizeWorkspaceMode(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (SYMBOLIC_WORKSPACES.has(lower)) return lower;
  return "custom";
}

function sanitizeConversationId(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[.,;:)\]]+$/, "");
  if (!cleaned) return null;
  if (
    cleaned.startsWith("/") ||
    cleaned.startsWith("~") ||
    cleaned.startsWith("file://") ||
    cleaned.includes("\\") ||
    /(?:^|\/)(?:Users|home|var|tmp)\//.test(cleaned) ||
    /^[A-Za-z]:/.test(cleaned)
  ) {
    return null;
  }
  return /^[A-Za-z0-9][A-Za-z0-9_/-]{7,}$/.test(cleaned) ? cleaned : null;
}

function isCoordinatorName(name) {
  return typeof name === "string" && /^coordinator(?:$|[-_])/i.test(name.trim());
}

function extractSwarmEntriesFromOutput(outputRaw) {
  const entries = [];
  const parsed = tryParseJsonLoose(outputRaw);
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const name = typeof node.name === "string" ? node.name : typeof node.role === "string" ? node.role : null;
    const rawConvId =
      typeof node.conversationId === "string"
        ? node.conversationId
        : typeof node.conversation_id === "string"
          ? node.conversation_id
          : null;
    const convId = sanitizeConversationId(rawConvId);
    const transcript =
      typeof node.transcript === "string"
        ? node.transcript
        : typeof node.log_uri === "string"
          ? node.log_uri
          : typeof node.transcript_uri === "string"
            ? node.transcript_uri
            : null;
    const model = pickModelString(node.model, node.actual_model, node.resolved_model);
    const workspace = sanitizeWorkspaceMode(node.workspace);
    if (convId || transcript || (name && (model || node.state))) {
      entries.push({ name, conversationId: convId, transcript, model, workspace });
    }
    for (const key of ["workers", "members", "roster", "subagents", "data", "result"]) {
      if (node[key] && typeof node[key] === "object") visit(node[key]);
    }
  };
  if (parsed) {
    visit(parsed);
  }
  if (entries.length === 0 && typeof outputRaw === "string" && outputRaw) {
    const convMatches = [...outputRaw.matchAll(/(?:conversation[_-]?id|conversationId)["':=\s]+([A-Za-z0-9_/-]{8,})/gi)]
      .map((m) => sanitizeConversationId(m[1]))
      .filter(Boolean);
    const transcriptMatches = [...outputRaw.matchAll(/(?:file:\/\/[^\s"'<>]+transcript\.jsonl|\/[^\s"'<>]+transcript\.jsonl)/g)]
      .map((m) => m[0]);
    const count = Math.max(convMatches.length, transcriptMatches.length);
    for (let i = 0; i < count; i += 1) {
      entries.push({
        name: null,
        conversationId: convMatches[i] ?? null,
        transcript: transcriptMatches[i] ?? null,
        model: null,
        workspace: null,
      });
    }
  }
  return entries;
}

function collectSwarmToolCall(su, currentModel, streamLabel, swarmState, parentConvId = null) {
  const toolName = su.tool_name ?? su.tool_info?.name ?? "";
  if (toolName !== "swarm") return;

  const params = su.tool_info?.parameters ?? su.tool_info?.args ?? su.parameters ?? {};
  const outputRaw = su.tool_info?.output ?? su.output ?? "";
  const action = String(params.action ?? "unknown").toLowerCase();

  swarmState.toolCalls += 1;
  swarmState.actions[action] = (swarmState.actions[action] ?? 0) + 1;

  const upsertWorker = (patch, { isNewSpawn = false } = {}) => {
    let existing = null;
    if (patch.conversationId) {
      existing = swarmState.workers.find((w) => w.conversationId && w.conversationId === patch.conversationId);
    }
    if (!existing && !isNewSpawn && patch.name) {
      if (patch.conversationId) {
        // Only merge by name when the existing slot has not yet been bound to a different conversationId
        existing = swarmState.workers.find((w) => w.name === patch.name && !w.conversationId);
      } else {
        existing = swarmState.workers.find(
          (w) => w.name === patch.name && (!patch.transcript || !w.transcript || w.transcript === patch.transcript),
        );
      }
    }
    if (
      !existing &&
      !isNewSpawn &&
      swarmState.workers.length === 1 &&
      !patch.name &&
      patch.conversationId &&
      !swarmState.workers[0].conversationId
    ) {
      existing = swarmState.workers[0];
    }
    if (existing) {
      if (patch.name && !existing.name) existing.name = patch.name;
      if (patch.conversationId && !existing.conversationId) existing.conversationId = patch.conversationId;
      if (patch.transcript && !existing.transcript) existing.transcript = patch.transcript;
      if (patch.requestedModel && existing.requestedModel === "inherit") existing.requestedModel = patch.requestedModel;
      if (patch.workspace && existing.workspace === "inherit") existing.workspace = patch.workspace;
      if (patch.reportedModel && !existing.reportedModel) existing.reportedModel = patch.reportedModel;
      return existing;
    }
    const created = {
      stream: streamLabel,
      name: patch.name ?? `worker-${swarmState.workers.length + 1}`,
      requestedModel: patch.requestedModel ?? "inherit",
      reportedModel: patch.reportedModel ?? null,
      workspace: patch.workspace ?? "inherit",
      conversationId: patch.conversationId ?? null,
      transcript: patch.transcript ?? null,
      parentModel: currentModel ?? null,
    };
    swarmState.workers.push(created);
    return created;
  };

  const parentTranscriptPath = parentConvId ? resolveTranscriptPath(parentConvId) : null;
  const outEntries = extractSwarmEntriesFromOutput(outputRaw).filter((e) => {
    if (isCoordinatorName(e.name)) return false;
    if (parentConvId && e.conversationId && e.conversationId === parentConvId) return false;
    if (parentTranscriptPath) {
      const entryPath = resolveTranscriptPath(e.conversationId, e.transcript);
      if (entryPath && entryPath === parentTranscriptPath) return false;
    }
    return true;
  });

  if (action === "add") {
    const baseName = typeof params.name === "string" && params.name.trim() ? params.name.trim() : "worker";
    const shardCount = Array.isArray(params.tasks) && params.tasks.length > 0
      ? params.tasks.length
      : Number(params.n ?? 1) > 1
        ? Number(params.n)
        : 1;
    const requestedModel = pickModelString(params.model) ?? "inherit";
    const workspace = sanitizeWorkspaceMode(params.workspace) ?? "inherit";

    const names = shardCount > 1
      ? Array.from({ length: shardCount }, (_, idx) => `${baseName}-${idx + 1}`)
      : [baseName];

    for (let i = 0; i < names.length; i += 1) {
      const matched = outEntries.find((e) => e.name === names[i]) ?? outEntries[i] ?? {};
      upsertWorker(
        {
          name: names[i],
          requestedModel,
          workspace: matched.workspace ?? workspace,
          conversationId: matched.conversationId ?? null,
          transcript: matched.transcript ?? null,
          reportedModel: matched.model ?? null,
        },
        { isNewSpawn: true },
      );
    }
  } else {
    for (const e of outEntries) {
      upsertWorker({
        name: e.name,
        requestedModel: action === "model" ? pickModelString(params.model) ?? undefined : undefined,
        workspace: e.workspace ?? undefined,
        conversationId: e.conversationId,
        transcript: e.transcript,
        reportedModel: e.model,
      });
    }
  }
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

  // Deduplicate parent conversation transcripts across resumed turns (e.g., turn1 + impl)
  const parentTranscriptBreakdowns = new Map();
  const seenSubagentKeys = new Set();
  const streamFallbackBreakdown = {};
  const swarmState = {
    toolCalls: 0,
    actions: {},
    workers: [],
  };

  for (const path of paths) {
    const text = readFileSync(path, "utf8");
    const label = basename(path);
    let stepUsageFound = false;
    let fileResult = null;
    let activeModel = null;
    let convId = null;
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

      if (obj.event === "init") {
        convId = convId ?? obj.conversation_id ?? obj.init?.conversation_id ?? null;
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

      if (!obj.event && obj.usage) {
        fileResult = obj;
        const m = extractModelFromObject(obj);
        if (m) activeModel = m;
        continue;
      }

      if (obj.event === "step_update" && obj.step_update) {
        const su = obj.step_update;
        convId = convId ?? su.conversation_id ?? null;
        const stepModel = extractModelFromObject(su) ?? extractModelFromObject(obj) ?? activeModel;
        if (stepModel && stepModel !== activeModel) {
          activeModel = stepModel;
        }
        if (su.state === "DONE") {
          if (su.step_type === "tool" && su.tool_name) {
            sum.numTurns += 1;
            if (READ_TOOLS.has(su.tool_name)) sum.filesRead += 1;
            if (su.tool_name === "swarm") {
              collectSwarmToolCall(su, stepModel, label, swarmState, convId);
            }
            const subs = extractToolSubagentCalls(su, stepModel, label);
            for (const c of subs) {
              fileSubagents.push(c);
              sum.subagentCalls.push(c);
            }
          } else if (su.step_type === "subagent") {
            sum.numTurns += 1;
            const subs = extractSubagentInfoCalls(su, stepModel, label);
            for (const c of subs) {
              const dedupKey = c.conversationId ? `${c.conversationId}:${c.role}` : `${label}:${su.step_index}:${c.role}`;
              if (!seenSubagentKeys.has(dedupKey)) {
                seenSubagentKeys.add(dedupKey);
                fileSubagents.push(c);
                sum.subagentCalls.push(c);
              }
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
        convId = convId ?? obj.result.conversation_id ?? null;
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
          mergedFromResult
            ? { steps: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0, thinkingTokens: 0 }
            : ensureBucket(fileBreakdown, resolved),
          fileResult.usage,
        );
        sum.input += freshIn;
        sum.cacheRead += rawCache;
        sum.output += out;
        sum.thinking += think;
        if (modelTimeline.length === 0) modelTimeline.push(resolved);
      }
    }

    // Attempt to read parent transcript.jsonl for exact sub-model attribution (Neon vs. Hydrogen)
    let transcriptStats = null;
    if (convId) {
      if (!parentTranscriptBreakdowns.has(convId)) {
        const tPath = resolveTranscriptPath(convId);
        parentTranscriptBreakdowns.set(convId, parseAgyTranscript(tPath));
      }
      transcriptStats = parentTranscriptBreakdowns.get(convId);
    }

    for (const [mName, stats] of Object.entries(fileBreakdown)) {
      const target = ensureBucket(streamFallbackBreakdown, mName);
      target.steps += stats.steps;
      target.inputTokens += stats.inputTokens;
      target.cacheReadTokens += stats.cacheReadTokens;
      target.outputTokens += stats.outputTokens;
      target.thinkingTokens += stats.thinkingTokens;
    }

    sum.perStream.push({
      file: label,
      conversationId: convId,
      models: transcriptStats ? transcriptStats.models : Object.keys(fileBreakdown),
      timeline: transcriptStats ? transcriptStats.timeline : modelTimeline,
      subagents: fileSubagents,
      source: transcriptStats ? "transcript.jsonl" : "stream-json",
    });
  }

  // Resolve Swarm worker transcripts once (deduplicated across add/status/kill and subagent_info)
  if (swarmState.toolCalls > 0) {
    const workerModelBreakdown = {};
    const seenWorkerConvIds = new Set();
    const seenWorkerPaths = new Set();
    const parentConvIds = new Set(parentTranscriptBreakdowns.keys());
    const parentTranscriptPaths = new Set(
      [...parentConvIds].map((id) => resolveTranscriptPath(id)).filter(Boolean),
    );
    const existingSubagentConvIds = new Set(
      sum.subagentCalls.map((c) => c.conversationId).filter(Boolean),
    );
    const survivingWorkspaces = new Set();
    let workersSpawned = 0;

    for (const w of swarmState.workers) {
      if (isCoordinatorName(w.name)) continue;
      if (w.conversationId && parentConvIds.has(w.conversationId)) continue;
      const tPath = resolveTranscriptPath(w.conversationId, w.transcript);
      if (tPath && parentTranscriptPaths.has(tPath)) continue;

      const alreadyCountedConv = Boolean(w.conversationId && seenWorkerConvIds.has(w.conversationId));
      const alreadyCountedPath = Boolean(tPath && seenWorkerPaths.has(tPath));
      if (alreadyCountedConv || alreadyCountedPath) continue;

      if (w.conversationId) seenWorkerConvIds.add(w.conversationId);
      if (tPath) seenWorkerPaths.add(tPath);

      workersSpawned += 1;
      const safeWorkspace = sanitizeWorkspaceMode(w.workspace) ?? "inherit";
      survivingWorkspaces.add(safeWorkspace);

      const tStats = parseAgyTranscript(tPath);
      if (tStats) {
        for (const [mName, stats] of Object.entries(tStats.breakdown)) {
          const target = ensureBucket(workerModelBreakdown, mName);
          target.steps += stats.steps;
          target.inputTokens += stats.inputTokens;
          target.cacheReadTokens += stats.cacheReadTokens;
          target.outputTokens += stats.outputTokens;
          target.thinkingTokens += stats.thinkingTokens;
        }
      }

      if (w.conversationId && existingSubagentConvIds.has(w.conversationId)) {
        continue;
      }

      const observedModel = tStats
        ? tStats.models.join(", ")
        : w.reportedModel ?? (w.parentModel ? `unreported (parent: ${w.parentModel})` : "unspecified");
      const subTotals = tStats
        ? Object.values(tStats.breakdown).reduce(
            (acc, s) => ({
              steps: acc.steps + s.steps,
              inputTokens: acc.inputTokens + s.inputTokens,
              cacheReadTokens: acc.cacheReadTokens + s.cacheReadTokens,
              outputTokens: acc.outputTokens + s.outputTokens,
            }),
            { steps: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 },
          )
        : null;

      sum.subagentCalls.push({
        stream: w.stream,
        toolName: "swarm",
        role: w.name,
        typeName: "swarm-worker",
        workspace: safeWorkspace,
        conversationId: w.conversationId,
        requestedModel: w.requestedModel,
        actualModel: observedModel,
        ...(subTotals
          ? {
              steps: subTotals.steps,
              inputTokens: subTotals.inputTokens,
              cacheReadTokens: subTotals.cacheReadTokens,
              outputTokens: subTotals.outputTokens,
            }
          : {}),
      });
    }

    sum.swarmSummary = {
      toolCalls: swarmState.toolCalls,
      actions: swarmState.actions,
      workersSpawned,
      workspaces: [...survivingWorkspaces].sort(),
      ...(Object.keys(workerModelBreakdown).length > 0 ? { workerModelBreakdown } : {}),
    };
  }

  // Prefer deduplicated parent transcript.jsonl breakdown whenever available (exact child models!)
  let hasParentTranscript = false;
  for (const tStats of parentTranscriptBreakdowns.values()) {
    if (!tStats) continue;
    hasParentTranscript = true;
    for (const [mName, stats] of Object.entries(tStats.breakdown)) {
      const target = ensureBucket(sum.modelBreakdown, mName);
      target.steps += stats.steps;
      target.inputTokens += stats.inputTokens;
      target.cacheReadTokens += stats.cacheReadTokens;
      target.outputTokens += stats.outputTokens;
      target.thinkingTokens += stats.thinkingTokens;
    }
  }
  if (!hasParentTranscript) {
    sum.modelBreakdown = streamFallbackBreakdown;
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
  console.log(`- Models observed (parent sessions): ${res.modelsObserved.join(", ") || "none"}`);
  console.log(`- Tool & subagent calls: ${res.numTurns} | File reads: ${res.filesRead} | Wall seconds (reported): ${res.seconds}s\n`);

  console.log("## Parent Session Model Breakdown\n");
  console.log("| Actual Model | Steps (% share) | Fresh Input | Cache Read | Output (% share) | Thinking |");
  console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const [m, s] of Object.entries(res.modelBreakdown).sort((a, b) => b[1].outputTokens - a[1].outputTokens)) {
    const stepPct = totalSteps > 0 ? ((s.steps / totalSteps) * 100).toFixed(1) : "0.0";
    const outPct = totalOut > 0 ? ((s.outputTokens / totalOut) * 100).toFixed(1) : "0.0";
    console.log(
      `| \`${m}\` | ${s.steps} (${stepPct}%) | ${s.inputTokens.toLocaleString("en-US")} | ${s.cacheReadTokens.toLocaleString("en-US")} | ${s.outputTokens.toLocaleString("en-US")} (${outPct}%) | ${s.thinkingTokens.toLocaleString("en-US")} |`,
    );
  }

  if (res.swarmSummary) {
    const sw = res.swarmSummary;
    const actionStr = Object.entries(sw.actions)
      .map(([k, v]) => `${k}:${v}`)
      .join(", ");
    console.log("\n## Swarm Activity & Worker Model Breakdown\n");
    console.log(
      `- Swarm tool calls: ${sw.toolCalls} (${actionStr}) | Workers spawned: ${sw.workersSpawned} | Workspaces: ${sw.workspaces.join(", ") || "inherit"}`,
    );
    if (sw.workerModelBreakdown && Object.keys(sw.workerModelBreakdown).length > 0) {
      const wSteps = Object.values(sw.workerModelBreakdown).reduce((a, b) => a + b.steps, 0);
      const wOut = Object.values(sw.workerModelBreakdown).reduce((a, b) => a + b.outputTokens, 0);
      console.log("\n| Worker Actual Model | Steps (% share) | Fresh Input | Cache Read | Output (% share) | Thinking |");
      console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
      for (const [m, s] of Object.entries(sw.workerModelBreakdown).sort((a, b) => b[1].outputTokens - a[1].outputTokens)) {
        const stepPct = wSteps > 0 ? ((s.steps / wSteps) * 100).toFixed(1) : "0.0";
        const outPct = wOut > 0 ? ((s.outputTokens / wOut) * 100).toFixed(1) : "0.0";
        console.log(
          `| \`${m}\` | ${s.steps} (${stepPct}%) | ${s.inputTokens.toLocaleString("en-US")} | ${s.cacheReadTokens.toLocaleString("en-US")} | ${s.outputTokens.toLocaleString("en-US")} (${outPct}%) | ${s.thinkingTokens.toLocaleString("en-US")} |`,
        );
      }
    }
  }

  console.log("\n## Per-Conversation Model Handoff Timeline\n");
  const shownConvs = new Set();
  for (const st of res.perStream) {
    const key = st.conversationId ?? st.file;
    if (st.conversationId && shownConvs.has(key)) continue;
    shownConvs.add(key);
    console.log(`- \`${st.file}\` (${st.source}): ${st.timeline.join(" -> ") || "no usage steps"}`);
  }

  if (res.subagentCalls.length > 0) {
    console.log("\n## Subagent / Swarm Worker Dispatches\n");
    console.log("| Stream | Role | Type | Observed Model | Steps | Fresh Input | Cache Read | Output |");
    console.log("| --- | --- | --- | --- | ---: | ---: | ---: | ---: |");
    for (const c of res.subagentCalls) {
      const stepsStr = c.steps !== undefined ? String(c.steps) : "-";
      const inStr = c.inputTokens !== undefined ? c.inputTokens.toLocaleString("en-US") : "-";
      const cacheStr = c.cacheReadTokens !== undefined ? c.cacheReadTokens.toLocaleString("en-US") : "-";
      const outStr = c.outputTokens !== undefined ? c.outputTokens.toLocaleString("en-US") : "-";
      console.log(
        `| \`${c.stream}\` | ${c.role} | \`${c.typeName ?? c.toolName}\` | \`${c.actualModel}\` | ${stepsStr} | ${inStr} | ${cacheStr} | ${outStr} |`,
      );
    }
  }
}
