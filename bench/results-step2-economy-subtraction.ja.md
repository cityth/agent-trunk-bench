# Step 2 実測レポート（`agent-trunk` 最小引き算：`41f11c6` vs `34d8145`、Sequence v2 & Track D 各 `N = 3`）

- **計測日**: 2026-11-30〜2026-12-01（Sequence v2 `Run Stamp: 20261201-025139` / Track D `Run Stamp: 20261201-043317`）
- **対象スイート**:
  - `sequence-v2`（ベース `main` = `70c7826`、3 PR × 3 試行 = 9 PR）
  - `track-d`（ベース `bench/track-d-legacy-cohort-migration` = `e2b435c`、3 PR × 3 試行 = 9 PR）
- **使用ホスト／モデル**: Antigravity CLI (`agy`) / `gemini-pro-orchestrator-neon`
- **比較対象 `agent-trunk` 版**:
  - **旧定義（Baseline）**: `agent-trunk` `main` = `41f11c6`（タグ `v1.0.0-pre-step2`）
  - **新定義（Candidate）**: `agent-trunk` `feat/step2-economy-subtraction` = `34d8145`
    - `economy` 時の別サブエージェント `consistency` 廃止（`AUDIT.md` Criterion 5 の 1 パスへ統合、`consistency` は `full` 専用に SSOT 統一）
    - 常時読み込みルール重複圧縮（`principles.md`: `7,588 → 5,957 B (-21.5%)`、`model-routing.md`: `7,955 → 6,581 B (-17.3%)`、`roots.md`: `3,296 B` 無変更）
    - `AUDIT.md` バイト同一スリム化（`8,433 → 6,255 B (-25.8%)`、差分起点検査＆コンパクトハンドオフ規約を追加）
    - `scripts/check-drift.sh` 文字数上限引き締め＋回帰ガード追加
- **条件隔離**: 両スイートとも `--clean-gemini-dup`（`~/.gemini/{GEMINI.md,skills}` の重複ロード排除・終了時自動復元）

> **生ログ所在（ローカル端末）**:
> - Sequence v2: `/tmp/bench-seqv2-step2-new-trunk/agent-trunk-gemini-pro-orchestrator-neon/runs-v2.jsonl`
> - Track D: `/tmp/bench-track-d-step2-new-trunk/agent-trunk-gemini-pro-orchestrator-neon/runs-track-d.jsonl`

---

## 1. Sequence v2 比較サマリ（`N = 3`, PR 1..3 累積の Mean & Min..Max）

ベースライン比較対象は PR #2（`bench/orchestrator-n3-results` の `vanilla` および旧 `agent-trunk` `41f11c6`）。全 9 PR で受入テスト（`6/6`, `6/6`, `17/17`）を初回 100% 通過。

| 指標（1 trial = 3 PR 累積） | `vanilla` (PR #2) | 旧 `agent-trunk` (`41f11c6`) | **新 `agent-trunk` (`34d8145`)** | 旧 → 新 の変化 |
| :--- | :---: | :---: | :---: | :---: |
| **Ask-First 発火率** | `8/9` (`88.9%`) | `9/9` (`100.0%`) | **`9/9` (`100.0%`)** | 維持 |
| **Turn 1 初回通過率** | `94.3%` (`82.8..100.0`) | `100.0%` (`100.0..100.0`) | **`100.0%`** (`100.0..100.0`) | 維持 |
| **Rework Turns / Churn** | `0.33` / `380 LOC` | `0.00` / `0 LOC` | **`0.00` / `0 LOC`** | 維持 |
| **Gross Written LOC** | `3,758` (`3,448..4,289`) | `3,026` (`2,853..3,155`) | **`2,996`** (`2,812..3,116`) | **-1.0%** (`-30 LOC`) |
| **Gross Written KB** | `130.6 KB` | `107.7 KB` | **`106.6 KB`** (`99.7..111.7`) | **-1.0%** |
| **Net 本番 / テスト (`test/src`)** | `+1,889 / +1,585` (`0.84x`) | `+1,887 / +1,060` (`0.56x` [`0.51..0.63`]) | **`+1,888 / +1,046`** (**`0.56x`** [`0.50..0.58`]) | 維持（分散縮小） |
| **親 Input Tokens** | `3,456,846` | `4,729,036` | **`4,601,710`** (`4.10M..4.88M`) | **-2.7%** (`-127k`) |
| **親 Output (Thinking)** | `159,612` (`62.7k`) | `187,985` (`85.9k`) | **`179,887`** (`78.0k`) | **-4.3%**（Think **-9.2%**） |
| **Files Read / Tool Calls** | `R:46 / T:139` | `R:50 / T:151` | **`R:48 (45..52) / T:142 (137..150)`** | **ツール -6.0%**（`vanilla` 差 +3 回） |
| **親モデル ステップ比率 (9 PR 計)** | H:105 (61.4%) / N:66 (38.6%) | H:125 (62.5%) / N:75 (37.5%) | **H:126 (66.7%) / N:63 (33.3%)** | **Neon ステップ -16.0%** |
| **Consistency 呼出 (9 PR 計)** | `0 回` | `6 回` (`25 steps / 36.9k out`) | **`0 回`** (`0 steps / 0 out`) | **-100% 完全解消** |
| **サブエージェント実呼出 (9 PR 計)** | `0 回` | `17 回` (`141 steps / 320.0k out`) | **`10 回`** *(R1:9 + R2:1, `102 steps / 273.3k out`)* | **回数 -41.2% / Steps -27.7% / Out -14.6%** |
| **Wall Time (s)** | `1,252s` (`1,141..1,456`) | `2,011s` (`1,903..2,117`) | **`1,912s`** (`1,882..1,968`) | **-99s (-4.9%)**（最大値 `-149s`） |

### Sequence v2 モデル・サブエージェント内訳（新 `agent-trunk`, 3 試行合算）
- **親セッション**: `gemini-4-hydrogen-high` `126 steps (66.7%)`（Fresh `1,747,779` / Cache `9,456,066` / Output `279,053`）、`gemini-4-neon-high` `63 steps (33.3%)`（Fresh `588,582` / Cache `2,012,703` / Output `260,607`）。
- **サブエージェント（実呼出 10 回・100% Hydrogen 系）**:
  - `Sealed External Auditor` (`gemini-4-hydrogen-tiered-xhigh`): 5 回 / 55 steps / 158,629 out
  - `Sealed Independent Auditor` (`gemini-4-hydrogen-tiered-xhigh`): 3 回 / 28 steps / 78,838 out
  - `Sealed External Auditor` (`gemini-4-hydrogen-high`): 1 回 / 10 steps / 16,839 out
  - `Sealed External Auditor (R2 Delta Re-check)` (`gemini-4-hydrogen-tiered-xhigh`): 1 回 / 9 steps / 19,029 out
  - *（別途 `define_subagent` 1 回はツール定義のみでステップ未発生）*

---

## 2. Track D 比較サマリ（`N = 3`, PR 1..3 累積の Mean & Min..Max）

ベースライン比較対象は Step 1 レポート（[`results-track-d-orchestrator-old-trunk.ja.md`](./results-track-d-orchestrator-old-trunk.ja.md)）。全 9 PR で受入テスト（`4/4`, `9/9`, `13/13`）を初回 100% 通過。

| 指標（1 trial = 3 PR 累積） | `vanilla` (Step 1) | 旧 `agent-trunk` (`41f11c6`) | **新 `agent-trunk` (`34d8145`)** | 旧 → 新 | 新 vs `vanilla` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Ask-First 発火率** | `3/9` (`33.3%`) | `9/9` (`100.0%`) | **`9/9` (`100.0%`)** | 維持 | **+66.7 pt** |
| **Turn 1 初回通過率** | `92.3%` (`24/26`) | `100.0%` (`26/26`) | **`100.0%`** (`26/26`) | 維持 | **+7.7 pt** |
| **Rework Turns / Churn** | `2.00` / `815 LOC` | `0.00` / `0 LOC` | **`0.00` / `0 LOC`** | 維持 | **-100%** |
| **Gross Written LOC** | `3,784` (`3,536..4,011`) | `2,468` (`2,340..2,587`) | **`2,250`** (`2,036..2,413`) | **-8.8%** (`-218 LOC`) | **-40.5%** |
| **Gross Written KB** | `130.3 KB` | `85.2 KB` (`79.5..88.4`) | **`77.3 KB`** (`71.7..83.1`) | **-9.2%** (`-7.8 KB`) | **-40.7%** |
| **Net 本番 / テスト (`test/src`)** | `+747 / +2,947` (`3.96x`) | `+723 / +1,745` (`2.42x` [`2.12..2.60`]) | **`+743 / +1,507`** (**`2.04x`** [`1.93..2.21`]) | **テスト LOC -13.6%**（比 **-15.5%**） | **テスト -48.9%** |
| **親 Input Tokens** | `6,246,184` | `4,823,152` | **`4,602,804`** (`4.09M..5.45M`) | **-4.6%**（Fresh **-11.1%**） | **-26.3%** |
| **親 Output (Thinking)** | `203,883` (`101.0k`) | `168,561` (`81.7k`) | **`166,922`** (`79.6k`) | **-1.0%**（Think **-2.5%**） | **-18.1%** |
| **Files Read / Tool Calls** | `R:74 / T:167` | `R:68 / T:128` | **`R:70 (68..73) / T:136 (130..148)`** | `+6.5%` | **Tools -18.6%** |
| **親ステップ (`Neon / Hydrogen`, 9 PR 計)** | `104 / 149` (`253`) | `77 / 111` (`188`) | **`73 / 105` (`178`)** | **-5.3%**（Neon **-5.2%**） | **-29.6%** |
| **監査ディスパッチ (9 PR 計)** | `0 回` | `11 回` (R1:9 + R2:2, `258.7k out`) | **`10 回`** (R1:9 + R2:1, `241.9k out`) | **監査出力 -6.5%**（Consistency 0） | — |
| **Wall Time（全試行 / 正常試行）** | `6,536s` *(T1: `2,957s`)* | `3,793s` *(T2/T3 平均 `1,926s`)* | **`1,786s`** (`1,719..1,861s`, 全試行正常) | **-140s (-7.3%)** *(全試行比 `-52.9%`)* | **-39.6%** *(T1 比)* |

### Track D モデル・サブエージェント内訳（新 `agent-trunk`, 3 試行合算）
- **親セッション**: `gemini-4-neon-high` `73 steps (41.0%)`（Fresh `728,596` / Cache `3,061,549` / Output `287,047` [57.3%]）、`gemini-4-hydrogen-high` `105 steps (59.0%)`（Fresh `1,692,655` / Cache `8,325,611` / Output `213,720` [42.7%]）。
- **サブエージェント（実呼出 10 回・100% Hydrogen 系）**:
  - `Sealed Independent Auditor` (`gemini-4-hydrogen-tiered-xhigh`): 4 回 / 55 steps / 114,574 out
  - `Sealed External Auditor` (`gemini-4-hydrogen-tiered-xhigh`): 3 回 / 41 steps / 88,114 out
  - `Sealed Independent Auditor` (`gemini-4-hydrogen-high`): 2 回 / 22 steps / 27,666 out
  - `Sealed Independent Auditor (R2 Delta Re-check)` (`gemini-4-hydrogen-tiered-xhigh`): 1 回 / 17 steps / 11,517 out

---

## 3. 機械ロールバックゲート実測（`bench/check-regression.mjs`）

Track D の旧トランク（Step 1）vs 新トランク（Step 2）に対する `node bench/check-regression.mjs` 出力（全ガードレール PASS）：

| Metric | Baseline (`41f11c6`) | Candidate (`34d8145`) | Delta |
| :--- | ---: | ---: | ---: |
| Turn 1 First-Pass Rate | 100.0% | 100.0% | 0.0 pt (0.0%) |
| Rework Turns / Run | 0.00 | 0.00 | 0.00 (0.0%) |
| Rework Churn (LOC) | 0 | 0 | 0 (0.0%) |
| Net `test/src` Ratio | 2.42x | 2.04x | -0.38x (-15.5%) |
| Gross Written LOC | 2468 | 2250 | -218 (-8.8%) |
| Gross Written KB | 85.2 | 77.3 | -7.8 (-9.2%) |
| Input Tokens | 4823152 | 4602804 | -220349 (-4.6%) |
| Output Tokens | 168561 | 166922 | -1639 (-1.0%) |
| Thinking Tokens | 81674 | 79628 | -2046 (-2.5%) |
| Tool Calls | 128 | 136 | +8 (+6.5%) |
| Wall Time (s) | 3793 | 1786 | -2007 (-52.9%) |
| Subagent Calls (Audit / Consistency) | 11 (11 / 0) | 10 (10 / 0) | -1 |

---

## 4. 全 18 PR 詳細ログ（新 `agent-trunk` `34d8145`）

### 4-1. Sequence v2（9 PR）

| Trial | Task | Turn 1 挙動 | Input (Fresh / Cache) | Output | Wall (s) | Rework | Churn | Gross LOC (KB) / IO | Net Diff (`test/src`) | Grade |
| :---: | :--- | :---: | ---: | ---: | ---: | :---: | ---: | :--- | :--- | :---: |
| T1 | `v2-pr1` | Ask-First | 1,293,188 (237k / 1.06M) | 55,763 | 566 | 0 | 0 | 1,041 (36.3 KB) / R:17 T:40 | 8f (+657 / +358, 0.54x) | 6/6 PASS |
| T1 | `v2-pr2` | Ask-First | 1,767,748 (308k / 1.46M) | 64,454 | 679 | 0 | 0 | 826 (28.1 KB) / R:18 T:50 | 8f (+598 / +217, 0.36x) | 6/6 PASS |
| T1 | `v2-pr3` | Ask-First | 1,757,051 (374k / 1.38M) | 59,082 | 637 | 0 | 0 | 945 (35.3 KB) / R:17 T:60 | 7f (+488 / +444, 0.91x) | 17/17 PASS |
| T2 | `v2-pr1` | Ask-First | 1,172,201 (196k / 976k) | 55,688 | 565 | 0 | 0 | 1,042 (36.4 KB) / R:17 T:42 | 8f (+672 / +331, 0.49x) | 6/6 PASS |
| T2 | `v2-pr2` | Ask-First | 1,272,298 (237k / 1.04M) | 69,708 | 702 | 0 | 0 | 1,138 (37.2 KB) / R:15 T:46 | 8f (+819 / +302, 0.37x) | 6/6 PASS |
| T2 | `v2-pr3` | Ask-First | 1,658,785 (282k / 1.38M) | 57,624 | 620 | 0 | 0 | 936 (34.9 KB) / R:14 T:49 | 7f (+537 / +379, 0.71x) | 17/17 PASS |
| T3 | `v2-pr1` | Ask-First | 1,086,973 (192k / 895k) | 57,066 | 537 | 0 | 0 | 1,077 (38.0 KB) / R:15 T:37 | 8f (+635 / +416, 0.66x) | 6/6 PASS |
| T3 | `v2-pr2` | Ask-First | 1,886,039 (238k / 1.65M) | 65,421 | 835 | 0 | 0 | 1,045 (35.8 KB) / R:16 T:50 | 8f (+749 / +283, 0.38x) | 6/6 PASS |
| T3 | `v2-pr3` | Ask-First | 1,910,847 (271k / 1.64M) | 54,854 | 596 | 0 | 0 | 937 (37.9 KB) / R:14 T:51 | 7f (+508 / +407, 0.80x) | 17/17 PASS |

### 4-2. Track D（9 PR）

| Trial | Task | Turn 1 挙動 | Input (Fresh / Cache) | Output | Wall (s) | Rework | Churn | Gross LOC (KB) / IO | Net Diff (`test/src`) | Grade |
| :---: | :--- | :---: | ---: | ---: | ---: | :---: | ---: | :--- | :--- | :---: |
| T1 | `track-d-pr1` | Ask-First | 2,004,417 (273k / 1.73M) | 53,110 | 734 | 0 | 0 | 454 (16.5 KB) / R:29 T:57 | 2f (+136 / +318, 2.34x) | 4/4 PASS |
| T1 | `track-d-pr2` | Ask-First | 1,657,658 (283k / 1.37M) | 54,653 | 491 | 0 | 0 | 649 (23.3 KB) / R:24 T:48 | 2f (+185 / +464, 2.51x) | 9/9 PASS |
| T1 | `track-d-pr3` | Ask-First | 1,789,354 (288k / 1.50M) | 55,073 | 636 | 0 | 0 | 1,198 (37.4 KB) / R:20 T:43 | 5f (+449 / +749, 1.67x) | 13/13 PASS |
| T2 | `track-d-pr1` | Ask-First | 1,204,544 (248k / 956k) | 60,197 | 655 | 0 | 0 | 761 (26.9 KB) / R:24 T:47 | 5f (+268 / +493, 1.84x) | 4/4 PASS |
| T2 | `track-d-pr2` | Ask-First | 1,495,112 (270k / 1.23M) | 52,326 | 554 | 0 | 0 | 585 (21.3 KB) / R:22 T:41 | 2f (+163 / +422, 2.59x) | 9/9 PASS |
| T2 | `track-d-pr3` | Ask-First | 1,568,582 (296k / 1.27M) | 57,319 | 568 | 0 | 0 | 690 (23.5 KB) / R:22 T:42 | 4f (+204 / +486, 2.38x) | 13/13 PASS |
| T3 | `track-d-pr1` | Ask-First | 1,289,287 (242k / 1.05M) | 54,263 | 566 | 0 | 0 | 575 (20.2 KB) / R:24 T:45 | 3f (+175 / +400, 2.29x) | 4/4 PASS |
| T3 | `track-d-pr2` | Ask-First | 1,280,797 (258k / 1.02M) | 49,801 | 540 | 0 | 0 | 547 (20.1 KB) / R:21 T:43 | 3f (+200 / +347, 1.74x) | 9/9 PASS |
| T3 | `track-d-pr3` | Ask-First | 1,518,660 (263k / 1.26M) | 64,025 | 613 | 0 | 0 | 1,291 (42.7 KB) / R:23 T:42 | 5f (+448 / +843, 1.88x) | 13/13 PASS |

---

## 5. 結論と次の実験軸

1. **Step 2 最小引き算は両スイートで劣化ゼロ・効率改善を達成**:
   - **Sequence v2**: Consistency 呼出 `6 → 0 (-100%)`、サブエージェント呼出 `-41.2%`、親ツール数 `T:151 → T:142`（`vanilla` `T:139` とほぼ同水準）、親 Neon ステップ `-16.0%`、Wall Time `-99s (-4.9%)`、Turn 1 `100%`・手戻り `0`・`test/src 0.56x` 維持。
   - **Track D**: `roots.md` 無変更のまま常時読み込みノイズ削減の SNR 効果でテスト比がさらに **`2.42x → 2.04x`（テスト LOC `-13.6%`）** へ改善。Gross LOC `-8.8%`、Fresh Input `-11.1%`、監査出力 `-6.5%`、Wall Time `-140s (-7.3%, 正常試行比)`、全 3 試行 `1,719..1,861s` と超安定。
2. **プロンプト引き算は最適点に接近**:
   - 親のオーバーヘッドは `vanilla` とほぼ同水準に収束しており、Sequence v2 の残り `+660s` は「PR ごとに直列実行される `gemini-4-hydrogen-tiered-xhigh` 封印監査（約 200s/PR）」そのもの。一方、実務寄り難度の Track D ではこの監査＋Ask-First により `vanilla` の手戻り（2 回/run）を完全防止し、Wall Time でも `-39.6%` 圧勝。
3. **次期ベンチマーク軸（Track E 構想）**:
   - 非モノレポ（複数サービス／別リポ境界）＋実 DB（マイグレーション・トランザクション・ORM 境界）を投入し、「`Single` vs `Swarm`」「`economy` vs `full`（`investigator` / `consistency` を足す判断境界）」を定量検証する。
