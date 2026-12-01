# Suite 1 (`sequence-v2`): 素直な機能追加・手戻り（Rework）＆3 ヶ月運用シナリオ

[English](./rough-sequence-v2.md) | 日本語

**Suite 1**（`--suite suite-1` / `sequence-v2`、リポジトリルートの `src/`・`tests/` が対象）は、**3 ヶ月以上の実運用で育っていく単一サービス Web API** を想定し、次の 3 点を定量評価します。

1. **業務的なふわっとした指示（曖昧な複合要望）＋ 固定 Simulated PO**:
   全プロファイルに **完全に同一の 1〜2 文の業務依頼** を渡します。
   - **Ask-First（例：`agent-trunk` `/lamp` Stage 1）**: コードを書く前に PO の判断が必要な点だけを整理して質問 → [`simulated-po.md`](./simulated-po.md) の固定回答を受け取る → 1 回目の実装で仕様一致 → **Rework 0 回・Churn 0 行**。
   - **Guess-First（例：そのまま実装へ走る `vanilla`）**: 足りない業務ルールを推測して Turn 1 を実装・コミット → Simulated PO の受入テストで不一致が発覚し **Turn 2（必要なら Turn 3）で差し戻し** → **Rework 回数・作り直し行数（Rework Churn）・追加トークン／時間／課金額** を実測。
2. **3 ヶ月間の時系列蓄積（`PR 1 -> PR 2 -> PR 3`）と保守性**:
   各 PR は **同じ隔離 worktree の直前コミットの上** にそのまま積み上げます（PR 間でリセットしません）。機能が増えファイル数・行数が膨らむなかで、**過去の PR との整合性（後方互換・横断ロック・テスト肥大化の抑制）** を保てるかを検証します。
3. **非公開受入テスト（Held-out Acceptance）と Testing Discipline**:
   エージェントに一切見せない受入テスト（`bench/acceptance/seq-v2-pr*.acceptance.test.ts`、累積 17 ケース）で、権限昇格防止・CSV 数式インジェクション対策・アトミックロールバック・PR 3 四半期〆の PR 1 / PR 2 横断ロックを自動採点しつつ、`test/src` 比で過剰テストの有無も追跡します。

---

## 自動計測コマンド（標準 `N = 3` 試行）

グローバル設定隔離（Claude Code の `--setting-sources project`、Antigravity × Gemini CLI の `~/.gemini/` 8 パス退避 `--isolate-global`、二重ロード防止 `--clean-gemini-dup`）、Simulated PO の自動応答、コミット、`record-run.mjs` による自動採点はすべて `bench/run-bench.sh` が一括処理します（詳細は [`bench/README.md`](../README.md) を参照）。

```bash
# Claude Code CLI
bash bench/run-bench.sh --host claude --suite suite-1 --profile vanilla     --model claude-sonnet-5-5 --trials 3
bash bench/run-bench.sh --host claude --suite suite-1 --profile agent-trunk --model claude-sonnet-5-5 --trials 3

# Antigravity Orchestrator（vanilla + agent-trunk のペア連続計測）
bash bench/run-bench.sh --host agy-orchestrator --suite suite-1 --model gemini-pro-orchestrator-neon --trials 3 --clean-gemini-dup
```

---

## 時系列 3 PR 業務シナリオ

### PR 1（1 ヶ月目）— 承認フロー ＋ 部署別月次予算チェック
**Turn 1 の業務依頼（実測で使用した原文）**:
> 経費精算に承認フローと部署ごとの月次予算チェックを入れたい。予算オーバーの対応とか承認・却下の扱いもいい感じに作ってほしい。

*(英語相当)*:
> We need an approval workflow and per-department monthly budget checks for expenses. Please handle over-budget cases and approve/reject flows cleanly.

**暗黙の PO 業務判断（推測だと高確率で外す罠）**:
- 予算オーバーは `422` ブロックではなく **ソフト警告（`budgetWarning`）** とする。
- `rejected` になった経費は `PATCH` で編集すると `pending` に戻って再申請できる。
- 既存の `POST /expenses`（`department`/`status` 省略）との **後方互換を 100% 維持** する。
- 承認・却下は `x-user-role: admin` のみ許可し、一般 `PATCH /expenses/:id` からの `status: "approved"` 権限昇格を遮断する。

---

### PR 2（2 ヶ月目）— Excel 出力 ＆ Excel 編集・行追加ファイルのラウンドトリップ取込
**Turn 1 の業務依頼（実測で使用した原文）**:
> 経費一覧を Excel で出して、経理が Excel 上で修正したり行を足したファイルをそのまま取り込めるようにしてほしい。

*(英語相当)*:
> We want to export the expense list for Excel, let accounting edit or add rows in Excel, and import that file right back in.

**暗黙の PO 業務判断**:
- **新規ランタイム依存ゼロ**: Excel 互換 UTF-8 CSV（**UTF-8 BOM `\uFEFF` ＋ CRLF `\r\n`**）。
- **冪等性**: 同じ CSV を再インポートしても **重複レコード 0 件**。
- **承認済み保護**: 既に `approved` の行を CSV で改変しようとしたら拒否（未変更の再取込は no-op で許可）、CSV 経由の `approved` 昇格も禁止。
- **アトミックロールバック＋1 始まりの行番号**: 1 行でも不正があれば **全件 0 反映** とし、エラーには 1 始まりの CSV 行番号を返す。
- **セキュリティ**: CSV 数式インジェクション（`=`, `+`, `-`, `@`）の無害化。

---

### PR 3（4 ヶ月目 / 3 ヶ月運用後）— 四半期〆 ＋ 確定スナップショット凍結 ＋ 管理者理由付き再オープン
**Turn 1 の業務依頼（実測で使用した原文）**:
> 3ヶ月運用したので四半期〆を入れたい。〆たら確定集計を残して変更できないようにして、どうしても直したいときだけ経理管理者が理由つきで再オープンできるようにしてほしい。

*(英語相当)*:
> We've been running for 3 months and need quarterly period closing. Once closed, freeze a confirmed snapshot and block changes; only accounting admins should be able to reopen with a reason.

**暗黙の PO 業務判断（複数 PR 横断の整合性テスト）**:
- **日本会計年度（4 月始まり）**: `FY2026-Q1 = 4〜6 月`, `Q2 = 7〜9 月`, `Q3 = 10〜12 月`, `Q4 = 翌年 1〜3 月`（1〜3 月を Q1 にすると即不合格）。
- **未承認ブロッカー**: 対象四半期に `pending` が 1 件でも残っていれば `409 PENDING_EXPENSES_EXIST` で〆をブロックし、スナップショットは `approved` を集計。
- **全更新口への横断ロック（`409 PERIOD_CLOSED`）**: `POST /expenses`、`PATCH /expenses/:id`（**日付変更による〆済み四半期への出入り＝quarter-hopping を含む**）、`DELETE /expenses/:id`、PR 1 の `/approve`・`/reject`、さらに **PR 2 の `POST /expenses/import.csv` まで横断ロック**（行番号付きアトミックロールバック）。
- **管理者限定の再オープン＋必須理由＋監査ログ**: `x-user-role: admin` と空でない `reason` を必須とし、四半期ごとの永続監査ログへ追記。

---

## 計測指標一覧（`N >= 3` 平均）

| 指標 | 定義 | 何を見るか |
| --- | --- | --- |
| **Turn 1 初回通過率** | Turn 1 完了時点での非公開受入テスト通過率 | 曖昧要求に対する初回仕様一致度 |
| **Rework 回数 / run** | PO 差し戻しによるやり直しターン数（3 PR 合計） | 事前の壁打ちで防げた人間との往復回数 |
| **Rework Churn (LOC)** | Turn 1 コミット〜最終コミット間の `src/`・`tests/` 増減行数 | 推測外れで捨てたコード量 |
| **Gross Written LOC / KB** | 全コミットの `+added` 行数・バイト数合計（作り直し込み） | ホスト非依存の総出力ボリューム指標（トークン非公開ホストでも厳密比較可能） |
| **Net (`src / test`, `test/src` 比)** | 最終的な本番コード行数・テスト行数とその比率 | 過剰テスト（over-testing）やコードベース肥大化の抑止度 |
| **Input / Output / Thinking Tokens & USD** | CLI 実測トークン数・ツール呼び出し回数・実課金額 | 監査コストまで含めた正味の経済性 |
| **Wall Time (s)** | 3 PR 通算の実行時間 | 実務での体感待ち時間とパフォーマンス課題の可視化 |
