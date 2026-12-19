-- ============================================================
-- 宇宙ワークスペース: セキュリティ監査（2026-12-19, app-security-guardian）の指摘のうち、ステーション内で直せるもの
--
--   P1-3  キッズの正体・在館場所が station_passports / station_checkins の直接 SELECT で会員全員に見えた
--         → 他人の行は読ませない（本人と管理者だけ）。他人の情報は伏せる処理つきの RPC からだけ返す
--         → 在館人数はマップ用 RPC get_station_here_count で返す
--         → is_station_kid / is_workspace_admin を anon から呼べないようにする
--   P1-4  承認待ちの回答を別の大人が承認直前に差し替えられた
--         → 承認待ちの回答は本人以外は上書きできない。承認は「画面で見た回答の時刻」と一致したときだけ
--   P2-5  非公開チャンネルを部屋にした場合に名前・予定名が公開ページ・年表・通信に出うる
--         → 集計から非公開チャンネルを除く
--   P2-6  通信の AI 実行に回数の上限がなかった → 下書き1件につき3回まで
--   (P0-2 のキッズ部分) 大人が「2人だけの非公開チャンネル」にキッズを入れ、DM に切り替えられた
--         → キッズを非公開チャンネルに入れられるのは管理者だけ（本人の独り言は除く）
--         → キッズが入っているチャンネルを DM / 非公開に切り替えられない
-- ============================================================

-- ---------- P1-3 ----------
DROP POLICY IF EXISTS station_passports_select ON public.station_passports;
CREATE POLICY station_passports_select ON public.station_passports
  FOR SELECT USING (user_id = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()));

DROP POLICY IF EXISTS station_checkins_select ON public.station_checkins;
CREATE POLICY station_checkins_select ON public.station_checkins
  FOR SELECT USING (user_id = auth.uid() OR public.is_workspace_admin(workspace_id, auth.uid()));

-- マップの「ビルに N人」用（判定は get_station_people と同じ: 未チェックアウト かつ 日本時間で今日）
CREATE OR REPLACE FUNCTION public.get_station_here_count(p_workspace_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN public.is_workspace_member(p_workspace_id, auth.uid()) THEN (
    SELECT count(DISTINCT ci.user_id)::integer FROM public.station_checkins ci
    WHERE ci.workspace_id = p_workspace_id
      AND ci.checked_out_at IS NULL
      AND (ci.checked_in_at AT TIME ZONE 'Asia/Tokyo')::date = (now() AT TIME ZONE 'Asia/Tokyo')::date
  ) ELSE 0 END;
$$;

REVOKE ALL ON FUNCTION public.get_station_here_count(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_station_here_count(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.is_station_kid(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_station_kid(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.is_workspace_admin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_workspace_admin(uuid, uuid) TO authenticated;

-- ---------- P1-4 ----------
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
  -- 承認待ちの回答は、書いた本人しか直せない（承認直前のすり替えを防ぐ）
  IF v_q.answer_status = 'pending' AND v_q.answered_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'another answer is waiting for review';
  END IF;
  IF char_length(v_a) < 2 OR char_length(v_a) > 600 THEN
    RAISE EXCEPTION 'answer must be 2-600 characters';
  END IF;
  UPDATE public.kids_questions
     SET answer = v_a, answered_by = v_uid, answer_status = 'pending', answered_at = clock_timestamp()
   WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.answer_kids_question(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.answer_kids_question(uuid, text) TO authenticated;

-- 承認は「スタッフが画面で見た回答（の時刻）」と一致するときだけ。違えばエラーにして見直してもらう
DROP FUNCTION IF EXISTS public.review_kids_question(uuid, text, boolean);
CREATE OR REPLACE FUNCTION public.review_kids_question(p_id uuid, p_target text, p_approve boolean, p_expected_answered_at timestamptz DEFAULT NULL)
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
    UPDATE public.kids_questions SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END
     WHERE id = p_id AND status = 'pending';
  ELSIF p_target = 'answer' THEN
    UPDATE public.kids_questions
       SET answer_status = CASE WHEN p_approve THEN 'approved' ELSE 'none' END,
           answer = CASE WHEN p_approve THEN answer ELSE NULL END,
           answered_by = CASE WHEN p_approve THEN answered_by ELSE NULL END
     WHERE id = p_id AND answer_status = 'pending'
       AND p_expected_answered_at IS NOT NULL AND answered_at = p_expected_answered_at;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'answer changed, please reload';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid target';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.review_kids_question(uuid, text, boolean, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_kids_question(uuid, text, boolean, timestamptz) TO authenticated;

-- ---------- P2-5: 非公開チャンネルを集計から除く ----------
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
      'labs', (SELECT count(*) FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
               WHERE r.workspace_id = v_ws.id AND r.role = 'lab' AND NOT c.is_private),
      'teams', (SELECT count(*) FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
                WHERE r.workspace_id = v_ws.id AND r.role = 'team' AND NOT c.is_private),
      'members', (SELECT count(*) FROM public.workspace_members WHERE workspace_id = v_ws.id)
    ),
    'planets', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'channel_id', r.channel_id, 'name', c.name, 'role', r.role, 'color', r.color,
        'team_count', (SELECT count(*) FROM public.station_rooms t JOIN public.channels tc ON tc.id = t.channel_id
                       WHERE t.parent_channel_id = r.channel_id AND t.role = 'team' AND NOT tc.is_private)
      ) ORDER BY r.sort)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      WHERE r.workspace_id = v_ws.id AND r.role IN ('hub', 'lab') AND NOT c.is_archived AND NOT c.is_private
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

CREATE OR REPLACE FUNCTION public.get_station_timeline(p_workspace_slug text)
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

  RETURN jsonb_build_object(
    'workspace', jsonb_build_object('id', v_ws.id, 'slug', v_ws.slug, 'name', v_ws.name),
    'station', jsonb_build_object('title', v_st.title, 'created_at', v_st.created_at),
    'rooms', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'channel_id', r.channel_id, 'name', c.name, 'slug', c.slug, 'role', r.role, 'color', r.color,
        'parent_channel_id', r.parent_channel_id, 'created_at', r.created_at
      ) ORDER BY r.sort, r.created_at)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      WHERE r.workspace_id = v_ws.id AND NOT c.is_archived AND NOT c.is_private
    ), '[]'::jsonb),
    'launches', coalesce((
      SELECT jsonb_agg(jsonb_build_object('theme', p.theme, 'channel_id', p.launched_channel_id, 'launched_at', p.launched_at) ORDER BY p.launched_at)
      FROM public.lab_proposals p
      WHERE p.workspace_id = v_ws.id AND p.status = 'launched'
    ), '[]'::jsonb),
    'decisions', coalesce((
      SELECT jsonb_agg(d ORDER BY d->>'at')
      FROM (
        SELECT jsonb_build_object('id', m.id, 'channel_id', m.channel_id, 'content', left(m.content, 200),
                                  'at', coalesce(m.decision_marked_at, m.created_at)) AS d
        FROM public.messages m
        JOIN public.station_rooms r ON r.channel_id = m.channel_id
        JOIN public.channels c ON c.id = m.channel_id
        WHERE r.workspace_id = v_ws.id AND m.is_decision AND m.deleted_at IS NULL AND NOT c.is_private
        ORDER BY coalesce(m.decision_marked_at, m.created_at) DESC
        LIMIT 500
      ) x
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_station_timeline(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_station_timeline(text) TO authenticated;

-- 通信の下書き: 予定・チームも非公開チャンネルを除く（関数全体を差し替え。それ以外は 20261219030000 と同じ）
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
      WHERE r.workspace_id = p_workspace_id AND r.role = 'team' AND r.created_at >= v_from AND NOT c.is_private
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
        JOIN public.channels c ON c.id = e.channel_id
        WHERE r.workspace_id = p_workspace_id AND NOT c.is_private
          AND e.start_at >= now() AND e.start_at < now() + interval '21 days'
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

-- ---------- P2-6: AI の実行回数 ----------
ALTER TABLE public.station_newsletters
  ADD COLUMN IF NOT EXISTS ai_runs integer NOT NULL DEFAULT 0;

-- ---------- P0-2 のうちキッズ保護の部分 ----------
-- キッズを非公開チャンネル（DM を含む）に入れられるのは管理者だけ。DM はだれでも不可。
-- 例外: 本人の独り言チャンネル、auth.uid() が無いシステム処理（DM 以外）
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
  IF NOT FOUND OR NOT public.is_station_kid(v_ch.workspace_id, NEW.user_id) THEN
    RETURN NEW;
  END IF;
  IF v_ch.is_dm THEN
    RAISE EXCEPTION 'kids cannot use direct messages' USING ERRCODE = 'P0001';
  END IF;
  IF v_ch.is_private
     AND NOT v_ch.is_hitorigoto
     AND auth.uid() IS NOT NULL
     AND NOT public.is_workspace_admin(v_ch.workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'only admins can add kids to private channels' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- キッズが入っているチャンネルを、あとから DM / 非公開に切り替えさせない（管理者が非公開にするのは可。DM 化は不可）
CREATE OR REPLACE FUNCTION public.block_kids_channel_flip()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.is_dm AND NOT OLD.is_dm) OR (NEW.is_private AND NOT OLD.is_private) OR NEW.workspace_id <> OLD.workspace_id THEN
    IF EXISTS (
      SELECT 1 FROM public.channel_members cm
      WHERE cm.channel_id = NEW.id AND public.is_station_kid(OLD.workspace_id, cm.user_id)
    ) AND (
      NEW.is_dm AND NOT OLD.is_dm
      OR NEW.workspace_id <> OLD.workspace_id
      OR auth.uid() IS NULL
      OR NOT public.is_workspace_admin(OLD.workspace_id, auth.uid())
    ) THEN
      RAISE EXCEPTION 'this channel has kids members' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_kids_channel_flip ON public.channels;
CREATE TRIGGER trg_block_kids_channel_flip
  BEFORE UPDATE OF is_dm, is_private, workspace_id ON public.channels
  FOR EACH ROW EXECUTE FUNCTION public.block_kids_channel_flip();
