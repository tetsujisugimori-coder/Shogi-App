# 第2期・第1便 悪手診断の分離

[Issue #223](https://github.com/tetsujisugimori-coder/Shogi-App/issues/223)。Work Cloudで実装・合成検証。実装基準main `72ae78ad2d2f2b2009e2d2e81118cf0c3f2cd9fb`、[出典 #218](https://github.com/tetsujisugimori-coder/Shogi-App/tree/ad82e73a3f9d72f860a8f4df0e10f525cdc77a33) `ad82e73a3f9d72f860a8f4df0e10f525cdc77a33`。

## 依存と移植境界

| 固定版のモジュール | 内部依存 | 今回の扱い |
| --- | --- | --- |
| gameBlunderDiagnosis | Pilot.apply、合法手、駒価値・利き、手の同一性 | 合法手適用APIに直接接続し、記録された交換とA〜Fラベル・有限の評価差を解析 |
| gameBlunderFixed | 合法手、固定深さ探索、SearchDiagnostics、matchJournal.stateHash | 完遂観測の照合だけを分離。固定深さランナーは持ち込まない |
| gameBlunderPilot | replay、合法手、時間制限探索、matchJournalの監査・hash | 1手の読取診断を既存監査につなぐ。候補全件抽出、時間計測追加、探索比較は後段 |
| gameBlunderInvestigation | Pilot、Diagnosis、Fixed、journalIO、matchJournal、探索・計測 | 復元・条件変更・探索・集計の連鎖は固定版で保全。今回の依存外 |

| 固定版のテスト | 主要な依存・入力 | 今回 |
| --- | --- | --- |
| game-blunder-diagnosis | Diagnosis、Pilot.apply、exchange/quiescence/tactical合成局面、合法手・詰み判定 | 合法手適用を差し替えて移植 |
| game-blunder-fixed | Fixed、Diagnosis、stateHash、合法手・tactical合成局面 | 探索ランナーは保留、結果の契約を合成観測で検査 |
| game-blunder-pilot | Pilot、matchJournal、旧fault-fixtures-finalの2 JSONL | 合成棋譜で読取監査接続を確認 |
| game-blunder-investigation-integration | 旧summarize、journalIO、20261030観測・要約・参照棋譜 | 固定版の再現検査 |
| game-blunder-investigation-v4 | Investigation、Fixed、Pilot、v4 summarize、合成局面・固定時計・探索計測 | 実験固有条件は固定版 |
| game-blunder-timeout-integration | Fixed、探索結果型、20261030観測JSONL | 歴史入力を使わず合成タイムアウトを検査 |
| game-blunder-v4-journal-integration | v4 summarize、Investigation、Pilot、journalIO、matchJournal、観測・要約・来歴、4棋譜・先行2入力・99ソース（うち履歴gzip 4件） | 保存パスを含め固定版で保全 |

入口は `reviewJournalMove(path, ply)`。既存 `auditJournal` が完全と認めた棋譜だけを合法再生して、指定手と最大6回の同一マスの交換を調べる。既存 `aggregateJournals` の集計とは棋譜SHA-256で突合する。破損・中断は診断へ進めない。棋譜監査は保存された反復列も検査する。指定手の復元後、同じ探索契約で型を確認してから、完遂・期限・異常の判定につなぐ。

`classifySearchOutcome` はフル探索結果の反復列、深さ、選択手、PV、合法根手の件数、評価内訳の整合を検査する。完遂、既完遂の後の期限切れ、完遂なしの期限切れ、終局、結果不整合、呼出し側が観測した異常終了を分ける。詰み等の終局評価は完遂として数え、数値差の集計から除く。期限切れの部分根、失敗、不正結果の値も比較に採らない。診断ラベルは調査の手掛かりであり、有限の評価差だけで原因や悪手を確定しない。

## 固定構成比較の共通仕様（計画）

- 計画時にベース・候補のHEAD/tree、局面IDと状態hash、設定の全項目と変更する一要因、評価値の視点、固定深さまたは予算、OS/Node/実効並列度・キャッシュ、反復数、実行順、先後を固定する。固定深さと時間制限の結果は別集計。
- 実行を許可された段階で、試行ID、実設定、入力hash、合法手/PV、深さ、停止理由、スコア、測定値、終了コードと原ログを保存。完遂済みで期限に到達した値は到達深さ別の参考値として集計。期限・異常終了・未実施・不整合は独立した件数で報告する。対局は先後を入れ替え、手数上限・規則引分・中断を区別する。
- 比較前に正常・期限・異常の対照と、片側欠落、条件違い、合法性違反、重複、スコア非有限を検査する。個別局面と反復の結果を保持し、集約だけで採否を決めない。棋譜監査・再集計は既存機能を使い、原票の追記先と派生出力を分ける。

## 第2便の計画

1. 評価プリセット、SEE手順、静止探索順、戦術品質の既存資産から設定と観測項目を抽出する。第一候補はSEE手順だけの切替。mainの既存 `measure-see-move-ordering.ts` と戦術局面を再利用し、計測ラッパーのオーバーヘッドと値の一致を確認する。
2. 見本局面を固定し、固定深さの合法性・PV・ノード数と、別枠の固定時間での完遂率・到達深さを比較する計画を作る。初回案は合成12局面、各条件5反復、先行順を交代。試行数・予算は実行前レビューで確定し、判定が割れた局面を保存する。
3. 最初の因子で計測と再集計の整合が取れたら、静止探索順・評価プリセットを別試行にし、同時変更を避ける。候補構成が固まってから別の局面と先後交代対局で再確認し、局面適応は保留データで別評価する。

#218はDraft、比較開始 `BLOCKED`、`permit=false`、正式旧0／新0。今回のテストは人工局面・合成棋譜だけを対象とする。
