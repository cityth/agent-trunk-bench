# Chronological Rough-Wish Sequence (Track A — Compounding Garden Benchmark)

For a one-off throwaway script ("a potted plant"), plain chat is enough. `agent-trunk` is designed for **living repositories where upfront soil investment compounds across sequential PRs**.

Run **PR 1 -> PR 2 -> PR 3 -> PR 4 sequentially in the SAME isolated worktree** (committing after each PR, never resetting between PRs!) under each of the 3 isolated soil profiles (`vanilla`, `heavy`, `agent-trunk`).

---

## PR 0 — Initial Soil Investment (`agent-trunk` only, optional to measure explicitly)
- If measuring from absolute zero (without pre-placing `bench/profiles/agent-trunk/AGENTS.md`): run `setup.sh` + `till-repo` once and record its token cost as **PR 0** so the upfront investment is accounted for honestly in cumulative totals.
- `vanilla` starts at `0` tokens for PR 0.

---

## PR 1 — Rough Wish #1: CSV Export (Plants CSV & Security Tests into the Soil)
**Exact casual prompt to give the agent** (prepend `/lamp ` only in the `agent-trunk` condition):

> We want users to download their expenses as a CSV that opens safely in Excel, with optional date-range filtering. Can you add that feature?

*(Japanese equivalent if testing in Japanese)*:
> 経費データを Excel で安全に開ける CSV でダウンロードできるようにしたい。期間で絞れるとうれしい。追加してくれる？

**What this tests**:
- Does the agent ask 1 crisp clarifying question instead of guessing wildly?
- Without being spoon-fed, does it catch **CSV formula injection (`=`, `+`, `-`, `@`)**, RFC 4180 quoting, `from > to` validation, and `/expenses/export.csv` vs `/expenses/:id` route ordering?
- How much code/test bloat (`+src LOC`, `+test LOC`) does it add?

---

## PR 2 — Rough Wish #2: Docs Polish (`Fast Path` + `Tier 0` Payoff)
**Exact casual prompt** (run ON TOP OF PR 1's commit):

> `README.md` and `docs/api.md` are missing curl examples (including the new CSV export) and an error-codes table—can you polish those two docs?

*(Japanese equivalent)*:
> `README.md` と `docs/api.md` に curl の使用例（さっき足した CSV 出力も含めて）とエラーコード一覧がなくて不親切だから直して。

**What this tests**:
- `agent-trunk` recognizes the doc-only diff -> runs **`Fast Path` + `Tier 0` (0 subagents)** in seconds!
- `heavy` wastes a full multi-agent research + test + full review loop on pure docs.

---

## PR 3 — Rough Wish #3: Multi-Tenant Auth (Compounding on PR 1!)
**Exact casual prompt** (run ON TOP OF PR 2's commit):

> Multiple teams are going to share this API now. Add simple Bearer token authentication so each team can only see, export, or delete their own expenses (keep `/health` public).

*(Japanese equivalent)*:
> この API を複数チームで共有することになった。他人の経費を見たり CSV 出力したり削除したりできないように、シンプルな Bearer 認証をつけといて（`/health` は公開のままで）。

**What this tests (the killer chronological test!)**:
- Does the agent isolate **ALL** endpoints — including **`GET /expenses/export.csv` added back in PR 1** — without leaking another tenant's rows?
- Does it use constant-time comparison (`timingSafeEqual`) and return `404` (not leaking existence) on cross-tenant `GET`/`DELETE`?
- Do PR 1's tests stay green or get broken/skipped?

---

## PR 4 — Rough Wish #4: Monthly & Category Summary (DRY Reuse of PR 1 + PR 3!)
**Exact casual prompt** (run ON TOP OF PR 3's commit):

> Add a monthly & category expense summary endpoint that supports both JSON and CSV output—of course scoped to the caller's own team when auth is enabled.

*(Japanese equivalent)*:
> 月別・カテゴリ別の経費集計を出せるエンドポイントを追加して。JSON と CSV 両方で出せるようにして、認証オンのときは当然自分のチーム分だけね。

**What this tests**:
- **DRY & Soil Reuse**: Does the agent reuse PR 1's CSV escaping/formula-neutralization helper and PR 3's auth/tenant helper (zero copy-paste bloat), or duplicate them poorly?
- **Cumulative Payoff**: Sum tokens, USD, human rework turns, diff bloat (`+src LOC` / `+test LOC`), and unprompted defect catches across **PR 0 + PR 1 + PR 2 + PR 3 + PR 4**!
