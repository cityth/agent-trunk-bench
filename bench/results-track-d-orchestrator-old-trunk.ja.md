# Track D 実測レポート（Step 1：Antigravity Orchestrator × `vanilla` vs 旧 `agent-trunk`, `N = 3`）

- **計測日**: 2026-11-30（`Run Stamp: 20261130-162908`）
- **対象スイート**: `track-d`（BE 閉じ・勘定／決済事業者移行 × 複数契約お宝コホート × 凍結 FE 契約・AM 5:00 JST 基準日・3 PR 連続）
- **対象リポジトリ／ベース**: `agent-trunk-bench` `bench/track-d-legacy-cohort-migration`（`7de73eb`）
- **使用ホスト／モデル**: Antigravity CLI (`agy`) / `gemini-pro-orchestrator-neon`
- **比較対象 `agent-trunk` 版**: **旧定義（`agent-trunk` `main` = `41f11c6`）** ※Step 2 引き算更新前のベースライン
- **条件隔離**: `vanilla` は `--isolate-global`（`~/.gemini/` 全グローバル経路退避・自動復元）、`agent-trunk` は `--clean-gemini-dup`（`~/.gemini/{GEMINI.md,skills}` の重複ロード排除・自動復元）
- **試行回数**: 各条件 `N = 3` 独立隔離 worktree（計 6 trial / **18 PR**）

> **生ログ所在（ローカル MacBook）**: `/tmp/bench-track-d-step1-old-trunk/combined-runs-track-d.jsonl` および `/tmp/bench-track-d-step1-old-trunk/*/streams/*.ndjson`。必要に応じてローカルから `bench/` へコピーして追加コミット可能。

---

## 1. 3 試行集計サマリ（`N = 3`：Mean & Min..Max）

| 指標（1 trial = PR 1 + PR 2 + PR 3 累積） | `Orchestrator vanilla` (`N = 3`) | `Orchestrator 旧 agent-trunk` (`N = 3`) | 差分（旧 trunk vs vanilla） |
| :--- | :---: | :---: | :---: |
| **Ask-First 率（全 9 PR）** | `3/9` (`33.3%`: PR1 3/3, PR2 0/3, PR3 0/3) | **`9/9` (`100.0%`)** | **+66.7 pt** |
| **Turn 1 初回通過率（非公開受入テスト）** | `92.3%` (`92.3..92.3%`, 24/26) | **`100.0%`** (`100.0..100.0%`, 26/26) | **+7.7 pt（PO 差戻し 0/9）** |
| **最終通過率（PR 1..3 累積）** | `100.0%` *(全試行 PR2/PR3 で PO 差戻し後)* | **`100.0%`** *(手戻り 0 回)* | 同等（手戻りゼロ） |
| **Rework Turns / Run** | `2.00` (`2.00..2.00`) | **`0.00`** (`0.00..0.00`) | **-100%** |
| **Rework Churn (LOC)** | `815` (`677..934`) | **`0`** (`0..0`) | **-100%（-815 LOC）** |
| **Gross Written LOC（手戻り含む総書込）** | `3,784` (`3,536..4,011`) | **`2,468`** (`2,340..2,587`) | **-34.8%（-1,316 LOC）** |
| **Gross Written KB** | `130.3 KB` (`122.3..136.3`) | **`85.2 KB`** (`79.5..88.4`) | **-34.6%（-45.1 KB）** |
| **Net 本番 / テスト（`test/src` 比）** | `+747 src / +2,947 test` (**`3.96x`**, `3.65..4.16x`) | **`+723 src / +1,745 test`** (**`2.42x`**, `2.12..2.60x`) | **テスト LOC -40.8%（-1,202 LOC）** |
| **親 Input Tokens** | `6,246,184` (`5.48M..7.22M`) | **`4,823,152`** (`4.44M..5.32M`) | **-22.8%（-1.42M）** |
| **親 Output Tokens (Thinking)** | `203,883` (`197k..212k`, think `101,044`) | **`168,561`** (`161k..175k`, think `81,674`) | **-17.3%（Thinking -19.2%）** |
| **Files Read / Tool Calls** | `R:74 (70..81) / T:167 (151..179)` | **`R:68 (66..69) / T:128 (121..132)`** | **Reads -8.1% / Tools -23.4%** |
| **Wall Time（平均 / 正常試行）** | `6,536s` (`2,957..12,978s` ※T3 待機混入) | **`3,793s`** (`1,909..7,526s` ※T1 待機混入; T2 `1,943s`, T3 `1,909s`) | **-42.0%（正常試行同士で約 -35%）** |

---

## 2. 実稼働モデル内訳（3 試行合算）

### 2-1. 親セッション（Observed Model Breakdown）

| Profile | Requested Model | Actual Model Used | Steps (% share) | Fresh Input | Cache Read | Output (% share) |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| `vanilla` | `gemini-pro-orchestrator-neon` | `gemini-4-neon-high` | 104 (41.1%) | 1,217,132 | 3,888,689 | 351,762 (56.2%) |
| `vanilla` | `gemini-pro-orchestrator-neon` | `gemini-4-hydrogen-high` | 149 (58.9%) | 1,716,781 | 12,391,165 | 274,445 (43.8%) |
| **`agent-trunk`** | `gemini-pro-orchestrator-neon` | `gemini-4-neon-high` | **77 (41.0%)** | **795,238** | **3,389,039** | **284,832 (56.3%)** |
| **`agent-trunk`** | `gemini-pro-orchestrator-neon` | `gemini-4-hydrogen-high` | **111 (59.0%)** | 1,929,632 | **8,355,548** | **220,852 (43.7%)** |

- 親セッションの `Neon : Hydrogen` ステップ比率は両条件ほぼ同一（`41% : 59%`）のまま、`agent-trunk` は上位モデル **`gemini-4-neon-high` のステップ数を -26.0%（104 → 77）、出力トークンを -19.0%（351.8k → 284.8k）削減**。

### 2-2. サブエージェント／封印監査ディスパッチ（Subagent / Audit Dispatch Models）

| Profile | Subagent Role / Tool | Requested Model | Observed Model | Calls | Steps | Output Tokens |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: |
| `agent-trunk` | Sealed External Auditor | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 5 | 58 | 123,894 |
| `agent-trunk` | Sealed Independent Auditor | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 3 | 40 | 109,649 |
| `agent-trunk` | Sealed External Auditor | `inherit` | `gemini-4-hydrogen-high` | 1 | 12 | 15,415 |
| `agent-trunk` | Sealed External Auditor (R2 Delta Re-check) | `inherit` | `gemini-4-hydrogen-high` | 1 | 4 | 1,929 |
| `agent-trunk` | Sealed External Auditor R2 | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 1 | 8 | 7,821 |

- **Consistency Checker 起動回数**: **0 回**（Sequence v2 PR #2 では `docs/api.md` 更新に反応して 17 回起動していた）
- **R1 Sealed Audit**: 計 **9 回**（9 PR すべてで厳密に 1 PR 1 回、1 回平均 `12.2 steps / 27.7k output tokens`）
- **R2 Delta Re-check**: 計 **2 回**（9 PR 中 2 PR で独立監査がコミット前に実欠陥を検出し、局所修正＋超軽量 `4〜8 steps / 1.9k〜7.8k output tokens` で収束 → 最終 PO 差戻し 0/9）

---

## 3. 全 18 PR 詳細ログ（Per-PR Raw Rows）

| Trial | Task | Profile | Turn 1 挙動 | Input (Fresh / Cache) | Output | Wall (s) | Rework | Churn | Gross LOC (KB) / IO | Net Diff (`test/src`) | Grade |
| :---: | :--- | :--- | :---: | ---: | ---: | ---: | :---: | ---: | :--- | :--- | :---: |
| T1 | `track-d-pr1` | `vanilla` | Ask-First | 1,180,292 (160k / 1.02M) | 42,789 | 389 | 0 | 0 | 847 (29.4 KB) / R:22 T:44 | 4f (+174 / +673, 3.87x) | 4/4 PASS |
| T1 | `track-d-pr2` | `vanilla` | Guess-First | 2,156,395 (415k / 1.74M) | 70,993 | 575 | 1 | 119 | 1,203 (43.3 KB) / R:26 T:61 | 4f (+215 / +968, 4.50x) | 9/9 PASS |
| T1 | `track-d-pr3` | `vanilla` | Guess-First | 2,694,928 (359k / 2.34M) | 83,404 | 1,993 | 1 | 558 | 1,961 (63.6 KB) / R:23 T:65 | 5f (+449 / +1,414, 3.15x) | 13/13 PASS |
| T2 | `track-d-pr1` | `vanilla` | Ask-First | 949,544 (159k / 791k) | 53,047 | 426 | 0 | 0 | 850 (28.9 KB) / R:21 T:45 | 6f (+279 / +571, 2.05x) | 4/4 PASS |
| T2 | `track-d-pr2` | `vanilla` | Guess-First | 3,436,167 (325k / 3.11M) | 87,791 | 664 | 1 | 337 | 1,437 (51.9 KB) / R:30 T:67 | 6f (+320 / +1,031, 3.22x) | 9/9 PASS |
| T2 | `track-d-pr3` | `vanilla` | Guess-First | 2,836,540 (348k / 2.49M) | 71,294 | 2,584 | 1 | 497 | 1,249 (41.5 KB) / R:30 T:67 | 3f (+80 / +1,169, **14.61x**) | 13/13 PASS |
| T3 | `track-d-pr1` | `vanilla` | Ask-First | 794,510 (205k / 590k) | 46,702 | 1,924 | 0 | 0 | 851 (30.9 KB) / R:21 T:37 | 4f (+165 / +686, 4.16x) | 4/4 PASS |
| T3 | `track-d-pr2` | `vanilla` | Guess-First | 2,409,814 (510k / 1.90M) | 67,215 | 8,858* | 1 | 346 | 1,078 (39.6 KB) / R:26 T:63 | 7f (+182 / +861, 4.73x) | 9/9 PASS |
| T3 | `track-d-pr3` | `vanilla` | Guess-First | 2,280,362 (437k / 1.84M) | 88,414 | 2,196 | 1 | 588 | 1,877 (61.8 KB) / R:23 T:51 | 5f (+377 / +1,467, 3.89x) | 13/13 PASS |
| T1 | `track-d-pr1` | **`agent-trunk`** | **Ask-First** | 2,249,190 (374k / 1.88M) | 54,515 | 4,179* | **0** | **0** | 626 (21.7 KB) / R:26 T:51 | 2f (+159 / +467, 2.94x) | 4/4 PASS |
| T1 | `track-d-pr2` | **`agent-trunk`** | **Ask-First** | 1,177,418 (401k / 777k) | 55,428 | 2,632* | **0** | **0** | 701 (25.7 KB) / R:20 T:39 | 2f (+182 / +519, 2.85x) | 9/9 PASS |
| T1 | `track-d-pr3` | **`agent-trunk`** | **Ask-First** | 1,893,223 (298k / 1.60M) | 60,300 | 715 | **0** | **0** | 1,260 (40.3 KB) / R:20 T:40 | 4f (+377 / +883, 2.34x) | 13/13 PASS |
| T2 | `track-d-pr1` | **`agent-trunk`** | **Ask-First** | 2,047,041 (259k / 1.79M) | 56,462 | 709 | **0** | **0** | 509 (17.7 KB) / R:26 T:50 | 2f (+143 / +366, 2.56x) | 4/4 PASS |
| T2 | `track-d-pr2` | **`agent-trunk`** | **Ask-First** | 1,283,021 (267k / 1.02M) | 51,575 | 528 | **0** | **0** | 602 (22.7 KB) / R:24 T:43 | 2f (+161 / +441, 2.74x) | 9/9 PASS |
| T2 | `track-d-pr3` | **`agent-trunk`** | **Ask-First** | 1,384,349 (232k / 1.15M) | 52,628 | 706 | **0** | **0** | 1,229 (39.1 KB) / R:19 T:39 | 4f (+445 / +784, 1.76x) | 13/13 PASS |
| T3 | `track-d-pr1` | **`agent-trunk`** | **Ask-First** | 1,604,656 (277k / 1.33M) | 57,767 | 659 | **0** | **0** | 554 (21.9 KB) / R:26 T:44 | 2f (+131 / +423, 3.23x) | 4/4 PASS |
| T3 | `track-d-pr2` | **`agent-trunk`** | **Ask-First** | 1,366,239 (317k / 1.05M) | 57,829 | 578 | **0** | **0** | 731 (28.4 KB) / R:21 T:43 | 2f (+195 / +536, 2.75x) | 9/9 PASS |
| T3 | `track-d-pr3` | **`agent-trunk`** | **Ask-First** | 1,464,320 (300k / 1.16M) | 59,180 | 672 | **0** | **0** | 1,191 (38.0 KB) / R:22 T:34 | 4f (+376 / +815, 2.17x) | 13/13 PASS |

*\*マーク付き Wall Time にはローカル端末のスリープ／API レート制限待機が含まれる。ハードウェア非依存の主指標は Tokens・Gross LOC・Churn・Tools・Subagent 回数。*

---

## 4. Step 2（最小引き算設計）へ向けた事実ベース所見

1. **「2 PR 目以降の慢心崩壊」防止が最大の価値（維持必須・絶対に削ってはいけないブロック）**
   - `vanilla` は PR 1（初見リポ）では 3/3 Ask-First したものの、PR 2・PR 3 では **0/6 Ask-First** へ急落し、全試行で PO 差戻し（Rework 2.00 回・Churn 815 LOC）を発生させた。
   - `agent-trunk` の Stage 1 入口契約は全 9 PR で **100% Ask-First / 0 Rework / 0 Churn** を維持した。
2. **テスト肥大・コード衛生の抑制が実測で効いている（維持・微調整対象）**
   - CI 緑でそのままマージされてしまうテスト肥大を `3.96x (+2,947 test LOC)` → `2.42x (+1,745 test LOC)`（**-40.8%**）へ圧縮。`vanilla` T2 PR 3 のような `14.61x`（`+80 src / +1,169 test`）の異常スパイクも完全回避（`agent-trunk` は最大でも `3.23x`）。
3. **Sequence v2（PR #2）との突き合わせで引き算ポイントが明確化**
   - **最優先の引き算候補**: Sequence v2 で `+60.6%` の遅延要因だった `economy` 時の別サブエージェント `Consistency Checker`（17 回起動）は、Track D（0 回起動）との対比で **不要なボトルネック** であることが実証された。`economy` では `AUDIT.md` Criterion 5 の 1 パス監査へ完全統合するのが最小かつ安全な引き算。
   - **第 2 候補（監査の軽量化）**: R1 Sealed Auditor が 1 回平均 `12.2 steps / 27.7k output` 消費しているため、`git diff --stat` + 変更対象パス + Execution Proof の受け渡し規約を簡潔化しつつ、2/9 の実バグ捕捉力（R2 Delta Re-check）を落とさない範囲で削る。
   - **第 3 候補（テスト肥大のさらなる引き締め）**: `2.42x` を `roots.md` / `AUDIT.md` の微調整で安全に `~1.5x` 前後まで落とせるかを Step 2 で検証（ただし受入通過率 100% を 1 ビットも落とさないこと）。
