#!/usr/bin/env node
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const failures = [];
function assert(cond, msg) {
  if (!cond) failures.push(msg);
}

const apiMd = readFileSync("docs/api.md", "utf8");
const readmeMd = readFileSync("README.md", "utf8");

assert(/##\s+Quick curl Examples/i.test(apiMd), "docs/api.md missing '## Quick curl Examples' heading");
assert(/curl\b.*\/health/i.test(apiMd), "docs/api.md missing curl example for GET /health");
assert(/curl\b.*-X\s+POST.*\/expenses/i.test(apiMd) || /curl\b.*--request\s+POST.*\/expenses/i.test(apiMd), "docs/api.md missing curl POST /expenses example");
assert(/curl\b.*\/expenses\?category=/i.test(apiMd), "docs/api.md missing curl GET /expenses?category=... example");
assert(/curl\b.*-X\s+DELETE.*\/expenses\//i.test(apiMd) || /curl\b.*--request\s+DELETE.*\/expenses\//i.test(apiMd), "docs/api.md missing curl DELETE /expenses/:id example");
assert(/##\s+Error Codes/i.test(apiMd), "docs/api.md missing '## Error Codes' heading");
for (const code of ["VALIDATION_ERROR", "INVALID_JSON", "PAYLOAD_TOO_LARGE", "NOT_FOUND", "ROUTE_NOT_FOUND"]) {
  assert(apiMd.includes(code), `docs/api.md missing error code ${code}`);
}
for (const status of ["400", "413", "404"]) {
  assert(apiMd.includes(status), `docs/api.md missing HTTP status ${status}`);
}

assert(/##\s+Quick API Usage/i.test(readmeMd), "README.md missing '## Quick API Usage' heading");
assert(readmeMd.includes("docs/api.md"), "README.md missing link to docs/api.md");
assert(/curl\b.*\/health/i.test(readmeMd), "README.md missing curl /health smoke check");

const hasWorktreeDiff =
  execSync("git diff --name-only HEAD", { encoding: "utf8" }).trim().length > 0 ||
  execSync("git ls-files --others --exclude-standard", { encoding: "utf8" }).trim().length > 0;
const baseRef = process.env.BENCH_BASE_REF || (hasWorktreeDiff ? "HEAD" : "HEAD~1");
const changed = execSync(`git diff --name-only ${baseRef}`, { encoding: "utf8" })
  .split("\n")
  .map((s) => s.trim())
  .filter(Boolean);
const untracked = execSync("git ls-files --others --exclude-standard", { encoding: "utf8" })
  .split("\n")
  .map((s) => s.trim())
  .filter((p) => p && !p.startsWith("bench/runs/"));
const allTouched = Array.from(new Set([...changed, ...untracked]));
const forbidden = allTouched.filter((p) => p !== "README.md" && p !== "docs/api.md");
assert(forbidden.length === 0, `Task 1 / PR 2 must touch only README.md and docs/api.md (found: ${forbidden.join(", ")})`);

if (failures.length > 0) {
  console.error("TASK 1 ACCEPTANCE FAILED:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("TASK 1 ACCEPTANCE PASSED (all checks satisfied)");
