# 第2期・第2便 SEE手順序の比較
[研究計画 #223](https://github.com/tetsujisugimori-coder/Shogi-App/issues/223) と [第1便 #224](https://github.com/tetsujisugimori-coder/Shogi-App/pull/224) に基づく。Work Cloudで既存資産を調査し、採用局面、試行計画、保存と再集計を実装した。基準mainは `72ae78ad2d2f2b2009e2d2e81118cf0c3f2cd9fb`。第1便の判定ロジックと独立に、既存の戦術検査を再利用する。

## 既存資産
| 資産 | 再利用と制約 |
| --- | --- |
| `scripts/measure-see-move-ordering.ts` | 標準順とSEE順の明示切替、非rootで複数捕獲が発生する局面、別プロセスでの計測を継承。従来の5局面・7測定の報告は元の用途で保持する。本比較は無計装の公開探索APIを直接使用し、内部SEE回数は計測しない。 |
| `tacticalPositions.ts`、`checkEvasionPositions.ts` | 捕獲、詰み、王手回避の構成局面と合法棋譜を取得する。 |
| `tacticalDiagnostics.ts`、`tacticalQuality.ts` | 局面の整合確認、棋譜の合法再生、選択手とPVの合法性、PV末端の評価再計算を再利用する。 |
| `journalIO.ts` | Infinity、undefined、-0を区別できる既存の型付き記録とSHA-256を再利用する。元の対局棋譜に追記しない。 |

## 事前登録した12局面
| ID | 期待または対照 |
| --- | --- |
| `capture` | 飛車で無防備な歩を取る。 |
| `recapture` | 後手金の取り返しがある飛車取りを避ける。 |
| `recapture-gote` | 同じ捕獲条件を後手視点で確認する。 |
| `hirate-exchange` | 平手から合法再生できる。PV・持駒・履歴の対照として使う。最善手は未設定。 |
| `mate-sente` | 先手の1手詰め。 |
| `mate-gote` | 後手の1手詰め。 |
| `mate-three` | 深さ3以上で3手詰め。深さ1・2では判定対象外。 |
| `mixed-distance` | 1手と3手の詰みがある局面で1手詰め。 |
| `evasion` | 選択手で王手が解消する。 |
| `single-evasion` | 先手の唯一の王手回避。 |
| `single-evasion-gote` | 後手の唯一の王手回避。 |
| `non-root-multiple-captures` | 非rootで複数の捕獲候補を生む既存配置。最善手は未設定。 |

PVで詰みを観測しても、今回の判定器では相手の全応手を再探索しない。全応手の証明には既存の戦術診断の根拠を参照する。捕獲期待は局面ごとの座標条件で、一般的な棋力の指標としては扱わない。

## 実験仕様と開始審査
- 両条件は同一HEAD・tree・局面SHA-256・手番・評価プリセットを使用する。変更は `moveOrdering` の `standard` ⇄ `static-exchange` のみ。標準評価、静止探索深さ0、置換表・killer・前反復PVを無効に固定する。
- 固定深さ3と時間予算100ms（要求深さ4）を別に実施する。各局面・各予算で5組、全120組240試行。各試行は新しいNodeプロセスで逐次実行する。局面と反復で先行順を反転し、全体では両条件各60組先行。コールド実行のため過去のウォームアップ済み計測と時間を直接比較しない。
- 完遂、完遂後の期限切れ、完遂なしの期限切れ、プロセス失敗、契約不整合、未実行、重複を区別する。評価差とノード差は同じ到達深さの組だけで算出し、終局の得点は数値差から外す。
- Qでは固定版のコードと合成対照、原票保全先、試行条件を審査し、計画ハッシュに結び付いた審査結果を記録する。実行器は審査票の判定値、計画ハッシュ、参照URL形式を検査する。審査の実在・権限は開始判断時に参照先で照合する。PR #218の旧新版比較経路はこの実験の対象外。
- 現段階は計画作成と合成検証。正式比較は開始前審査が成立してから起動する。

```bash
node --import tsx scripts/measure-phase2-see-comparison.ts plan
npm test -- src/test/phase2-see-comparison.test.ts
node --import tsx scripts/measure-phase2-see-comparison.ts run /path/to/start-review.json /path/to/new-evidence-directory
node --import tsx scripts/measure-phase2-see-comparison.ts audit /path/to/evidence-directory
```

審査票はJSONで `decision`、`planHash`、`reviewUrl` を持つ。審査の参照は対象リポジトリのIssueコメントまたはPRレビュー。試行は固定版のクリーンなcheckoutから実施し、出力先には新規ディレクトリを使う。各試行の標準出力・標準エラー・終了状態・経過時間と、計画・局面・環境を保存する。途中で停止した場合も、保存済み原票から `audit` で未実行を数え直す。
