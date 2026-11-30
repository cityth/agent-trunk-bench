#!/usr/bin/env node
/**
 * Deterministic regression sensor for Track D benchmark harness & docs SSOT:
 * 1. Ensures checkFrozenPublicContract fails closed on invalid --frozen-base-ref.
 * 2. Ensures parse_acceptance_counts in run-agy-sequence-v2.sh matches both plain
 *    and parenthesized FAIL labels (e.g. `0/1 FAIL (FROZEN_CONTRACT_VIOLATED)`).
 * 3. Ensures every `*Error` class documented in Layer 1 provider docs is actually
 *    exported by its provider package.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// 1. Fail-closed check for invalid --frozen-base-ref
const invalidRefRes = spawnSync(
  "node",
  [
    "bench/record-run.mjs",
    "--task",
    "track-d-pr1",
    "--mode",
    "agent-trunk",
    "--base-ref",
    "HEAD",
    "--frozen-base-ref",
    "nonexistent-ref-for-sensor",
  ],
  { encoding: "utf8" },
);
assert.notEqual(invalidRefRes.status, 0, "record-run.mjs must fail closed on invalid --frozen-base-ref");
assert.match(
  `${invalidRefRes.stdout}\n${invalidRefRes.stderr}`,
  /FROZEN_CONTRACT_CHECK_ERROR/,
  "record-run.mjs must report FROZEN_CONTRACT_CHECK_ERROR on invalid ref",
);

// 2. parse_acceptance_counts regex in run-agy-sequence-v2.sh
const runnerSrc = readFileSync("bench/run-agy-sequence-v2.sh", "utf8");
const regexMatch = /const m = (\/.+\/)\.exec\(text\);/.exec(runnerSrc);
assert.ok(regexMatch?.[1], "Could not locate parse_acceptance_counts regex in run-agy-sequence-v2.sh");
const pattern = new RegExp(regexMatch[1].slice(1, -1));
for (const [sample, expected] of [
  ["| 2026-11-30 | T1 | track-d-pr1 | vanilla | ... | 4/4 PASS |", ["4", "4"]],
  ["| 2026-11-30 | T1 | track-d-pr1 | vanilla | ... | 0/1 FAIL (FROZEN_CONTRACT_VIOLATED) |", ["0", "1"]],
  ["| 2026-11-30 | T1 | track-d-pr1 | vanilla | ... | 0/1 FAIL (FROZEN_CONTRACT_CHECK_ERROR) |", ["0", "1"]],
]) {
  const m = pattern.exec(sample);
  assert.ok(m, `Regex failed to match sample: ${sample}`);
  assert.deepEqual([m[1], m[2]], expected);
}

// 3. Layer 1 provider & user-db docs error classes match real exported classes
for (const [docPath, srcPath] of [
  ["track-d/docs/architecture.md", "track-d/packages/user-db/src/index.ts"],
  ["track-d/docs/legacy-contracts.md", "track-d/packages/legacy-provider/src/index.ts"],
  ["track-d/docs/provider-b-api.md", "track-d/packages/new-provider/src/index.ts"],
]) {
  const doc = readFileSync(docPath, "utf8");
  const src = readFileSync(srcPath, "utf8");
  const docErrors = new Set([...doc.matchAll(/`([A-Z][A-Za-z0-9]*Error)`/g)].map((m) => m[1]));
  assert.ok(docErrors.size > 0, `Expected at least one documented error class in ${docPath}`);
  for (const errClass of docErrors) {
    assert.match(
      src,
      new RegExp(`export class ${errClass}\\b`),
      `${docPath} documents \`${errClass}\` but ${srcPath} does not export it`,
    );
  }
}

console.log("Track D harness regression sensor: ALL CHECKS PASSED.");
