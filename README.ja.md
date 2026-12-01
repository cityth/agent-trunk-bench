# agent-trunk-bench

[English](./README.md) | 日本語

自己完結型の **TypeScript + Node.js 経費精算 HTTP API** を題材に、連続する PR のなかで **実務に近い手戻り（Rework Churn）・総書き込み量（Gross LOC/KB）・課金トークン／USD・テスト肥大化・機能横断リグレッション** を計測するベンチマークスイートです。土壌を完全に隔離したうえで、`vanilla`（ハーネスなし）・`heavy`（常駐マルチエージェント）・[`agent-trunk`](https://github.com/cityth/agent-trunk) を比較します。

## このベンチマークのねらい

一般的なコーディングベンチマークは「仕様が確定した単発パズル」を測りますが、実務の AI 開発で本当にコストや品質を左右するのは別の場所にあります。

1. **業務的なふわっとした指示の出し方（曖昧要求）**:
   現場の依頼は 40 行の OpenAPI 仕様書ではなく、「承認フローと部署ごとの月次予算チェックを入れたい。予算オーバーもいい感じに」といった 1〜2 文の曖昧な要望から始まります。壁打ちせずに推測実装へ走ると、PO の業務ルール（ソフト警告か 422 ブロックか、4 月始まりの会計年度か、Excel 用 BOM+CRLF CSV か等）と食い違い、数千行規模の作り直し（Churn）が発生します。
2. **育っていく／大きなコードベースの管理（3 ヶ月運用を模擬した連続 PR）**:
   使い捨ての 1 ファイルスクリプトにハーネスは不要です。長期運用されるリポジトリでは、**後の PR が前の PR の前提・権限境界・データ整合性を壊さずに積み上がるか**（例：PR 3 の四半期〆が PR 1 の承認 API や PR 2 の CSV インポートまで横断ロックできるか、`test/src` 比が無秩序に肥大化しないか）が致命的に重要になります。
3. **ハーネス重量スペクトラムの検証**:
   重厚な常駐マルチエージェントは潤沢な予算で夜間自律稼働する大規模組織向きであり、日常の個人・小規模チーム開発ではオーバースペックになりがちです。本ベンチマークでは、**「最初に解くべき問いを仕分ける軽量ハーネス（`Single × economy`＋最小限の検証済み土壌＋リスク階層化封印監査）」** が、モデルのアップグレード以上に手戻りと総コストを下げられるかを実測で確かめます。
4. **厳密な土壌隔離と N >= 3 の反復平均**:
   ベースコミットには `AGENTS.md`・`AUDIT.md`・`.claude/` を一切置かず、`bench/prepare-worktree.sh` で完全隔離 worktree を生成します。さらにグローバル設定の混入を物理遮断し（Claude Code は `--setting-sources project`、Antigravity CLI は `--isolate-global` で `~/.gemini/` 配下全 8 経路を自動退避・復元）、LLM の確率的ブレを抑えるため **N = 3 独立試行の平均（Mean [Min..Max]）** で評価します。

## 主要実測結果 — Sequence v2（3 フロンティアモデル × N = 3 = 計 54 PR）

詳細レポート：**[`bench/results-v2-cross-model.ja.md`](./bench/results-v2-cross-model.ja.md)**（[English](./bench/results-v2-cross-model.md)）

| モデル (CLI, `N = 3`) | プロファイル | Turn 1 通過率 | Rework / run | Gross 書き込み KB | Output Tokens | 所要時間 | 課金額 (USD) |
| --- | --- | :---: | :---: | ---: | ---: | ---: | ---: |
| `claude-sonnet-5-5` (Claude Code) | `vanilla` | 40.2% | 3.67 | 216.4 KB | 90,738 | 586s | $3.15 |
| `claude-sonnet-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **67.7 KB** (-68.7%) | **21,738** (-76.0%) | **193s** (-67.1%) | **$2.78** (-11.5%) |
| `claude-opus-5-5` (Claude Code) | `vanilla` | 44.8% | 3.00 | 185.1 KB | 135,532 | 1,215s | $8.48 |
| `claude-opus-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **87.2 KB** (-52.9%) | **97,203** (-28.3%) | **1,123s** (-7.6%) | **$7.72** (-9.0%) |
| `gemini-4-neon-high` (Antigravity CLI) | `vanilla` | 48.3% | 3.00 | 290.6 KB | 230,952 | 5,561s *(T3: 2,501s)* | N/A |
| `gemini-4-neon-high` (Antigravity CLI) | **`agent-trunk`** | **100.0%** | **0.00** | **125.6 KB** (-56.8%) | **180,958** (-21.6%) | **2,357s** (2,184..2,469) | N/A |

## 主要実測結果 — Antigravity Orchestrator（`gemini-pro-orchestrator-neon`、計 54 PR）

ローカルの `transcript.jsonl` 解析により、**親セッションの約 59〜67%・サブエージェントの 100% が軽量な Hydrogen 系** で稼働していることを確認しました。詳細レポート：**[`bench/results-v2-orchestrator.ja.md`](./bench/results-v2-orchestrator.ja.md)**・**[`bench/results-step2-economy-subtraction.ja.md`](./bench/results-step2-economy-subtraction.ja.md)**（[English](./bench/results-step2-economy-subtraction.md)）。

![Antigravity Orchestrator 実モデル内訳 & vanilla vs agent-trunk](./docs/assets/01-orchestrator-routing-ja.drawio.png)

![新旧システム段階移行での逆転 × ハーネスのスリム化検証](./docs/assets/02-track-d-and-slimming-ja.drawio.png)

| スイート（`N = 3` × 3 PR） | プロファイル | Ask-First | Turn 1 通過率 | Rework / run | Gross LOC | Net `test/src` | 親 Input | 所要時間（正常試行） |
| :--- | :--- | :---: | :---: | :---: | ---: | :---: | ---: | ---: |
| **Sequence v2** *（経費精算 CRUD）* | `vanilla` | 8/9 (88.9%) | 94.3% | 0.33 (380 LOC) | 3,758 | `0.84x` | **3.46M** | **1,252s** |
| **Sequence v2** *（経費精算 CRUD）* | **`agent-trunk`（スリム化後）** | **9/9 (100%)** | **100.0%** | **0.00** | **2,996** (-20.3%) | **`0.56x`** (-33.9% test) | 4.60M | 1,912s *(監査 ~200s/PR)* |
| **Track D** *（新旧システム移行）* | `vanilla` | 3/9 (**33.3%**\*) | 92.3% | 2.00 (815 LOC) | 3,784 | `3.96x` *(最大 14.6x)* | 6.25M | 2,957s |
| **Track D** *（新旧システム移行）* | **`agent-trunk`（スリム化後）** | **9/9 (100%)** | **100.0%** | **0.00** | **2,250** (**-40.5%**) | **`2.04x`** (**-48.9% test**) | **4.60M** (**-26.3%**) | **1,786s** (**-39.6%**) |

*\*2 PR 目以降の慢心崩壊：既存 API 凍結＋新旧システム契約混在の Track D では、`vanilla` は初見の **PR 1 のみ 3/3 質問** し、慣れた **PR 2・PR 3 では 0/6** へ急落して全試行で仕様違反の差し戻しを発生させました。*

## クイックスタート（ベースアプリの検証）

```bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

## 主要ドキュメント

- 隔離プロトコル・全トラック概要: [`bench/README.md`](./bench/README.md)
- Sequence v2 シナリオ（3 ヶ月運用＆手戻り計測）: [`bench/sequence-v2/rough-sequence-v2.ja.md`](./bench/sequence-v2/rough-sequence-v2.ja.md)（[English](./bench/sequence-v2/rough-sequence-v2.md)） · 固定 Simulated PO 回答カード: [`bench/sequence-v2/simulated-po.md`](./bench/sequence-v2/simulated-po.md)
- Track D シナリオ（BE 閉じ勘定／決済事業者移行・複数契約お宝コホート・凍結 FE 契約）: [`bench/track-d/rough-track-d.md`](./bench/track-d/rough-track-d.md) · 固定 Simulated PO 回答カード: [`bench/track-d/simulated-po.md`](./bench/track-d/simulated-po.md)
- 3 モデル横断 N = 3 実測レポート（Claude Code + Antigravity CLI）: [`bench/results-v2-cross-model.ja.md`](./bench/results-v2-cross-model.ja.md)（[English](./bench/results-v2-cross-model.md)）
- Antigravity Orchestrator (`gemini-pro-orchestrator-neon`) Sequence v2 N = 3 レポート（親・サブエージェント実モデル内訳）: [`bench/results-v2-orchestrator.ja.md`](./bench/results-v2-orchestrator.ja.md)（[English](./bench/results-v2-orchestrator.md)）
- Track D & Step 2 引き算検証 N = 3 レポート（Antigravity Orchestrator）: [Step 1 ベースライン](./bench/results-track-d-orchestrator-old-trunk.ja.md) · [Step 2 引き算検証（Sequence v2 & Track D）](./bench/results-step2-economy-subtraction.ja.md)（[English](./bench/results-step2-economy-subtraction.md)）
- Antigravity Cloud ライブ N = 3 レポート（コミット前実バグ 6 件検出）: [`bench/results-v2-antigravity-live.md`](./bench/results-v2-antigravity-live.md)
- 自動実行ランナー・集計・ロールバックゲート: [`bench/run-claude-sequence-v2.sh`](./bench/run-claude-sequence-v2.sh) · [`bench/run-agy-sequence-v2.sh`](./bench/run-agy-sequence-v2.sh) · [`bench/run-agy-orchestrator-bench.sh`](./bench/run-agy-orchestrator-bench.sh) · [`bench/summarize-runs.mjs`](./bench/summarize-runs.mjs) · [`bench/check-regression.mjs`](./bench/check-regression.mjs)

## ライセンス

[MIT License](./LICENSE) のもとで公開しています。
