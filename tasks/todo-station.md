# 宇宙ワークスペース（三重 宇宙プラットフォーム）実装 TODO

> 2026-12-19 開始 / 承認済みプラン: ~/.claude/plans/rippling-nibbling-karp-*.md
> デザイン元: claude.ai artifact「Huddle 宇宙ワークスペース｜メタバース風UI」(121cbb1e-…)

## 第1段階: ステーションマップ
- [x] migration: stations / station_rooms / is_workspace_admin / join_station_room / toggle_event_attendance / get_station_map（20261219000000_station_foundation.sql）
- [x] 本番DBに適用（db query -f）＋ RLS 確認（外部者は全部見えない・外部者は参加不可・一般会員は惑星追加不可・anon は実行不可）
- [x] 新WS「三重 宇宙プラットフォーム」(slug: mie-space) 作成＋ひろば(general)・ラボ4・チーム基地・独り言＋ stations 行
- [x] `/[ws]/station` ページ（惑星マップ・チャット表示切替・右パネル: チャット/集約・宇宙船=予定と参加・ミッションログ）
- [x] station 有効WSのトップ(/mie-space)は /station へ転送。ホーム導線のアクティブ表示に station を追加
- [x] 惑星・月・ロケットはコンポーネント内の SVG/単色で描画（グラデなし）。UiIcon への追加は不要だった
- [x] tsc / eslint / npm run build 成功・Playwright（1440・390）で目視
- [x] 既存WS（smoke-test-ws）はホームのまま変化なしを確認
- [x] ビル（在館者）ボタン → 第2段階でマップ右上に「ビルに N人」として追加
- [x] デプロイ（2026-12-19 e15a8ea・本番で 1440/390 表示確認）

## 第2段階: 人とビル
- [x] migration 20261219010000_station_people.sql（areas / station_secrets / station_passports / station_checkins / save_station_passport / set_station_status / station_check_in・out / get_station_people）本番DB適用
- [x] パスポート（発行・更新・仲間のおすすめ）・チェックイン（QRトークン必須・エリア選択・チェックアウト）・コミュニティ（輪のマップ・絞り込み・プロフィール・あいさつ=DM）
- [x] qrcode パッケージ追加・運営向け入口QR（/station/checkin/qr、管理者のみ・印刷用）
- [x] 権限テスト（外部者は全部不可・会員はトークン読めない/違うトークン不可/直接書き込み不可/kids を自分で選べない/他WSのラボを混ぜられない・anon 不可）
- [ ] 要相談: 未ログインで QR を読むとログイン後にチェックイン画面へ戻らない（ログインが遷移先を保持しない）
- [x] 第4段階で対応: kids 会員の名前を伏せる・DM 禁止

## 第3段階: ラボとチーム
- [x] migration 20261219020000_station_labs.sql（launch_goal / lab_proposals / lab_proposal_supports / team_stories / create_lab_proposal / toggle_lab_support（目標到達でその場で打ち上げ）/ create_station_team / get_station_timeline）本番DB適用
- [x] 打ち上げ申請 /station/launch・チームページ /station/team/[slug]（ミッションボード=tasks、決定事項からミッション化、光、取材候補、物語の表示）・年表 /station/timeline（成長の表・できごと・絞り込み・印刷）
- [x] マップの部屋パネルに「このラボにチームをつくる」とチームページへのリンク
- [x] 権限テスト（外部者は全部不可・未参加ラボにチーム不可・直接書き込み不可・物語は管理者のみ・提案は1人3つまで・打ち上げ後は取り消し不可・anon 不可）
- [x] 第4段階で対応: team_stories の登録画面・launch_goal の変更（運営管理画面）

## 第4段階: 外向けとキッズ
- [x] migration 20261219030000_station_public_kids.sql（公開設定・station_sponsors・get_public_station・station_newsletters/build・send・キッズ質問/スタンプ/承認/DMブロック・admin_set_member_type・rotate token・get_station_people でキッズを伏せる）＋ 20261219031000 cron（毎週金曜 9:00 JST）本番DB適用
- [x] 公開ページ /p/[slug]（ログイン不要・公開オンの WS だけ。既定はオフ）
- [x] ステーション通信（Edge Function station-newsletter・Haiku 5.5 でハイライト・確認して配信）
- [x] キッズ（たんけんモード・質問ポスト・スタンプ8・スタッフ承認・大人の回答・DM ブロック・コミュニティで名前を伏せる）
- [x] 運営管理画面 /station/admin（基本設定・キッズ見まもり・会員の種類・部屋の色・協賛企業・物語・通信・QR 作り直し）
- [x] 宇宙 WS の全画面（チャット・サイドバー・タスク等）を宇宙の配色に（共通部品の色変数を差し替え。他WSは不変）
- [x] app-security-guardian で監査 → ステーション内の P1/P2（キッズ情報の直接 SELECT・回答すり替え・非公開ルーム名・AI 回数・キッズの非公開チャンネル/DM化）は 20261219032000 で修正済み
- [x] 2026-12-19 オーナー承認のうえ修正（20261219040000_fix_membership_rls.sql）: P0 既存 RLS の穴 = workspace_members に自分を owner で INSERT できる / channel_members_insert が true・channels UPDATE で is_dm 等を書き換えられる（全 WS に影響）
- [x] 2026-12-19 huddle-test を mie-space から外した（会員・チャンネル参加・パスポート・在館記録）

## レビュー
### 第1段階（2026-12-19）
- 部屋の会話は選択のたびに全件取り直し（蓄積マージなし）＋ Realtime INSERT で取り直し。開いたら mark_channel_read。
- 落とし穴: チャット欄の scrollIntoView がページごと動かしていた → コンテナの scrollTop で解決。
- 落とし穴: WS トップ（segment ""）だと MikanFab が「投稿欄なし」と判定して送信ボタンに重なる → /station へ転送して解決＋PCは入力欄右に余白。
- 落とし穴: Playwright でログイン送信がハイドレーション前だと素の GET /login? になる → networkidle＋待機。
- テストアカウント huddle-test は mie-space の一般会員として残置（第2段階以降の検証用。最後に外す）。
### 第2段階（2026-12-19）
- 在館は「チェックアウトしていない かつ 日本時間で今日チェックイン」で判定（cron 不要）。マップの人数は getHereCount、一覧は get_station_people で同じ条件。
- 入口QRのトークンは station_secrets（管理者だけ SELECT 可）。stations は会員全員が読めるので別テーブルにした。チェックイン後は URL からトークンを消す。
- 会員の種類は発行時だけ本人が選べる（kids 以外）。発行後の変更は管理者のみ（管理画面は第4段階）。
- 「あいさつする」は create-dm-modal と同じ手順を src/lib/station/open-dm.ts に切り出して使用（モーダル側は触っていない）。
- 落とし穴: React Compiler の lint（preserve-manual-memoization）で useMemo の依存が弾かれる → 手動 useMemo を外して解決。
- 落とし穴: スマホのボトムシートは下タブ（z-55）に隠れる → シートを bottom: 56px+safe-area に置く。
- 2026-12-19 オーナー指摘「見辛い」→ 原因は文字。ドット字体をやめ標準ゴシックに、文字を一段ずつ大きく（最小12px）、薄い文字を明るく。等幅は英字の飾り（ロゴ・SPACE PASSPORT・会員番号）だけ。
### 第3段階（2026-12-19）
- 打ち上げは toggle_lab_support の中で提案行を FOR UPDATE ロック → 数える → 目標到達ならチャンネル・station_rooms・賛同者の参加・ひろばへの投稿（system_event=lab_launched）まで1トランザクション。二重打ち上げなし。
- チームは create_station_team（ラボ参加者のみ）。チャンネル名は「チーム｜名前」、色は親ラボと同じ。惑星の成長段階はこのチーム数。
- ミッションボードは既存 tasks をそのまま使う（RLS はチャンネルメンバー）。担当の通知は既存トリガー任せ。
- 落とし穴: station_rooms は channels への FK が2本（channel_id / parent_channel_id）あるので、PostgREST の埋め込みは `station_rooms!station_rooms_channel_id_fkey` と明示しないとエラー。
- 落とし穴: ナビが6つになりスマホで横スクロールの外に隠れた → 折り返し表示に変更。
- 検証用に作った提案・チーム・ミッション・投稿は削除済み（mie-space はチャンネル7・投稿0・提案0・チーム0）。

## 2026-12-20 部屋の画面の作り直し（f16951a）
- [x] アバター（色・装備・会員番号）と DB
- [x] 部屋の画面（操作盤タブ・部屋の様子・吹き出し・PC 右パネル）
- [ ] 会話に返信・リアクション操作（今は通常チャットへのリンク）
- [ ] キッズページにかわいい版アバター

## 2026-12-23 アイディア市場
- [x] デザインサンプル（https://claude.ai/artifact/GwCBWwzPPCTSxBC3Z5YhjF）
- [x] DB（station_ideas / values / offers ＋ RPC）を適用。権限とロジックをトランザクション内で確認（自分の案・上限超過・企業以外の声掛け・キッズ投稿・直接INSERTはすべて拒否）
- [x] /station/ideas 画面（一覧・並べ替え・詳細・価値付け・声掛け・記録証・運営の非表示）。PC/スマホで操作確認、テストデータ削除済み（8c247e7）
- [ ] 声掛けがあったとき投稿者に通知する
- [ ] NFT／ブロックチェーンへの刻印（保留）
