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
- [ ] 第4段階へ: kids 会員の名前を伏せる・DM 禁止（いまは kids を設定する手段が無いので実害なし）

## 第3段階: ラボとチーム
- [ ] lab_proposals / supports / 打ち上げトリガー / team_stories
- [ ] 打ち上げ申請・チームページ・年表

## 第4段階: 外向けとキッズ
- [ ] 公開ページ /p/[slug] + get_public_station
- [ ] ステーション通信（Edge Function + cron + 確認配信）
- [ ] キッズ（質問ポスト・スタンプ・承認・DM ブロック）
- [ ] 運営管理画面 /station/admin
- [ ] app-security-guardian で監査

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
