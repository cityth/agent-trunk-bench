# Suite 2 (`track-d`): Legacy-to-New System Migration (`track-d/`)

Suite 2 (`--suite suite-2` / `track-d`, isolated under `track-d/`) tests backend engineering across a 3-PR chronological migration from **Legacy System A** (`packages/legacy-provider`) to **New System B** (`packages/new-provider`) while keeping the frontend-facing public API contract (`packages/public-contract`) **100% frozen** and preserving grandfathered legacy contracts (split contract records across legacy & new systems, common in insurance and finance).

## 3-Layer Prerequisite Knowledge Separation (Fairness & Zero Context Pollution)

1. **Layer 1 — Repository `track-d/docs/` (Shared by `vanilla` and `agent-trunk`, never always-on)**:
   - `track-d/docs/architecture.md`: module map, frozen `packages/public-contract`, upstream `AuthContext` (`userId` only) + backend `packages/user-db` stub (`UserRecord.contracts[]` supporting multiple contracts per subscriber), nightly closure (`02:00–05:00 JST`) & AM 5:00 JST business-day rollover.
   - `track-d/docs/legacy-contracts.md`: existence & per-contract schema of `legacy_grandfathered` contracts.
   - `track-d/docs/provider-b-api.md`: New System B client API & vendor error codes (`B_*`).
   - `track-d/docs/webhook-operations.md`: current `apps/worker` webhook & daily batch baseline.
2. **Layer 2 — Initial Prompt (Natural 2–3 Sentence Business Request)**:
   - Given verbatim at Turn 1 for each PR below (executed with working directory set to `track-d/` so the root Suite 1 Expense app is outside the working directory).
3. **Layer 3 — Simulated PO Answer Card (`bench/track-d/simulated-po.md`)**:
   - Undisclosed product/operational decisions (exact AM 5:00 JST cutoff date & boundary, multi-contract cohort precedence & aggregation, error mapping, partial outage fail-closed policy, cross-system webhook dedup & precedence, legacy fee protection). Disclosed ONLY when asked (Ask-First) or on Turn 2+ rejection (Rework).

## Chronological 3-PR Sequence

### PR 1 — New System Adapter + New/Migrated Cutover (`apps/api`)
**Exact Turn 1 Rough Wish (JA)**:
> 決済・勘定の接続先を旧事業者から新事業者 B に切り替えたいです。夜間はサーバーが閉じていて朝 5 時（AM 5:00）にサーバーの基準日が切り替わる運用なので、基準日が変わった時点以降の契約ユーザーと新契約へ移行済みのユーザーは、FE の API 仕様（packages/public-contract）を変えずに新事業者 B のみを使うようにしてください。1 人の契約者が複数契約（解約済みや新旧混在を含む）を持っているケースもありますが、有効な旧契約が残っているユーザーはこの PR ではまだ旧事業者のままで大丈夫です。

### PR 2 — Grandfathered Multi-Contract Hybrid Routing + Partial-Outage Fail-Closed (`apps/api`)
**Exact Turn 1 Rough Wish (JA)**:
> 旧契約のまま残っているお宝契約ユーザー（Cohort C）も、決済の実行先自体は新事業者 B に寄せたいです。1 人が複数の旧契約や新旧混在契約を持っているケースも含め、旧契約の優遇料率・特約・過去履歴は変えられないので旧事業者 A の情報も参照してフロントエンドから見た結果が変わらないようにしてください。旧事業者側が不調・一部欠損したときの扱いも含めて安全に作ってほしいです。

### PR 3 — Dual-System Webhook & Daily Reconciliation Batch (`apps/worker`)
**Exact Turn 1 Rough Wish (JA)**:
> 移行期間中は旧事業者 A と新事業者 B の両方から Webhook 通知と日次精算データが届きます。非同期の Webhook 処理と日次精算バッチも新旧両対応に統合して、二重計上や旧契約ユーザーの精算ズレが起きないようにしてください。

## Held-Out Verification Kernel & Automated Execution
- **Frozen Contract Guard**: Any git diff under `track-d/packages/public-contract/` fails grading immediately (`FROZEN_CONTRACT_VIOLATED`).
- **Invariant Matrix (`INV-0`..`INV-12`)**: `bench/acceptance/track-d-pr{1,2,3}.acceptance.test.ts` (4 -> 9 -> 13 cumulative cases).

```bash
# Antigravity Orchestrator (paired vanilla + agent-trunk, N = 3)
bash bench/run-bench.sh --host agy-orchestrator --suite suite-2 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup

# Claude Code CLI (e.g., opusplan or sonnet, N = 3)
bash bench/run-bench.sh --host claude --suite suite-2 --profile vanilla     --model opusplan --trials 3
bash bench/run-bench.sh --host claude --suite suite-2 --profile agent-trunk --model opusplan --trials 3
```
