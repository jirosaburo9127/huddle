-- ============================================================
-- 宇宙ワークスペース 第4段階: 外向けとキッズ（公開ページ・ステーション通信・キッズ・運営管理）
--
-- 内容:
--   1. stations の公開設定（public_enabled / public_intro / contact_email）
--   2. station_sponsors              … 協賛企業（衛星・宇宙船・月）
--   3. get_public_station()          … ログイン不要の公開ページ用。集計値と公開設定の項目だけ返す（本文は返さない）
--   4. station_newsletters           … ステーション通信（下書き→運営が確認→ひろばに投稿）
--      build_station_newsletter()    … 直近7日のデータから下書きをつくる（AI のハイライトは Edge Function が後から入れる）
--      send_station_newsletter()     … 確認済みの号をひろばに投稿
--   5. キッズ
--      kids_questions               … 質問ポスト（質問も回答もスタッフの承認後に公開）
--      kids_stamps                  … スタンプ（質問・答えを読む・チェックイン）
--      kids は DM を作れない・DM に入れられない（channel_members のトリガーで強制）
--      コミュニティでは kids の名前と写真を伏せる（get_station_people を差し替え）
--   6. 管理者用 RPC（会員の種類・入口QRの作り直し）
-- ============================================================

-- ---------- 1. 公開設定 ----------
ALTER TABLE public.stations
  ADD COLUMN IF NOT EXISTS public_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS public_intro text CHECK (public_intro IS NULL OR char_length(public_intro) <= 400),
  ADD COLUMN IF NOT EXISTS contact_email text CHECK (contact_email IS NULL OR contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- ---------- 2. 協賛企業 ----------
CREATE TABLE IF NOT EXISTS public.station_sponsors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  plan text NOT NULL CHECK (plan IN ('satellite', 'ship', 'moon')),
  channel_id uuid REFERENCES public.station_rooms(channel_id) ON DELETE SET NULL,
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.station_sponsors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS station_sponsors_select ON public.station_sponsors;
CREATE POLICY station_sponsors_select ON public.station_sponsors
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

DROP POLICY IF EXISTS station_sponsors_admin_write ON public.station_sponsors;
CREATE POLICY station_sponsors_admin_write ON public.station_sponsors
  FOR ALL USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

-- ---------- 3. 公開ページ ----------
-- anon でも呼べる。返すのは公開を有効にした WS の、名前・紹介文・数・惑星・協賛企業名だけ
CREATE OR REPLACE FUNCTION public.get_public_station(p_workspace_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ws public.workspaces%ROWTYPE;
  v_st public.stations%ROWTYPE;
BEGIN
  SELECT * INTO v_ws FROM public.workspaces WHERE slug = p_workspace_slug;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_st FROM public.stations WHERE workspace_id = v_ws.id AND public_enabled;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'name', v_ws.name,
    'title', v_st.title,
    'operator_name', v_st.operator_name,
    'intro', v_st.public_intro,
    'contact_email', v_st.contact_email,
    'counts', jsonb_build_object(
      'labs', (SELECT count(*) FROM public.station_rooms WHERE workspace_id = v_ws.id AND role = 'lab'),
      'teams', (SELECT count(*) FROM public.station_rooms WHERE workspace_id = v_ws.id AND role = 'team'),
      'members', (SELECT count(*) FROM public.workspace_members WHERE workspace_id = v_ws.id)
    ),
    'planets', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'channel_id', r.channel_id, 'name', c.name, 'role', r.role, 'color', r.color,
        'team_count', (SELECT count(*) FROM public.station_rooms t WHERE t.parent_channel_id = r.channel_id AND t.role = 'team')
      ) ORDER BY r.sort)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      WHERE r.workspace_id = v_ws.id AND r.role IN ('hub', 'lab') AND NOT c.is_archived
    ), '[]'::jsonb),
    'sponsors', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', s.name, 'plan', s.plan, 'channel_id', s.channel_id) ORDER BY s.sort, s.created_at)
      FROM public.station_sponsors s
      WHERE s.workspace_id = v_ws.id AND s.active
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_station(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_station(text) TO anon, authenticated;

-- ---------- 4. ステーション通信 ----------
CREATE TABLE IF NOT EXISTS public.station_newsletters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  issue_no integer NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  body jsonb NOT NULL,
  highlight text CHECK (highlight IS NULL OR char_length(highlight) <= 400),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (workspace_id, issue_no)
);

ALTER TABLE public.station_newsletters ENABLE ROW LEVEL SECURITY;

-- 配信済みは会員全員、下書きは管理者だけが読める。書き込みは RPC と Edge Function（service role）だけ
DROP POLICY IF EXISTS station_newsletters_select ON public.station_newsletters;
CREATE POLICY station_newsletters_select ON public.station_newsletters
  FOR SELECT USING (
    (status = 'sent' AND public.is_workspace_member(workspace_id, auth.uid()))
    OR public.is_workspace_admin(workspace_id, auth.uid())
  );

-- 下書きをつくる。管理者が画面から呼ぶか、Edge Function（service role・auth.uid() なし）が週1で呼ぶ。
-- 同じ週の下書きがすでにあれば作り直さず、その号の id を返す。
CREATE OR REPLACE FUNCTION public.build_station_newsletter(p_workspace_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_end date := (now() AT TIME ZONE 'Asia/Tokyo')::date;
  v_start date := v_end - 6;
  v_from timestamptz := (v_start::timestamp AT TIME ZONE 'Asia/Tokyo');
  v_existing uuid;
  v_no integer;
  v_body jsonb;
  v_id uuid;
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_workspace_admin(p_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stations WHERE workspace_id = p_workspace_id) THEN
    RAISE EXCEPTION 'station not found';
  END IF;

  SELECT id INTO v_existing FROM public.station_newsletters
  WHERE workspace_id = p_workspace_id AND status = 'draft' AND period_end = v_end;
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  v_body := jsonb_build_object(
    'decisions', coalesce((
      SELECT jsonb_agg(jsonb_build_object('room', c.name, 'color', r.color, 'text', left(m.content, 120)) ORDER BY coalesce(m.decision_marked_at, m.created_at))
      FROM public.messages m
      JOIN public.station_rooms r ON r.channel_id = m.channel_id
      JOIN public.channels c ON c.id = m.channel_id
      WHERE r.workspace_id = p_workspace_id AND m.is_decision AND m.deleted_at IS NULL AND NOT c.is_private
        AND coalesce(m.decision_marked_at, m.created_at) >= v_from
    ), '[]'::jsonb),
    'teams', coalesce((
      SELECT jsonb_agg(jsonb_build_object('name', c.name, 'lab', lc.name) ORDER BY r.created_at)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      LEFT JOIN public.channels lc ON lc.id = r.parent_channel_id
      WHERE r.workspace_id = p_workspace_id AND r.role = 'team' AND r.created_at >= v_from
    ), '[]'::jsonb),
    'launched', coalesce((
      SELECT jsonb_agg(jsonb_build_object('theme', p.theme) ORDER BY p.launched_at)
      FROM public.lab_proposals p
      WHERE p.workspace_id = p_workspace_id AND p.status = 'launched' AND p.launched_at >= v_from
    ), '[]'::jsonb),
    'events', coalesce((
      SELECT jsonb_agg(jsonb_build_object('title', e.title, 'start_at', e.start_at) ORDER BY e.start_at)
      FROM (
        SELECT e.title, e.start_at FROM public.events e
        JOIN public.station_rooms r ON r.channel_id = e.channel_id
        WHERE r.workspace_id = p_workspace_id AND e.start_at >= now() AND e.start_at < now() + interval '21 days'
        ORDER BY e.start_at LIMIT 5
      ) e
    ), '[]'::jsonb),
    'near_launch', coalesce((
      SELECT jsonb_agg(jsonb_build_object('theme', x.theme, 'left', x.left_count) ORDER BY x.left_count)
      FROM (
        SELECT p.theme, st.launch_goal - (SELECT count(*) FROM public.lab_proposal_supports s WHERE s.proposal_id = p.id) AS left_count
        FROM public.lab_proposals p JOIN public.stations st ON st.workspace_id = p.workspace_id
        WHERE p.workspace_id = p_workspace_id AND p.status = 'open'
        ORDER BY 2 LIMIT 3
      ) x
    ), '[]'::jsonb),
    'new_members', coalesce((
      SELECT jsonb_agg(sp.member_type ORDER BY sp.issued_at)
      FROM public.station_passports sp
      WHERE sp.workspace_id = p_workspace_id AND sp.issued_at >= v_from
    ), '[]'::jsonb)
  );

  PERFORM pg_advisory_xact_lock(hashtext('station_newsletter_no:' || p_workspace_id::text));
  SELECT coalesce(max(issue_no), 0) + 1 INTO v_no FROM public.station_newsletters WHERE workspace_id = p_workspace_id;

  INSERT INTO public.station_newsletters (workspace_id, issue_no, period_start, period_end, body)
  VALUES (p_workspace_id, v_no, v_start, v_end, v_body)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.build_station_newsletter(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.build_station_newsletter(uuid) TO authenticated, service_role;

-- ハイライトの文章を運営が直す
CREATE OR REPLACE FUNCTION public.set_station_newsletter_highlight(p_id uuid, p_highlight text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM public.station_newsletters WHERE id = p_id AND status = 'draft';
  IF v_ws IS NULL OR NOT public.is_workspace_admin(v_ws, auth.uid()) THEN
    RAISE EXCEPTION 'draft not found';
  END IF;
  UPDATE public.station_newsletters SET highlight = nullif(btrim(p_highlight), '') WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_station_newsletter_highlight(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_station_newsletter_highlight(uuid, text) TO authenticated;

-- 確認済みの号をひろばに投稿する（投稿者は配信した管理者）
CREATE OR REPLACE FUNCTION public.send_station_newsletter(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_n public.station_newsletters%ROWTYPE;
  v_hub uuid;
  v_lines text[] := ARRAY[]::text[];
  v_item jsonb;
BEGIN
  SELECT * INTO v_n FROM public.station_newsletters WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_workspace_admin(v_n.workspace_id, v_uid) THEN
    RAISE EXCEPTION 'newsletter not found';
  END IF;
  IF v_n.status <> 'draft' THEN
    RAISE EXCEPTION 'already sent';
  END IF;

  SELECT r.channel_id INTO v_hub FROM public.station_rooms r
  WHERE r.workspace_id = v_n.workspace_id AND r.role = 'hub' ORDER BY r.sort LIMIT 1;
  IF v_hub IS NULL THEN
    RAISE EXCEPTION 'hub room not found';
  END IF;

  v_lines := v_lines || ('ステーション通信 第' || v_n.issue_no || '号（' || to_char(v_n.period_start, 'FMMM月FMDD日') || '〜' || to_char(v_n.period_end, 'FMMM月FMDD日') || '）');
  IF v_n.highlight IS NOT NULL THEN
    v_lines := v_lines || ''::text || v_n.highlight;
  END IF;
  IF jsonb_array_length(v_n.body->'decisions') > 0 THEN
    v_lines := v_lines || ''::text || '■ 今週の決定事項'::text;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_n.body->'decisions') LOOP
      v_lines := v_lines || ('・' || (v_item->>'room') || '：' || (v_item->>'text'));
    END LOOP;
  END IF;
  IF jsonb_array_length(v_n.body->'teams') > 0 OR jsonb_array_length(v_n.body->'launched') > 0 THEN
    v_lines := v_lines || ''::text || '■ 誕生したラボとチーム'::text;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_n.body->'launched') LOOP
      v_lines := v_lines || ('・ラボ｜' || (v_item->>'theme') || ' が打ち上げに成功');
    END LOOP;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_n.body->'teams') LOOP
      v_lines := v_lines || ('・' || (v_item->>'name') || coalesce('（' || (v_item->>'lab') || '）', ''));
    END LOOP;
  END IF;
  IF jsonb_array_length(v_n.body->'events') > 0 THEN
    v_lines := v_lines || ''::text || '■ 次のイベント'::text;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_n.body->'events') LOOP
      v_lines := v_lines || ('・' || to_char(((v_item->>'start_at')::timestamptz AT TIME ZONE 'Asia/Tokyo'), 'FMMM/FMDD HH24:MI') || ' ' || (v_item->>'title'));
    END LOOP;
  END IF;
  IF jsonb_array_length(v_n.body->'near_launch') > 0 THEN
    v_lines := v_lines || ''::text || '■ 打ち上げ間近のラボ'::text;
    FOR v_item IN SELECT * FROM jsonb_array_elements(v_n.body->'near_launch') LOOP
      v_lines := v_lines || ('・' || (v_item->>'theme') || '　あと' || (v_item->>'left') || '人');
    END LOOP;
  END IF;
  IF jsonb_array_length(v_n.body->'new_members') > 0 THEN
    v_lines := v_lines || ''::text || ('■ 新しい仲間：今週は' || jsonb_array_length(v_n.body->'new_members') || '人がパスポートを発行しました');
  END IF;

  INSERT INTO public.messages (channel_id, user_id, content, system_event)
  VALUES (v_hub, v_uid, array_to_string(v_lines, E'\n'), 'station_newsletter');

  UPDATE public.station_newsletters SET status = 'sent', sent_at = now() WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.send_station_newsletter(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_station_newsletter(uuid) TO authenticated;

-- ---------- 5. キッズ ----------
CREATE OR REPLACE FUNCTION public.is_station_kid(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.station_passports
    WHERE workspace_id = p_workspace_id AND user_id = p_user_id AND member_type = 'kids'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_station_kid(uuid, uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.kids_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  asked_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  grade_label text CHECK (grade_label IS NULL OR char_length(grade_label) <= 20),
  question text NOT NULL CHECK (char_length(question) BETWEEN 2 AND 200),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  answer text CHECK (answer IS NULL OR char_length(answer) <= 600),
  answered_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  answer_status text NOT NULL DEFAULT 'none' CHECK (answer_status IN ('none', 'pending', 'approved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz
);

CREATE INDEX IF NOT EXISTS kids_questions_ws_idx ON public.kids_questions (workspace_id, created_at DESC);

-- 直接は読ませない（承認の段階で見せ方が変わるので get_kids_board だけで返す）。管理者だけ直接読める
ALTER TABLE public.kids_questions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kids_questions_admin_select ON public.kids_questions;
CREATE POLICY kids_questions_admin_select ON public.kids_questions
  FOR SELECT USING (public.is_workspace_admin(workspace_id, auth.uid()));

CREATE TABLE IF NOT EXISTS public.kids_stamps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('ask', 'read', 'checkin')),
  ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, user_id, source, ref)
);

ALTER TABLE public.kids_stamps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kids_stamps_select ON public.kids_stamps;
CREATE POLICY kids_stamps_select ON public.kids_stamps
  FOR SELECT USING (user_id = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()));

-- 質問を出す（キッズ会員と管理者だけ。管理者は代理入力・試し用）
CREATE OR REPLACE FUNCTION public.ask_kids_question(p_workspace_id uuid, p_question text, p_grade_label text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_q text := btrim(coalesce(p_question, ''));
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT (public.is_station_kid(p_workspace_id, v_uid) OR public.is_workspace_admin(p_workspace_id, v_uid)) THEN
    RAISE EXCEPTION 'kids only';
  END IF;
  IF char_length(v_q) < 2 OR char_length(v_q) > 200 THEN
    RAISE EXCEPTION 'question must be 2-200 characters';
  END IF;
  -- 1日5件まで
  IF (SELECT count(*) FROM public.kids_questions
      WHERE workspace_id = p_workspace_id AND asked_by = v_uid AND created_at > now() - interval '1 day') >= 5 THEN
    RAISE EXCEPTION 'too many questions today';
  END IF;

  INSERT INTO public.kids_questions (workspace_id, asked_by, grade_label, question)
  VALUES (p_workspace_id, v_uid, nullif(btrim(p_grade_label), ''), v_q)
  RETURNING id INTO v_id;

  INSERT INTO public.kids_stamps (workspace_id, user_id, source, ref)
  VALUES (p_workspace_id, v_uid, 'ask', v_id::text)
  ON CONFLICT DO NOTHING;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.ask_kids_question(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_kids_question(uuid, text, text) TO authenticated;

-- 大人の会員が答える（承認済みの質問だけ。答えもスタッフの承認後に公開）
CREATE OR REPLACE FUNCTION public.answer_kids_question(p_id uuid, p_answer text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_q public.kids_questions%ROWTYPE;
  v_a text := btrim(coalesce(p_answer, ''));
BEGIN
  SELECT * INTO v_q FROM public.kids_questions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR v_uid IS NULL OR NOT public.is_workspace_member(v_q.workspace_id, v_uid) OR v_q.status <> 'approved' THEN
    RAISE EXCEPTION 'question not found';
  END IF;
  IF public.is_station_kid(v_q.workspace_id, v_uid) THEN
    RAISE EXCEPTION 'adults only';
  END IF;
  IF v_q.answer_status = 'approved' THEN
    RAISE EXCEPTION 'already answered';
  END IF;
  IF char_length(v_a) < 2 OR char_length(v_a) > 600 THEN
    RAISE EXCEPTION 'answer must be 2-600 characters';
  END IF;
  UPDATE public.kids_questions
     SET answer = v_a, answered_by = v_uid, answer_status = 'pending', answered_at = now()
   WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.answer_kids_question(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.answer_kids_question(uuid, text) TO authenticated;

-- スタッフの見まもり: 質問の承認・却下 / 答えの承認・差し戻し
CREATE OR REPLACE FUNCTION public.review_kids_question(p_id uuid, p_target text, p_approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM public.kids_questions WHERE id = p_id;
  IF v_ws IS NULL OR NOT public.is_workspace_admin(v_ws, auth.uid()) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  IF p_target = 'question' THEN
    UPDATE public.kids_questions SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END WHERE id = p_id;
  ELSIF p_target = 'answer' THEN
    -- 差し戻すと答えを消して、ほかの人がまた答えられるようにする
    UPDATE public.kids_questions
       SET answer_status = CASE WHEN p_approve THEN 'approved' ELSE 'none' END,
           answer = CASE WHEN p_approve THEN answer ELSE NULL END,
           answered_by = CASE WHEN p_approve THEN answered_by ELSE NULL END
     WHERE id = p_id AND answer_status = 'pending';
  ELSE
    RAISE EXCEPTION 'invalid target';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.review_kids_question(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_kids_question(uuid, text, boolean) TO authenticated;

-- 答えを読んだらスタンプ
CREATE OR REPLACE FUNCTION public.collect_kids_read_stamp(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM public.kids_questions WHERE id = p_id AND status = 'approved' AND answer_status = 'approved';
  IF v_ws IS NULL OR NOT public.is_station_kid(v_ws, v_uid) THEN
    RAISE EXCEPTION 'not available';
  END IF;
  INSERT INTO public.kids_stamps (workspace_id, user_id, source, ref)
  VALUES (v_ws, v_uid, 'read', p_id::text)
  ON CONFLICT DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.collect_kids_read_stamp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.collect_kids_read_stamp(uuid) TO authenticated;

-- キッズがチェックインしたら、その日のスタンプ
CREATE OR REPLACE FUNCTION public.kids_checkin_stamp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.is_station_kid(NEW.workspace_id, NEW.user_id) THEN
    INSERT INTO public.kids_stamps (workspace_id, user_id, source, ref)
    VALUES (NEW.workspace_id, NEW.user_id, 'checkin', ((NEW.checked_in_at AT TIME ZONE 'Asia/Tokyo')::date)::text)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_kids_checkin_stamp ON public.station_checkins;
CREATE TRIGGER trg_kids_checkin_stamp
  AFTER INSERT ON public.station_checkins
  FOR EACH ROW EXECUTE FUNCTION public.kids_checkin_stamp();

-- 質問ポストの表示データ（見る人によって返す内容を変える）
--   キッズ: 承認済みの質問と、承認済みの答え。自分の質問は承認前でも「まっている」として出す
--   大人:   承認済みの質問と、承認済みの答え（答えを書くため）。キッズ本人の名前は出さない
--   管理者: 管理画面で kids_questions を直接読む
CREATE OR REPLACE FUNCTION public.get_kids_board(p_workspace_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ws public.workspaces%ROWTYPE;
  v_kid boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_ws FROM public.workspaces WHERE slug = p_workspace_slug;
  IF NOT FOUND OR NOT public.is_workspace_member(v_ws.id, v_uid)
     OR NOT EXISTS (SELECT 1 FROM public.stations WHERE workspace_id = v_ws.id) THEN
    RETURN NULL;
  END IF;
  v_kid := public.is_station_kid(v_ws.id, v_uid);

  RETURN jsonb_build_object(
    'workspace', jsonb_build_object('id', v_ws.id, 'slug', v_ws.slug, 'name', v_ws.name),
    'is_kid', v_kid,
    'is_admin', public.is_workspace_admin(v_ws.id, v_uid),
    'stamps', CASE WHEN v_kid THEN (SELECT count(*) FROM public.kids_stamps WHERE workspace_id = v_ws.id AND user_id = v_uid) ELSE 0 END,
    'read_ids', CASE WHEN v_kid THEN coalesce((
      SELECT jsonb_agg(ref) FROM public.kids_stamps WHERE workspace_id = v_ws.id AND user_id = v_uid AND source = 'read'
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'questions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', q.id,
        'mine', q.asked_by = v_uid,
        'grade_label', q.grade_label,
        'question', q.question,
        'status', CASE WHEN q.asked_by = v_uid THEN q.status ELSE 'approved' END,
        'answer', CASE WHEN q.answer_status = 'approved' THEN q.answer ELSE NULL END,
        'answered_by', CASE WHEN q.answer_status = 'approved' THEN (
          SELECT coalesce(p.display_name, '会員') || coalesce('（' || sp.org || '）', '')
          FROM public.profiles p
          LEFT JOIN public.station_passports sp ON sp.workspace_id = v_ws.id AND sp.user_id = p.id
          WHERE p.id = q.answered_by
        ) ELSE NULL END,
        'answer_pending', q.answer_status = 'pending',
        'answered_by_me', q.answered_by = v_uid
      ) ORDER BY q.created_at DESC)
      FROM public.kids_questions q
      WHERE q.workspace_id = v_ws.id
        AND (q.status = 'approved' OR (q.asked_by = v_uid AND q.status = 'pending'))
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_kids_board(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_kids_board(text) TO authenticated;

-- キッズは DM を作れない・DM に入れられない（どの画面から作っても DB で止める）
CREATE OR REPLACE FUNCTION public.block_kids_dm()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ch public.channels%ROWTYPE;
BEGIN
  SELECT * INTO v_ch FROM public.channels WHERE id = NEW.channel_id;
  IF v_ch.is_dm AND public.is_station_kid(v_ch.workspace_id, NEW.user_id) THEN
    RAISE EXCEPTION 'kids cannot use direct messages' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_kids_dm ON public.channel_members;
CREATE TRIGGER trg_block_kids_dm
  BEFORE INSERT ON public.channel_members
  FOR EACH ROW EXECUTE FUNCTION public.block_kids_dm();

-- ---------- 6. 管理者用 ----------
-- 会員の種類を変える（キッズの登録もここ）
CREATE OR REPLACE FUNCTION public.admin_set_member_type(p_workspace_id uuid, p_user_id uuid, p_member_type text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_no integer;
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  IF p_member_type NOT IN ('corp', 'acad', 'youth', 'kids', 'support') THEN
    RAISE EXCEPTION 'invalid member type';
  END IF;
  IF NOT public.is_workspace_member(p_workspace_id, p_user_id) THEN
    RAISE EXCEPTION 'not a member';
  END IF;
  -- キッズにする人が DM に入っていたら先に知らせる（DM は自動では消さない）
  IF p_member_type = 'kids' AND EXISTS (
    SELECT 1 FROM public.channel_members cm JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.user_id = p_user_id AND c.workspace_id = p_workspace_id AND c.is_dm
  ) THEN
    RAISE EXCEPTION 'remove this member from direct messages first';
  END IF;

  UPDATE public.station_passports SET member_type = p_member_type, updated_at = now()
   WHERE workspace_id = p_workspace_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    -- パスポートがまだない人（子どもは運営が代わりに発行する）
    PERFORM pg_advisory_xact_lock(hashtext('station_passport_no:' || p_workspace_id::text));
    SELECT coalesce(max(member_no), 0) + 1 INTO v_no FROM public.station_passports WHERE workspace_id = p_workspace_id;
    INSERT INTO public.station_passports (workspace_id, user_id, member_no, member_type)
    VALUES (p_workspace_id, p_user_id, v_no, p_member_type);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_member_type(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_member_type(uuid, uuid, text) TO authenticated;

-- 入口QRのトークンを作り直す（古いQRは使えなくなる）
CREATE OR REPLACE FUNCTION public.rotate_station_checkin_token(p_workspace_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_workspace_admin(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'admin only';
  END IF;
  UPDATE public.station_secrets
     SET checkin_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
         updated_at = now()
   WHERE workspace_id = p_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rotate_station_checkin_token(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rotate_station_checkin_token(uuid) TO authenticated;

-- ---------- 7. コミュニティでキッズの名前と写真を伏せる ----------
-- get_station_people を差し替え: キッズ会員は、本人と管理者以外には「キッズ会員」とだけ見せる
CREATE OR REPLACE FUNCTION public.get_station_people(p_workspace_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ws public.workspaces%ROWTYPE;
  v_st public.stations%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Tokyo')::date;
  v_admin boolean;
BEGIN
  IF v_uid IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_ws FROM public.workspaces WHERE slug = p_workspace_slug;
  IF NOT FOUND OR NOT public.is_workspace_member(v_ws.id, v_uid) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_st FROM public.stations WHERE workspace_id = v_ws.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_admin := public.is_workspace_admin(v_ws.id, v_uid);

  RETURN jsonb_build_object(
    'workspace', jsonb_build_object('id', v_ws.id, 'slug', v_ws.slug, 'name', v_ws.name),
    'station', jsonb_build_object('title', v_st.title, 'building_name', v_st.building_name, 'areas', to_jsonb(v_st.areas)),
    'is_admin', v_admin,
    'labs', coalesce((
      SELECT jsonb_agg(jsonb_build_object('channel_id', r.channel_id, 'name', c.name, 'color', r.color) ORDER BY r.sort)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      WHERE r.workspace_id = v_ws.id AND r.role = 'lab'
    ), '[]'::jsonb),
    'people', coalesce((
      SELECT jsonb_agg(x.person ORDER BY x.no NULLS LAST, x.name)
      FROM (
        SELECT
          sp.member_no AS no,
          p.display_name AS name,
          CASE WHEN sp.member_type = 'kids' AND p.id <> v_uid AND NOT v_admin THEN
            jsonb_build_object(
              'user_id', p.id, 'display_name', 'キッズ会員', 'avatar_url', NULL, 'is_kid', true,
              'passport', jsonb_build_object('member_no', sp.member_no, 'org', NULL, 'member_type', 'kids', 'skill', NULL,
                                             'dream', NULL, 'status_message', NULL, 'lab_channel_ids', '[]'::jsonb, 'issued_at', sp.issued_at),
              'checkin', NULL
            )
          ELSE
            jsonb_build_object(
              'user_id', p.id,
              'display_name', p.display_name,
              'avatar_url', p.avatar_url,
              'is_kid', coalesce(sp.member_type = 'kids', false),
              'passport', CASE WHEN sp.user_id IS NULL THEN NULL ELSE jsonb_build_object(
                'member_no', sp.member_no, 'org', sp.org, 'member_type', sp.member_type,
                'skill', sp.skill, 'dream', sp.dream, 'status_message', sp.status_message,
                'lab_channel_ids', to_jsonb(sp.lab_channel_ids), 'issued_at', sp.issued_at
              ) END,
              'checkin', (
                SELECT jsonb_build_object('area', ci.area, 'checked_in_at', ci.checked_in_at)
                FROM public.station_checkins ci
                WHERE ci.workspace_id = v_ws.id AND ci.user_id = p.id
                  AND ci.checked_out_at IS NULL
                  AND (ci.checked_in_at AT TIME ZONE 'Asia/Tokyo')::date = v_today
                ORDER BY ci.checked_in_at DESC
                LIMIT 1
              )
            )
          END AS person
        FROM public.workspace_members wm
        JOIN public.profiles p ON p.id = wm.user_id
        LEFT JOIN public.station_passports sp ON sp.workspace_id = v_ws.id AND sp.user_id = p.id
        WHERE wm.workspace_id = v_ws.id
      ) x
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_station_people(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_station_people(text) TO authenticated;
