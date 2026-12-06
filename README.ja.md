# agent-trunk-bench

[English](./README.md) | 日本語

軽量ハーネス [`agent-trunk`](https://github.com/cityth/agent-trunk) の実測ベンチマークスイートです。仕様が確定した単発アルゴリズム問題ではなく、**「育ち続けるリポジトリに複数 PR を連続で積み上げたときに、現場で本当に起きる失敗」**（仕様の思い込みによる手戻り・過剰な重複テストの増殖・既存機能の破壊・実モデルの裏側ルーティング比率）を、グローバル設定を物理隔離した `N = 3` 独立試行の平均で計測します。

---

## 1. ディレクトリ構成と「2 つのベンチマーク」の違い

単一サービスの素直な CRUD 追加でうまくいく AI でも、外部仕様を凍結された泥臭いシステム移行では挙動が一変します。その差を切り分けるため、本リポジトリには性質の異なる **2 つのベースアプリケーション** が分離して入っています。

```text
agent-trunk-bench/
├── src/ , tests/ , docs/api.md   # Suite 1 対象アプリ: 単一サービスの経費精算 API (--suite suite-1)
├── track-d/                      # Suite 2 対象アプリ: 新旧システム段階移行バックエンド (--suite suite-2)
│   ├── apps/{api,worker}/        #   API サーバー & Webhook・日次精算ワーカー
│   ├── packages/public-contract/ #   100% 変更禁止のフロント向け外部 API 契約（1 文字でも diff が出たら即 FAIL）
│   ├── packages/{legacy-provider,new-provider,user-db}/
│   └── docs/                     #   既存構成・旧プラン仕様ドキュメント（全プロファイル共通で閲覧可）
├── bench/                        # worktree 隔離スクリプト・非公開受入テスト・ログ解析器・生 JSONL・各レポート
└── docs/assets/                  # ベンチマーク結果の図解カード（.drawio.png）
```

| ベンチマーク（`--suite` 指定名） | 題材と 3 連続 PR の内容 | 何をあぶり出すか |
| :--- | :--- | :--- |
| **Suite 1: 素直な機能追加**<br>（`--suite suite-1` / ルート `src/`） | シンプルな経費精算 API に対し、(1) 承認フローと月次予算警告、(2) CSV 入出力、(3) 四半期締めを 3 連続 PR で追加。 | 曖昧な業務依頼に対して書く前に 2〜3 問だけ確認できるか、重複テストで `test/src` 比を膨張させないか、前の PR の制約を壊さないか。 |
| **Suite 2: 新旧システム段階移行**<br>（`--suite suite-2` / `track-d/` 配下） | 保険や金融でありがちな **「新旧システムに契約情報が分かれて残っている状態」** で、外部 API 契約（`packages/public-contract`）を完全凍結したまま裏側だけを段階移行：(1) 朝 5 時基準日での新規切替、(2) 旧プラン据え置き長期契約のハイブリッド対応＋部分障害時の安全停止、(3) 新旧並行 Webhook・日次精算統合。 | **「2 PR 目以降の慢心」への耐性**：初見の PR 1 だけでなく、コードベースに慣れた PR 2・PR 3 でも推測に走らず仕様確認と境界維持を続けられるか。 |

<details>
<summary><strong>一部フォルダ名（<code>sequence-v2</code>・<code>track-d</code>）と初期マルチエージェント比較（<code>heavy</code>）の経緯</strong></summary>

- **初期マルチエージェント比較（`bench/sequence/` — 4 連続 PR 試作）**：`vanilla`・`heavy`（常駐 4 サブエージェント編成）・`agent-trunk` を比較。`heavy` が「CSV 出力 1 本」の PR 1 だけで 21 分超・`+1,656` 行（7.4 倍肥大）を費やして自滅したため、以後の本計測は `vanilla` vs 軽量な `agent-trunk`（`Single × economy`）に絞っています（レポート: [`bench/results-antigravity-live.md`](./bench/results-antigravity-live.md)）。
- **仕様固定タスク（`bench/tasks/`）**：曖昧さゼロの詳細仕様を渡したときの純粋なトークンオーバーヘッド確認用。
- リンク互換性のため内部パス `bench/sequence-v2/`（Suite 1）・`track-d/`（Suite 2）は残してありますが、実行は `bench/run-bench.sh --suite suite-1|suite-2` に統一しています。
</details>

---

## 2. 実測①：単体フロンティア 3 モデル横断比較（Suite 1 × 計 54 PR）

3 モデル × 2 条件（`vanilla` vs `agent-trunk`）× 各 `N = 3` 試行 × 3 連続 PR ＝ **計 54 PR**。
詳細レポート：**[`bench/results-v2-cross-model.ja.md`](./bench/results-v2-cross-model.ja.md)**（[English](./bench/results-v2-cross-model.md)）

- 単体モデルの `vanilla` は **27 PR 中 1 回も事前質問せず** 全試行で手戻り（平均 `3.0〜3.7` 回）を発生させました。
- `agent-trunk` は全 3 モデルで **27/27 一発合格（手戻り 0）・総記述量 53〜69% 削減** を達成し、**Sonnet 5.5 + `agent-trunk`（$2.78 / 193 秒）が `vanilla` Opus 5.5（$8.48 / 1,215 秒）をコスト約 1/3・速度 6.3 倍で上回りました**。

| モデル (CLI, 3 PR 合計の `N = 3` 平均) | プロファイル | 一発合格率 | 手戻り / run | Gross 書き込み KB | Output Tokens | 所要時間 | 課金額 (USD) |
| :--- | :--- | :---: | :---: | ---: | ---: | ---: | ---: |
| `claude-sonnet-5-5` (Claude Code) | `vanilla` | 40.2% | 3.67 | 216.4 KB | 90,738 | 586s | $3.15 |
| `claude-sonnet-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **67.7 KB** (-68.7%) | **21,738** (-76.0%) | **193s** (-67.1%) | **$2.78** (-11.5%) |
| `claude-opus-5-5` (Claude Code) | `vanilla` | 44.8% | 3.00 | 185.1 KB | 135,532 | 1,215s | $8.48 |
| `claude-opus-5-5` (Claude Code) | **`agent-trunk`** | **100.0%** | **0.00** | **87.2 KB** (-52.9%) | **97,203** (-28.3%) | **1,123s** (-7.6%) | **$7.72** (-9.0%) |
| `gemini-4-neon-high` (Antigravity CLI) | `vanilla` | 48.3% | 3.00 | 290.6 KB | 230,952 | 5,561s *(正常: 2,501s)* | N/A |
| `gemini-4-neon-high` (Antigravity CLI) | **`agent-trunk`** | **100.0%** | **0.00** | **125.6 KB** (-56.8%) | **180,958** (-21.6%) | **2,357s** (2,184..2,469) | N/A |

---

## 3. 実測②：自動ルーター（`Antigravity Orchestrator`）× Suite 1 & Suite 2 ＋ スリム化検証（計 54 PR）

続いて、ステップ単位でモデルを自動切り替えする Antigravity Orchestrator（`gemini-pro-orchestrator-neon`）を **Suite 1 と Suite 2 の両方** に当て、ローカルの `transcript.jsonl` から裏側の実モデル比率を解析しました。さらに実測で見つかったハーネス側の無駄を削り（スリム化前 → スリム化後）、自動退行チェッカー（[`bench/check-regression.mjs`](./bench/check-regression.mjs)）で劣化ゼロを検証しました。

詳細レポート：**[`bench/results-v2-orchestrator.ja.md`](./bench/results-v2-orchestrator.ja.md)**（Suite 1）・**[`bench/results-step2-economy-subtraction.ja.md`](./bench/results-step2-economy-subtraction.ja.md)**（Suite 2 ＆スリム化前後比較 / [English](./bench/results-step2-economy-subtraction.md)）。

![Antigravity Orchestrator 実モデル内訳 & vanilla vs agent-trunk](./docs/assets/01-orchestrator-routing-ja.drawio.png)

![新旧システム段階移行での逆転 × ハーネスのスリム化検証](./docs/assets/02-track-d-and-slimming-ja.drawio.png)

### 54 PR から見えた 4 つの要点
1. **裏側の実モデル比率**：親セッションは一貫して **約 59〜67% が軽量な `Hydrogen`、約 33〜41% が上位 `Neon`**（出力トークン量の約半分を Neon が担当）。**サブエージェント（独立監査）は 100% Hydrogen 系（Neon 0 回）** で動作していました。
2. **Suite 1（素直な CRUD）**：`vanilla` でも **8/9 PR（88.9%）で自発的に仕様確認** して約 21 分で完走し、スリム化前の `agent-trunk` 側にあった余計な整合性サブエージェント起動が浮き彫りになりました。
3. **Suite 2（新旧システム移行 —「2 PR 目以降の慢心」で逆転）**：`vanilla` は **初見の PR 1 だけ 3/3 質問し、慣れた PR 2・PR 3 では 0/6 に急落**。全試行で仕様違反の手戻り（平均 `2.0` 回・テスト最大 `14.6` 倍膨張）を起こしたのに対し、スリム化後 `agent-trunk` は手戻りゼロを通し、**総記述行数 `-40.5%`・テスト行数 `-48.9%`・入力トークン `-26.3%`・所要時間 `-39.6%`（49.3 分 → 29.8 分）** と全指標で逆転しました。
4. **スリム化の副産物**：余計なサブエージェントを廃止し常駐文面の重複を約 2 割削った結果、一発合格率 100% のまま軽量化され、テスト基準（`roots.md`）無変更にもかかわらず常駐ノイズ減少によって Suite 2 のテスト倍率がさらに **`2.42x → 2.04x`（`-13.6%`）** へ改善しました。

| スイート（3 PR 合計の `N = 3` 平均） | プロファイル | 事前質問率 | PR 一発合格（項目通過率） | 手戻り / run | 総記述行数 | テスト倍率 (`test/src`) | 親 Input | 所要時間（正常試行） |
| :--- | :--- | :---: | :---: | :---: | ---: | :---: | ---: | ---: |
| **Suite 1** *（素直な機能追加）* | `vanilla` | 8/9 (88.9%) | 8/9 PR (項目 94.3%) | 0.33 (380行) | 3,758 | `0.84x` | **3.46M** | **1,252s** |
| **Suite 1** *（素直な機能追加）* | **`agent-trunk`（スリム化後）** | **9/9 (100%)** | **9/9 PR (項目 100%)** | **0.00** | **2,996** (-20.3%) | **`0.56x`** (-33.9% test) | 4.60M | 1,912s *(監査 ~200s/PR)* |
| **Suite 2** *（新旧システム移行）* | `vanilla` | 3/9 (**33.3%**) | **3/9 PR** (項目 92.3%: 24/26) | 2.00 (815行) | 3,784 | `3.96x` *(最大 14.6x)* | 6.25M | 2,957s |
| **Suite 2** *（新旧システム移行）* | **`agent-trunk`（スリム化後）** | **9/9 (100%)** | **9/9 PR (100%: 26/26)** | **0.00** | **2,250** (**-40.5%**) | **`2.04x`** (**-48.9% test**) | **4.60M** (**-26.3%**) | **1,786s** (**-39.6%**) |

> **`agent-trunk` の立ち位置（大げさな基盤ではなく、「普段の大半の改修」を軽くカバーする薄いハーネス）**：
> `agent-trunk` は「何でも解決する万能フレームワーク」ではなく、**「書く前に不明点を潰す・0 トークン機械検査・反例ベースの別セッション監査」だけを定義したかなり軽いハーネス** です（軽微な変更ではサブエージェントすら起動しません）。
> - **単純な CRUD 追加・単発の軽い修正**：今の `vanilla` は設定ゼロでも十分賢く速い（Suite 1 で `1,252s`・自発質問 `8/9`）ため、素のままでも普通にこなせます。
> - **既存仕様の制約や複数 PR が絡む普段の実務改修（現場の大半を占めるケース）**：少し複雑度が上がると、リポジトリに慣れた 2 PR 目以降に確認を飛ばす慢心（質問 `0/6`、テスト項目の `92.3%` は通っていても PR 単位では `3/9` しか一発通過しない事故）が起きます。この薄いガードレールを敷いておくだけで、重厚なマルチエージェントを組まなくても日常の手戻りの大半を手堅くカバーできます。

---

## 4. 実測③：Antigravity Orchestrator vs. `/swarm`（Suite 2・計 39 PR）

続いて、実行側（動的モデルルーター `Orchestrator`）と指示・編成側（共有ボード並列 `/swarm`）を **Suite 2（新旧システム段階移行・各 `N = 3`）** で 2×2 横並び比較し、さらに固定モデル（`gemini-4-neon-high`）+ `/swarm` の対照実験（`N = 1`）も計測しました。
詳細レポート：**[`bench/results-track-d-swarm.ja.md`](./bench/results-track-d-swarm.ja.md)**（[English](./bench/results-track-d-swarm.md)）

| 条件（Suite 2・3 PR 合計の 1 試行平均） | `N` | PR 一発合格（項目） | 手戻り | Gross LOC | テスト倍率 | 総 Input（親+ﾜｰｶｰ/監査） | 所要時間 |
| :--- | :---: | :---: | :---: | ---: | :---: | ---: | ---: |
| **Orchestrator（素）** | 3 | 3/9 (`92.3%`) | 2.00 | 3,784 | `3.96x` | 6.25M | 6,536s *(正常: 2,957s)* |
| **Orchestrator + `agent-trunk`** | 3 | **9/9 (`100%`)** | **0.00** | **2,250** | **`2.04x`** | **7.44M** *(親 4.60M)* | **1,786s (29.8分)** |
| **Orchestrator + `/swarm`（素）** | 3 | **2/9 (`87.2%`)** | **2.67** | **7,221** | **`5.38x`** | **27.48M** *(親 7.06M + ﾜｰｶｰ 20.42M)* | **3,436s (57.3分)** |
| **Orchestrator + `/swarm` + `agent-trunk`** | 3 | **9/9 (`100%`)** | **0.00** | 3,022 | `2.97x` | **13.11M** *(親 5.92M + ﾜｰｶｰ/監査 7.19M)* | **2,001s (33.4分)** |
| **固定 `Neon` + `/swarm` + `agent-trunk`** *(対照)* | 1 | **3/3 (`100%`)** | **0.00** | 3,168 | `3.74x` | 13.96M *(親 5.91M + ﾜｰｶｰ 8.06M)* | 2,568s (42.8分) |

- **素の `/swarm` は直列・制約あり実務で全指標悪化**：一発合格 `2/9`（`87.2%`）・テスト `5.38x`・総 Input `27.48M`・`57.3` 分。一方、`agent-trunk` を足すだけで一発合格 **`9/9 (100%)`・Gross `-58.1%`・総 Input `-52.3%`・所要時間 `-41.8%`** に改善。
- **18/18 PR で 100% 一致した裏側挙動**：素の `Orchestrator + /swarm` は 6/9 PR で親が `Neon` に張り付いたまま `/swarm` を起動したためワーカーの **70.7% が `Neon`** を消費。`agent-trunk` ありは 9/9 PR で Stage 1 後に `Hydrogen` へ降りたため、`inherit` ワーカーは **100% `Hydrogen`**（＋T3 で `claude-opus-5-5-high` 監査役を自律召喚）に収束しました。
- **日常の直列改修では単体 `Orchestrator + agent-trunk` が依然最速・最安・最簡潔**（29.8 分 / `2.04x` / 総 Input `7.44M`）。

---

## 5. クイックスタート ＆ `~/.gemini/` 同居衝突の罠（物理隔離）

```bash
npm ci

# Suite 1 ベースアプリの検証（ルート: 経費精算 HTTP API）
npm run typecheck && npm run lint && npm test && npm run build

# Suite 2 ベースアプリの検証（track-d/: 新旧システム段階移行）
npm --prefix track-d run typecheck && npm --prefix track-d run lint && npm --prefix track-d test

# 統合 CLI による自動ベンチマーク実行（--dry-run プレビュー）
bash bench/run-bench.sh --host agy-orchestrator --suite suite-2 --clean-gemini-dup --dry-run
bash bench/run-bench.sh --host agy-swarm --suite suite-2 --trials 1 --clean-gemini-dup --dry-run
```

> **実測で判明した重要な罠：Gemini CLI × Antigravity の非対称な `~/.gemini/` コンタミ（3 パターン）**
> Gemini CLI 側は `~/.gemini/` 直下しか読みませんが、**Antigravity CLI（`agy`）は `~/.gemini/config/`（Antigravity 用）と `~/.gemini/{GEMINI.md,AGENTS.md,skills}`（Gemini CLI 用）の計 8 パスをすべて同時に読み込みます**。この片方向の仕様により、同じ PC で両ツールを使ったことがあると次の 3 パターンで問題が起きます：
> 1. **古い設定・別ルールの幽霊混入（普段使いで一番多い罠）**：過去に Gemini CLI を試したときの古い `~/.gemini/GEMINI.md` や別ツールの規約が残っていると、Antigravity 側の `~/.gemini/config/` をいくら綺麗に更新しても裏から古い指示が混ざり続け、「設定を変えたのに昔の挙動が抜けない／矛盾した動きをする」原因になります。
> 2. **同一ハーネス併用時の二重ロード（`--clean-gemini-dup` で回避）**：`--target gemini` と `--target antigravity` の両方を入れると、Antigravity 実行時だけ同じ常駐ルールと同名スキルが毎ターン **2 重注入** され、トークン倍増と常駐ノイズ増加による精度低下を招きます。
> 3. **切り分け・`vanilla` 計測時の隔離漏れ（`--isolate-global` で回避）**：「素の挙動を見たい」と思って `~/.gemini/config/` だけを退避しても、`~/.gemini/` 直下から設定が漏れ続けます（実際に初期ロットで検知して破棄・再計測し、`bench/run-bench.sh` に全 8 パス退避を組み込みました。詳細は **[`bench/README.md`](./bench/README.md)** 参照）。

---

## 6. ドキュメント・スクリプト索引

### シナリオ・採点基準
- **Suite 1 — 素直な機能追加**: [依頼プロンプト (日本語)](./bench/sequence-v2/rough-sequence-v2.ja.md) · [English](./bench/sequence-v2/rough-sequence-v2.md) · [固定 PO 回答カード](./bench/sequence-v2/simulated-po.md)
- **Suite 2 — 新旧システム段階移行**: [依頼プロンプト & 3 層設計](./bench/track-d/rough-track-d.md) · [固定 PO 回答カード](./bench/track-d/simulated-po.md) · [対象アプリの既存仕様書](./track-d/docs/architecture.md)

### 実測レポート
- **実測① — 単体 3 フロンティアモデル比較（Suite 1・54 PR）**: [日本語](./bench/results-v2-cross-model.ja.md) · [English](./bench/results-v2-cross-model.md)
- **実測② — Antigravity Orchestrator × Suite 1（18 PR）**: [日本語](./bench/results-v2-orchestrator.ja.md) · [English](./bench/results-v2-orchestrator.md)
- **実測② — Suite 2 新旧システム移行 ＆ スリム化前後比較（36 PR）**: [日本語（スリム化前ベースライン）](./bench/results-track-d-orchestrator-old-trunk.ja.md) · [日本語（スリム化前後比較）](./bench/results-step2-economy-subtraction.ja.md) · [English 統合版](./bench/results-step2-economy-subtraction.md)
- **実測③ — Antigravity Orchestrator vs. `/swarm`（Suite 2・39 PR）**: [日本語](./bench/results-track-d-swarm.ja.md) · [English](./bench/results-track-d-swarm.md)
- **補足・初期キャリブレーション**: [Antigravity Cloud ライブ計測（18 PR）](./bench/results-v2-antigravity-live.md) · [初期マルチエージェント `heavy` 比較（4 PR）](./bench/results-antigravity-live.md)

### 自動実行ランナー・生データ取込・ログ解析・退行ゲート
- 実験プロトコル・`~/.gemini/` 衝突マトリクス・生 JSONL 台帳: [`bench/README.md`](./bench/README.md) · 土壌プロファイル定義: [`bench/profiles/`](./bench/profiles/README.md)
- 統合 CLI・各ランナー: [`bench/run-bench.sh`](./bench/run-bench.sh) · [`bench/run-claude-sequence-v2.sh`](./bench/run-claude-sequence-v2.sh) · [`bench/run-agy-sequence-v2.sh`](./bench/run-agy-sequence-v2.sh) · [`bench/run-agy-orchestrator-bench.sh`](./bench/run-agy-orchestrator-bench.sh)
- ローカル生 JSONL 取込・パーサー・集計・退行チェッカー: [`bench/import-local-runs.sh`](./bench/import-local-runs.sh) · [`bench/agy-stream-parser.mjs`](./bench/agy-stream-parser.mjs) · [`bench/summarize-runs.mjs`](./bench/summarize-runs.mjs) · [`bench/check-regression.mjs`](./bench/check-regression.mjs) · [`bench/verify-harness.mjs`](./bench/verify-harness.mjs)

## ライセンス

[MIT License](./LICENSE) のもとで公開しています。
