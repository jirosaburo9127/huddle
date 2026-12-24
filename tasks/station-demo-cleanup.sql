-- 宇宙WS(mie-space) の仮データ（tasks/station-demo-seed.sql）を消す
-- デモ参加者 space-demo1〜6@example.com と、その人たちが作ったものをすべて削除する
BEGIN;
CREATE TEMP TABLE demo_u ON COMMIT DROP AS SELECT id FROM auth.users WHERE email ~ '^space-demo[0-9]+@example\.com$';
DELETE FROM public.station_idea_offers WHERE offered_by IN (SELECT id FROM demo_u);
DELETE FROM public.station_idea_values WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.station_idea_values WHERE idea_id IN (SELECT id FROM public.station_ideas WHERE author_id IN (SELECT id FROM demo_u));
DELETE FROM public.station_idea_offers WHERE idea_id IN (SELECT id FROM public.station_ideas WHERE author_id IN (SELECT id FROM demo_u));
DELETE FROM public.station_ideas WHERE author_id IN (SELECT id FROM demo_u);
DELETE FROM public.lab_proposal_supports WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.lab_proposal_supports WHERE proposal_id IN (SELECT id FROM public.lab_proposals WHERE proposed_by IN (SELECT id FROM demo_u));
DELETE FROM public.lab_proposals WHERE proposed_by IN (SELECT id FROM demo_u);
DELETE FROM public.events WHERE created_by IN (SELECT id FROM demo_u);
DELETE FROM public.reactions WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.reactions WHERE message_id IN (SELECT id FROM public.messages WHERE user_id IN (SELECT id FROM demo_u));
DELETE FROM public.messages WHERE parent_id IN (SELECT id FROM public.messages WHERE user_id IN (SELECT id FROM demo_u));
DELETE FROM public.messages WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.station_checkins WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.station_passports WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.channel_members WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.workspace_members WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.audit_logs WHERE user_id IN (SELECT id FROM demo_u);
DELETE FROM public.profiles WHERE id IN (SELECT id FROM demo_u);
DELETE FROM auth.users WHERE id IN (SELECT id FROM demo_u);
COMMIT;
