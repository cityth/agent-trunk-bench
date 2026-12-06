# 実測③：Antigravity Orchestrator × `/swarm` 比較レポート（Suite 2: 新旧システム段階移行・計 39 PR）

[English](./results-track-d-swarm.md) | 日本語

- **計測日**: 2026-12-05〜2026-12-06（macOS 実機・Antigravity CLI `agy`）
- **対象スイート**: Suite 2（`track-d`：外部 API 契約 `packages/public-contract` 完全凍結の新旧システム段階移行・3 連続 PR）
- **比較設計（2×2 × `N = 3` ＋ 固定モデル対照 `N = 1` ＝ 計 39 PR）**:
  - **Orchestrator 単体（既存ベースライン・各 `N = 3` / 18 PR）**:
    - `vanilla`: [`orchestrator-neon-track-d-vanilla.jsonl`](./orchestrator-neon-track-d-vanilla.jsonl)
    - `agent-trunk`（スリム化後）: [`orchestrator-neon-track-d-slimmed.jsonl`](./orchestrator-neon-track-d-slimmed.jsonl)
  - **Orchestrator + `/swarm`（今回新規計測・各 `N = 3` / 18 PR）**:
    - `vanilla`: [`orchestrator-neon-track-d-swarm-vanilla.jsonl`](./orchestrator-neon-track-d-swarm-vanilla.jsonl)
    - `agent-trunk`: [`orchestrator-neon-track-d-swarm-agent-trunk.jsonl`](./orchestrator-neon-track-d-swarm-agent-trunk.jsonl)
  - **固定モデル（`gemini-4-neon-high`）+ `/swarm` + `agent-trunk`（対照実験・`N = 1` / 3 PR）**:
    - [`gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl`](./gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl)
- **条件隔離**: `vanilla` は全 8 パス自動隔離（`--isolate-global`）、`agent-trunk` は重複ロード排除（`--clean-gemini-dup`）。`/swarm` 実行時は `--print-timeout 0` で全ワーカー完了まで待機。

---

## 1. 先に結論：5 つの実測ポイント

1. **「素のまま `/swarm`」は直列・制約あり実務では全指標で逆効果だった（`N = 3` 全試行で再現）**
   - 単体 Orchestrator（素）と比べても、PR 一発合格率が **`3/9 (33.3%)` → `2/9 (22.2%)`**（項目通過率 `92.3% → 87.2%`）へ低下。Trial 2 では初見の PR 1 すら初回失敗（`2/4`）した。
   - 手戻り回数は `2.00 → 2.67`、手戻りチャーンは `815 → 1,908 LOC`（**2.34 倍**）、Gross 記述量は `3,784 → 7,221 LOC`（**1.91 倍**）、テスト倍率は `3.96x → 5.38x`（テストだけで平均 `+5,866` 行）。
   - ワーカーを 1 PR あたり平均 `6.33` 体（9 PR 計 57 体・931 ステップ）乱立させた結果、親＋ワーカー合計の入力トークンは **27.48M/run**、所要時間も **57.3 分（3,436s）** に膨張した。
2. **同じ `/swarm` でも薄いガードレール（`agent-trunk`）を 1 枚足すだけで別物になる**
   - `vanilla (+/swarm)` vs `agent-trunk (+/swarm)`（どちらも `N = 3`）：
     - PR 一発合格率: `2/9 (22.2%)` → **`9/9 (100.0%)`**（手戻り `2.67 → 0.00`）
     - Gross 記述量: `7,221` → **`3,022 LOC`（-58.1%）**
     - テストコード量: `+5,866` → **`+2,259 LOC`（-61.5%、`test/src` `5.38x → 2.97x`）**
     - 親＋ワーカー＋サブエージェント合計 Input: `27.48M` → **`13.11M`（-52.3%、ワーカー単体 -67.0%）**
     - 所要時間: `3,436s`（57.3 分）→ **`2,001s`（33.4 分・-41.8%）**
3. **【18/18 PR で 100% 一致した新発見】Orchestrator のモデル引継ぎタイミングが Swarm ワーカー全体のモデルを決めていた**
   - `swarm(action: "add")` でモデル未指定（`inherit`）のとき、ワーカーは **「その瞬間に親コーディネーターが乗っている実モデル」** を引き継ぐ挙動が全 18 PR で 100% 一致した。
   - 素の `Orchestrator + /swarm` では **9 PR 中 6 PR で親が `Hydrogen` へ降りず `Neon` のまま `/swarm` を起動し続けた**ため、親の **82.0%**・ワーカーの **70.7%（658 ステップ / 出力 78.9%）** が上位 `gemini-4-neon-high` で消費された。
   - 一方 `agent-trunk` ありでは **9 PR 中 9 PR すべて**で Stage 1（`Neon`）の仕様確認後に `Hydrogen` へ綺麗に引き継がれてからワーカーが起動されたため、**`inherit` ワーカーは 100% `gemini-4-hydrogen-high`**（376 ステップ）に収束し、固定 `Neon` Swarm 対照群（42.8 分・テスト `3.74x`）より **22% 速く（33.4 分）かつ簡潔（`2.97x`）** に 100% 一発合格した。
4. **【クロスベンダー監査の自律発動 & 共有ボード衝突】ホスト `/swarm` × 自作ハーネスのリアルな長所と摩擦**
   - 通常の `invoke_subagent`（抽象ティア指定のみ）では同一ベンダー（Hydrogen 系）へフォールバックしていた独立監査が、`/swarm` ではモデル一覧から別ベンダーを直接指定できるため、`agent-trunk`（Trial 3）と固定 `Neon` 対照群の両方で **Antigravity 上から自律的に `claude-opus-5-5-high` を監査役に召喚** した（15 ステップ / 13 ステップ）。
   - 同時に、本来は共有ボード外で密閉実行すべき監査役（`sealed-auditor` / `external-auditor` / `auditor`）が `/swarm` メンバーとしてボード上に起動されるケースと、ボード外の通常サブエージェント（`Sealed Independent Auditor`）が混在する **「ホスト `/swarm` 共有ボード vs 密閉監査」の設計衝突** も実ログで確認された。
5. **総合結論：直列・制約ありの普段の実務では「単体 Orchestrator + 薄ハーネス」が依然 最速・最安・最簡潔**
   - `Orchestrator + agent-trunk`（単体）は **29.8 分・Gross 2,250 LOC・テスト `2.04x`・合計 Input 7.44M** で、`Orchestrator + /swarm + agent-trunk`（33.4 分・3,022 LOC・`2.97x`・合計 13.11M）を全指標で上回った。
   - どんな高度な自動化（動的ルーターや Swarm）も **「下駄は履かせてくれるが身長は二倍にならない」**。結局、着手前に **やりたいこと（曖昧仕様）をはっきりさせ**、最後に **意図どおりに動いているかを機械＋独立差分で検証する** ことが、単体でも Swarm でも結果を分ける最大要因だった。

---

## 2. 総合比較テーブル（Suite 2: 3 連続 PR 合計の 1 試行あたり平均）

> 以下の「総 Input / 総 Output」は、親セッションだけでなく **Swarm ワーカーおよび通常サブエージェント（独立監査）のローカル `transcript.jsonl` 実測値まで全合算した 1 試行あたり平均** です。

| 条件（モデル × モード） | `N` | PR 一発合格<br>（項目通過率） | 手戻り / run<br>（Churn） | Gross LOC<br>(KB) | Net 本番 / テスト<br>(`test/src`) | 親 Input<br>(+ﾜｰｶｰ/+監査 = **総 Input**) | 総 Output<br>(親 + ﾜｰｶｰ/監査) | 所要時間 |
| :--- | :---: | :---: | :---: | ---: | --- | ---: | ---: | ---: |
| **① Orchestrator（素）** | 3 | 3/9 (33.3%)<br>*(92.3%)* | 2.00<br>*(815)* | 3,784<br>*(130.3 KB)* | +747 / +2,947<br>(`3.96x`) | 6.25M<br>(+0 / +0 = **6.25M**) | 203.9k | 6,536s<br>*(正常: 2,957s)* |
| **② Orchestrator + `agent-trunk`** | 3 | **9/9 (100%)**<br>*(100.0%)* | **0.00**<br>*(0)* | **2,250**<br>*(77.3 KB)* | +743 / +1,507<br>(**`2.04x`**) | **4.60M**<br>(+0 / +2.83M = **7.44M**) | **247.5k**<br>*(166.9k + 80.6k)* | **1,786s**<br>(**29.8 分**) |
| **③ Orchestrator + `/swarm`（素）** | 3 | **2/9 (22.2%)**<br>*(87.2%)* | **2.67**<br>*(1,908)* | **7,221**<br>*(243.6 KB)* | +1,105 / +5,866<br>(**`5.38x`**) | 7.06M<br>(+**20.42M** / +0 = **27.48M**) | **519.9k**<br>*(150.9k + 369.1k)* | **3,436s**<br>(**57.3 分**) |
| **④ Orchestrator + `/swarm` + `agent-trunk`** | 3 | **9/9 (100%)**<br>*(100.0%)* | **0.00**<br>*(0)* | 3,022<br>*(99.6 KB)* | +763 / +2,259<br>(`2.97x`) | 5.92M<br>(+6.74M / +0.45M = **13.11M**) | 291.4k<br>*(143.1k + 148.2k)* | 2,001s<br>(33.4 分) |
| **⑤ 固定 `Neon` + `/swarm` + `agent-trunk`** *(対照)* | 1 | **3/3 (100%)**<br>*(100.0%)* | **0.00**<br>*(0)* | 3,168<br>*(108.6 KB)* | +665 / +2,484<br>(`3.74x`) | 5.91M<br>(+8.06M / +0 = **13.96M**) | 286.1k<br>*(109.6k + 176.6k)* | 2,568s<br>(42.8 分) |

---

## 3. 裏側の実モデル比率（親セッション vs Swarm ワーカー）

### 3.1 親セッション（全試行合算）

| 条件 | `gemini-4-neon-high` | `gemini-4-hydrogen-high` | 親の出力トークン比率 (Neon : Hydrogen) |
| :--- | :---: | :---: | :---: |
| ① Orchestrator（素・`N=3`） | 104 steps (`41.1%`) | 149 steps (`58.9%`) | `56.2% : 43.8%` |
| ② Orchestrator + `agent-trunk`（`N=3`） | 73 steps (`41.0%`) | 105 steps (`59.0%`) | `57.3% : 42.7%` |
| ③ Orchestrator + `/swarm`（素・`N=3`） | **228 steps (`82.0%`)** | 50 steps (`18.0%`) | **`91.8% : 8.2%`** |
| ④ Orchestrator + `/swarm` + `agent-trunk`（`N=3`） | 78 steps (`36.3%`) | 137 steps (`63.7%`) | `70.7% : 29.3%` |
| ⑤ 固定 `Neon` + `/swarm` + `agent-trunk`（`N=1`） | 68 steps (`100.0%`) | 0 steps (`0.0%`) | `100.0% : 0.0%` |

### 3.2 Swarm ワーカー（全試行合算）

| 条件 | ワーカー起動数<br>（/PR 平均） | `gemini-4-neon-high` | `gemini-4-hydrogen-high` | `claude-opus-5-5-high` |
| :--- | :---: | :---: | :---: | :---: |
| ③ Orchestrator + `/swarm`（素・`N=3`） | 57 体 (`6.33`/PR) | **658 steps (`70.7%`)**<br>*Out: 873.3k (`78.9%`)* | 273 steps (`29.3%`)<br>*Out: 233.9k (`21.1%`)* | 0 |
| ④ Orchestrator + `/swarm` + `agent-trunk`（`N=3`） | 30 体 (`3.33`/PR) | **0 steps (`0.0%`)** | **376 steps (`96.2%`)**<br>*Out: 390.3k (`97.3%`)* | **15 steps (`3.8%`)**<br>*監査役自律召喚* |
| ⑤ 固定 `Neon` + `/swarm` + `agent-trunk`（`N=1`） | 11 体 (`3.67`/PR) | 142 steps (`91.6%`)<br>*Out: 169.7k (`96.1%`)* | 0 steps (`0.0%`) | **13 steps (`8.4%`)**<br>*監査役自律召喚* |

### 3.3 PR 単位の完全相関（18/18 PR = 100%）

`Orchestrator + /swarm`（③・④ 計 18 PR）を PR 単位で見ると、次の法則が **18/18 PR で例外ゼロ** で成立しています：

- **親が `Hydrogen` へ降りず `Neon` のまま完走した PR（③の 6/9 PR：T1-PR1, T2-PR1/2/3, T3-PR2/3）** → 起動された全ワーカーが **`gemini-4-neon-high` 100%**。
- **親が計画後に `Neon → Hydrogen` へ引き継いだ PR（③の 3/9 PR：T1-PR2/3, T3-PR1 および ④の 9/9 PR すべて）** → `inherit` ワーカーは **`gemini-4-hydrogen-high` 100%**（④の T3-PR1 のみ、明示モデル指定で `claude-opus-5-5-high` 監査役を別途起動）。

つまり、**着手前に仕様確認と計画（Stage 1）を挟むことで、手戻りをゼロにするだけでなく、Orchestrator の「計画（Neon）→ 実行（Hydrogen）」のフェーズ境界が明確になり、Swarm ワーカー全体が高コストな Neon へ張り付く現象まで解消される** という副次効果が確認されました。

---

## 4. ネイティブ `/swarm` × 自作ハーネスで実測された設計上の摩擦

④（`Orchestrator + /swarm + agent-trunk`）では、全 9 PR で一発合格 100%・手戻り 0 を維持した一方、ホスト側の `/swarm` と `agent-trunk` の間で 2 つの具体的な摩擦が確認されました：

1. **共有メッセージボード vs 密閉独立監査（`AUDIT.md`）の混在**
   - 9 PR の中で、独立監査が「通常の独立サブエージェント（`Sealed Independent Auditor` / `Sealed External Auditor`：計 4 回）」として呼ばれたケースと、「`/swarm` メンバー（`sealed-auditor` / `external-auditor` / `auditor`：計 8 回、うち 2 回は `claude-opus-5-5-high`）」として呼ばれたケースが混在した。
   - `/swarm` メンバーにするとクロスベンダーモデル指定が効く反面、共有ボードの履歴が見えてしまい「実装文脈から完全隔離する（Sealed）」原則と緊張が生じる。
2. **ワーカー追加によるテスト肥大とトークン増**
   - 単体 `agent-trunk`（`2.04x` / 総 Input `7.44M` / 29.8 分）に比べ、`/swarm` 経由の実装ワーカーは各ワーカーが独立にテストを書き足しやすく、テスト倍率が **`2.97x`**（`+45.6%`）、総 Input が **`13.11M`**（`+76.2%`）に増えた。

---

## 5. 再現コマンド

```bash
# 5 条件すべての集計表をコミット済み生データから再生成
node bench/summarize-runs.mjs \
  bench/orchestrator-neon-track-d-vanilla.jsonl \
  bench/orchestrator-neon-track-d-slimmed.jsonl \
  bench/orchestrator-neon-track-d-swarm-vanilla.jsonl \
  bench/orchestrator-neon-track-d-swarm-agent-trunk.jsonl \
  bench/gemini-4-neon-high-track-d-swarm-agent-trunk.jsonl
```
