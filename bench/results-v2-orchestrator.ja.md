# Sequence v2 Antigravity Orchestrator 検証レポート（`gemini-pro-orchestrator-neon` × N = 3 = 18 PR）

[English](./results-v2-orchestrator.md) | 日本語

## 1. 検証の狙いと実験条件

Antigravity の **Orchestrator モード**（`gemini-pro-orchestrator-neon`）は、1 セッション内で思考・設計向きの重いモデル（`gemini-4-neon-high`）と高速実行モデル（`gemini-4-hydrogen-high`）を動的に切り替えます。本レポートでは Sequence v2（`N = 3` × 3 連続 PR = 計 18 PR）で **Orchestrator `vanilla` vs. Orchestrator `agent-trunk`** を比較し、さらにローカルの `agy` `transcript.jsonl` を解析して **ラッパー名ではなく実際に実行された親モデル・サブエージェントモデルの内訳** を実測しました。

- **CLI / モデル**: `agy 1.5.19`、`--model gemini-pro-orchestrator-neon`（`bench/run-agy-orchestrator-bench.sh --trials 3 --clean-gemini-dup` で実行）。
- **ベースコミットと隔離条件**: ルート `AGENTS.md` / `AUDIT.md` の無いクリーンな `main`（`70c7826`）から開始し、同一の雑な依頼（[`rough-sequence-v2.ja.md`](./sequence-v2/rough-sequence-v2.ja.md)）と固定 Simulated PO 回答（[`simulated-po.md`](./sequence-v2/simulated-po.md)）を使用。
  - `vanilla`: `--isolate-global` で `~/.gemini/` 配下 8 パスを完全隔離。
  - `agent-trunk`: 最新の `agent-trunk` `main`（グローバル `roots.md` に `Testing Discipline` 反映済み）＋ `--clean-gemini-dup`（`--target gemini` 由来の `~/.gemini/{GEMINI.md,skills}` 二重読み込みを計測中のみ退避・終了時自動復元）。
- **既存 54 PR レポートとの扱い**: `--clean-gemini-dup` および最新 `roots.md` 適用条件のため、旧条件の単体モデル 54 PR 表（[`results-v2-cross-model.ja.md`](./results-v2-cross-model.ja.md)）とは混ぜず、**Orchestrator 単体の独立ペア比較** として報告します。
- **生データ**: [`orchestrator-neon-vanilla.jsonl`](./orchestrator-neon-vanilla.jsonl) / [`orchestrator-neon-agent-trunk.jsonl`](./orchestrator-neon-agent-trunk.jsonl)（`node bench/summarize-runs.mjs bench/orchestrator-neon-*.jsonl` で完全再現可能）。

---

## 2. N = 3 実測サマリー（PR 1 + PR 2 + PR 3 合計の `平均 (最小..最大)`）

全 18 PR とも、完了時点で非公開の受入テスト（累積 `6/6`、`6/6`、`17/17`）を **100% 通過** しています。

| プロファイル (`N = 3`) | Ask-First 発火率 | Turn 1 通過率 | 手戻り / Run | Rework Churn (LOC) | Gross 書き込み LOC | Gross 書き込み KB | Net 本番 / テスト (`test/src`) | 親 Input Tokens (Fresh / Cache) | 親 Output Tokens (Thinking) | サブエージェント Output / 回数 | 読込 / ツール回数 | 所要時間 (s) |
| :--- | :---: | :---: | :---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | :---: | ---: |
| **`vanilla`** | 8/9 (88.9%) | 94.3% (82.8..100.0) | 0.33 (0..1) | 380 (0..1,139) | 3,758 (3,448..4,289) | 130.6 (118.6..152.4) | +1,889 / +1,585 (`0.84x` [0.81..0.87]) | **3,456,846** (474k / 2.98M) | **159,612** (think 62.7k) | 0 (0 回) | **R:46 / T:139** | **1,252** (1,141..1,456) |
| **`agent-trunk`** | **9/9 (100%)** | **100.0%** (100..100) | **0.00** (0..0) | **0** (0..0) | **3,026** (2,853..3,155) | **107.7** (101.5..112.5) | +1,887 / **+1,060** (**`0.56x`** [0.51..0.63]) | 4,729,036 (723k / 4.01M) | 187,985 (think 85.9k) | 106,658 (5.7 回) | R:50 / T:151 | 2,011 (1,903..2,117) |
| **差分 (`agent-trunk` vs. `vanilla`)** | **+11.1 pt** | **+5.7 pt** | **-100%** | **-100%** | **-19.5%** | **-17.5%** | **テスト LOC -33.1%** | +36.8% (Fresh +52.6%) | +17.8% | +106.7k / +5.7 回 | ツール +8.6% | +60.6% (+759s) |

*（注：Antigravity CLI は USD 換算フィールドを出力せず、サブスク枠モデルの公開 API 単価も非公開のため、コスト面はトークン量・ツール回数・実ルーティング比率で評価しています。）*

### トライアル別内訳

| プロファイル | Trial | 手戻り / Churn | Gross LOC (KB) | Net 本番 / テスト (`test/src`) | 親 Input (Fresh / Cache) | 親 Output (Think) | サブエージェント回数 (Steps / Output) | 所要時間 |
| :--- | :---: | :---: | ---: | --- | ---: | ---: | :---: | ---: |
| `vanilla` | T1 | 1 / 1,139 | 4,289 (152.4) | +1,941 / +1,688 (`0.87x`) | 4,946,738 (547k / 4.40M) | 185,249 (69.9k) | 0 (0 / 0) | 1,456s |
| `vanilla` | T2 | 0 / 0 | 3,448 (118.6) | +1,812 / +1,522 (`0.84x`) | 2,572,600 (413k / 2.16M) | 148,325 (60.7k) | 0 (0 / 0) | 1,141s |
| `vanilla` | T3 | 0 / 0 | 3,538 (120.9) | +1,914 / +1,544 (`0.81x`) | 2,851,200 (462k / 2.39M) | 145,263 (57.5k) | 0 (0 / 0) | 1,160s |
| `agent-trunk` | T1 | 0 / 0 | 2,853 (101.5) | +1,793 / +985 (`0.55x`) | 4,773,138 (739k / 4.03M) | 179,628 (85.1k) | 5 (41 / 86,337) | 1,903s |
| `agent-trunk` | T2 | 0 / 0 | 3,155 (112.5) | +2,032 / +1,032 (`0.51x`) | 5,016,766 (724k / 4.29M) | 191,004 (82.9k) | 7 (56 / 126,161) | 2,117s |
| `agent-trunk` | T3 | 0 / 0 | 3,071 (109.1) | +1,835 / +1,163 (`0.63x`) | 4,397,204 (706k / 3.69M) | 193,324 (89.7k) | 5 (44 / 107,476) | 2,012s |

---

## 3. 実モデルルーティング内訳（ローカル `transcript.jsonl` 解析）

### 親セッション（全 3 試行・各 9 PR の合計）

| プロファイル | 指定モデル | 実際に動いたモデル | ステップ数 (比率) | Fresh Input | Cache Read | Output Tokens (比率) |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| **`vanilla`** | `gemini-pro-orchestrator-neon` | `gemini-4-hydrogen-high` | **105 (61.4%)** | 1,000,638 | 7,219,376 | 252,207 (52.7%) |
| **`vanilla`** | `gemini-pro-orchestrator-neon` | `gemini-4-neon-high` | **66 (38.6%)** | 421,677 | 1,728,847 | 226,630 (47.3%) |
| **`agent-trunk`** | `gemini-pro-orchestrator-neon` | `gemini-4-hydrogen-high` | **125 (62.5%)** | 1,561,636 | 9,206,215 | 273,823 (48.6%) |
| **`agent-trunk`** | `gemini-pro-orchestrator-neon` | `gemini-4-neon-high` | **75 (37.5%)** | 608,166 | 2,811,091 | 290,133 (51.4%) |

プロファイルに関係なく（親 371 ステップ通算）、**ステップ数の約 62% が `gemini-4-hydrogen-high`、約 38% が `gemini-4-neon-high`** という極めて安定した比率でした。一方で出力トークン比率は Neon が約 47〜51% を占めており、重い設計・生成ターンを Neon に、探索や定型ツールターンを Hydrogen に逃がす挙動が確認できます。

### サブエージェント / 監査ディスパッチ（`agent-trunk` のみ・9 PR で計 17 回）

| サブエージェント役割 | 要求モデル | 実測モデル（`transcript.jsonl`） | 呼出回数 | Steps | Output Tokens |
| :--- | :--- | :--- | ---: | ---: | ---: |
| Sealed External Auditor | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 7 | 73 | 221,657 |
| Sealed External Auditor R2 *（T2 PR2, T3 PR2）* | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 2 | 21 | 24,180 |
| Sealed Independent Auditor | `inherit` | `gemini-4-hydrogen-tiered-xhigh` | 1 | 13 | 27,147 |
| Sealed External Auditor | `inherit` | `gemini-4-hydrogen-high` | 1 | 9 | 10,062 |
| Cross-Cutting Consistency Auditor | `inherit` | `gemini-4-hydrogen-high` | 2 | 8 | 10,090 |
| Consistency Auditor | `inherit` | `gemini-4-hydrogen-high` | 1 | 3 | 7,038 |
| Cross-Cutting / Docs / Consistency Checker | `inherit` | `gemini-4-hydrogen-tiered-high` | 3 | 14 | 19,800 |
| **合計（17/17 = 100% Hydrogen 系、Neon 0 回）** | | | **17** | **141** | **319,974** |

---

## 4. 実測から見えた 4 つの知見（良い点も課題も正直に）

1. **Orchestrator `vanilla` はグローバル隔離下でも 8/9 PR（88.9%）で自発 Ask-First を実行した**:
   単体モデル 3 種（Sonnet 5.5 / Opus 5.5 / `gemini-4-neon-high`）の `vanilla` が 0/27 PR（全滅）だったのに対し、Antigravity Orchestrator は自身のプランニング機構だけで 8/9 PR を実装前に確認し、Turn 1 通過率 **94.3%**・所要時間 **1,252s** まで到達しました。ただし挙動は**確率的**であり、唯一確認を飛ばした **T1 PR3** では即座に PO リジェクト・**1,139 LOC 手戻り・3.31M 入力・685s** が発生しています。
2. **「親 62% Hydrogen / サブエージェント 100% Hydrogen」を実ログで裏付け**:
   親セッションは約 62% が `gemini-4-hydrogen-high`、サブエージェントは **17 回中 17 回（100%）** が Hydrogen 系（監査は主に `gemini-4-hydrogen-tiered-xhigh`、整合性チェックは `hydrogen-high` / `tiered-high`）へ振り分けられていました。
3. **ホストが賢くなっても `agent-trunk` が非重複で勝った領域**:
   - **決定的 100% Ask-First（9/9 PR、手戻り 0・Churn 0）**。
   - **`Testing Discipline` のローカル再現**: 本番コード量は完全同一（`+1,889` vs `+1,887` LOC）なのに、テストコードが **`-33.1%`**（`+1,585 -> +1,060` LOC、`test/src` **`0.84x -> 0.56x`**、Min..Max 非重複）、Gross 書き込み量も **`-19.5%`**（`3,758 -> 3,026` LOC、非重複）とスリムに収まりました。
   - **コミット前の封印独立監査**: 全 9 PR で監査が走り、最も複雑な PR 2（承認フロー＋月次予算上限）では 3 試行中 2 回（T2 PR2 / T3 PR2）で R1 の指摘により **R2 Delta Re-check** が発火しています。
4. **正直なトレードオフと `agent-trunk` 自身の引き算課題**:
   ホスト自身が 8/9 PR で手戻りを防げるようになると、「手戻り削減で監査コストをペイする」配当が縮み、`agent-trunk` 側のオーバーヘッド（所要時間 **`+60.6%` / +12.6 分**、親入力 **`+36.8%`**、サブエージェント出力 **`+106.7k/run`**）が素直に表に出ます。特に `economy` 運用なのに **6/9 PR で別サブエージェントの Consistency Checker が追加起動**（計 17 サブエージェント）していた点は明確な最適化余地であり、`economy` 時の整合性確認を Sealed Audit 1 パスへ統合する引き算改善の根拠が得られました。

---

## 5. まだ結論を出すには早い理由（今後の検証課題）

モデル強度を保ったまま安く・速く済むなら、ユーザーにとってホスト側の動的ルーティング（Hydrogen 活用）は純粋に歓迎すべき進化です。一方で、今回の結果だけで「Orchestrator `vanilla` で十分」「サブエージェント 100% Hydrogen でも問題ない」と結論づけるのはまだ早計です。

- **ケースの複雑さがまだ足りない**: Sequence v2 は単一サービスの TypeScript アプリ（約 400 → 3,000 LOC）です。複数モジュール／サービスを跨ぐ暗黙の不変条件、認可・テナント境界、並行処理・冪等性、非 CRUD の複雑な状態遷移といった**より意地悪で複雑なケース**で、確率的 Ask-First（11% のスルー率）と 100% Hydrogen 監査の強度がどこまで耐えられるかは今後の検証が必要です。
- **次期ベンチマーク設計の検討**: 現実味があり、かつ本質的な強度差を炙り出せる「どのケースを測るべきか」の設計自体を丁寧に詰めたうえで追試を行う予定です。
