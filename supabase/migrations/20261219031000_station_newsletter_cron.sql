-- ステーション通信: 毎週金曜 9:00 JST（金曜 00:00 UTC）に、ステーションのある全 WS の下書きをつくる。
-- 投稿はしない（運営が管理画面で確認して配信する）。シークレットはみかんの定期実行と同じ vault の値。
SELECT cron.schedule(
  'station-newsletter-weekly',
  '0 0 * * 5',
  $$
  SELECT net.http_post(
    url := 'https://emfngqketrieioxusuhg.supabase.co/functions/v1/station-newsletter',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Mikan-Secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'mikan_webhook_secret')
    ),
    body := '{"trigger": "weekly"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
