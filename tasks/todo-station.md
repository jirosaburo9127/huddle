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
- [ ] ビル（在館者）ボタン → 第2段階で追加
- [ ] デプロイ（要: Xcode ライセンス同意 → git）

## 第2段階: 人とビル
- [ ] passports / checkins migration
- [ ] パスポート・チェックイン・コミュニティ画面
- [ ] qrcode パッケージ（承認済み）・管理画面の QR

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
