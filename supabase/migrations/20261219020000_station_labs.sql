-- ============================================================
-- 宇宙ワークスペース 第3段階: ラボとチーム（打ち上げ申請・チーム・年表）
--
-- 内容:
--   1. stations.launch_goal       … 打ち上げに必要な賛同の人数（既定 10）
--   2. lab_proposals / lab_proposal_supports … ラボの提案と賛同（書き込みは RPC だけ）
--   3. team_stories               … チームの物語（紹介動画の各話。登録は管理者のみ・画面は第4段階）
--   4. create_lab_proposal()      … 提案（提案者は自動で賛同に入る）
--   5. toggle_lab_support()       … 賛同の切り替え。目標に届いたらその場でラボを打ち上げる
--   6. create_station_team()      … ラボの中にチームをつくる（惑星の成長に反映）
--   7. get_station_timeline()     … 年表用のデータ
--
-- 打ち上げは提案行を FOR UPDATE でロックしてから数えるので、同時に賛同されても
-- チャンネルは1回だけ作られる。打ち上げ後の賛同取り消しはできない。
-- ============================================================

-- ---------- 1. 打ち上げの目標人数 ----------
ALTER TABLE public.stations
  ADD COLUMN IF NOT EXISTS launch_goal integer NOT NULL DEFAULT 10
  CHECK (launch_goal BETWEEN 2 AND 100);

-- ---------- 2. 提案と賛同 ----------
CREATE TABLE IF NOT EXISTS public.lab_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  theme text NOT NULL CHECK (char_length(theme) BETWEEN 2 AND 30),
  description text CHECK (description IS NULL OR char_length(description) <= 200),
  proposed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'launched')),
  launched_channel_id uuid REFERENCES public.channels(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  launched_at timestamptz
);

CREATE INDEX IF NOT EXISTS lab_proposals_ws_idx ON public.lab_proposals (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.lab_proposal_supports (
  proposal_id uuid NOT NULL REFERENCES public.lab_proposals(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_id)
);

ALTER TABLE public.lab_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_proposal_supports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lab_proposals_select ON public.lab_proposals;
CREATE POLICY lab_proposals_select ON public.lab_proposals
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

DROP POLICY IF EXISTS lab_proposal_supports_select ON public.lab_proposal_supports;
CREATE POLICY lab_proposal_supports_select ON public.lab_proposal_supports
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.lab_proposals p
    WHERE p.id = lab_proposal_supports.proposal_id
      AND public.is_workspace_member(p.workspace_id, auth.uid())
  ));

-- ---------- 3. チームの物語 ----------
CREATE TABLE IF NOT EXISTS public.team_stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES public.station_rooms(channel_id) ON DELETE CASCADE,
  episode_no integer NOT NULL CHECK (episode_no BETWEEN 1 AND 99),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'scheduled', 'published')),
  status_note text CHECK (status_note IS NULL OR char_length(status_note) <= 30),
  video_url text CHECK (video_url IS NULL OR video_url ~ '^https://'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel_id, episode_no)
);

ALTER TABLE public.team_stories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS team_stories_select ON public.team_stories;
CREATE POLICY team_stories_select ON public.team_stories
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.station_rooms r
    WHERE r.channel_id = team_stories.channel_id
      AND public.is_workspace_member(r.workspace_id, auth.uid())
  ));

DROP POLICY IF EXISTS team_stories_admin_write ON public.team_stories;
CREATE POLICY team_stories_admin_write ON public.team_stories
  FOR ALL USING (EXISTS (
    SELECT 1 FROM public.station_rooms r
    WHERE r.channel_id = team_stories.channel_id
      AND public.is_workspace_admin(r.workspace_id, auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.station_rooms r
    WHERE r.channel_id = team_stories.channel_id
      AND public.is_workspace_admin(r.workspace_id, auth.uid())
  ));

-- ---------- 共通: 新しい惑星の色 ----------
-- まだ使われていない色を順に選ぶ（全部使われていれば数で回す）
CREATE OR REPLACE FUNCTION public.station_next_color(p_workspace_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH palette(color, ord) AS (
    VALUES ('#FF6F91', 1), ('#5EC8C0', 2), ('#F7A35C', 3), ('#9AA8FF', 4), ('#E3D26F', 5), ('#7AD8F0', 6), ('#F2C14E', 7), ('#8BE28B', 8)
  )
  SELECT coalesce(
    (SELECT p.color FROM palette p
      WHERE NOT EXISTS (SELECT 1 FROM public.station_rooms r WHERE r.workspace_id = p_workspace_id AND upper(r.color) = p.color)
      ORDER BY p.ord LIMIT 1),
    (SELECT p.color FROM palette p
      WHERE p.ord = 1 + (SELECT count(*) FROM public.station_rooms r WHERE r.workspace_id = p_workspace_id) % 8)
  );
$$;

REVOKE ALL ON FUNCTION public.station_next_color(uuid) FROM PUBLIC, anon, authenticated;

-- 共通: チャンネル slug（WS 内で一意）
CREATE OR REPLACE FUNCTION public.station_new_slug(p_prefix text)
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = public, pg_temp
AS $$
  SELECT p_prefix || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
$$;

REVOKE ALL ON FUNCTION public.station_new_slug(text) FROM PUBLIC, anon, authenticated;

-- ---------- 4. 提案 ----------
CREATE OR REPLACE FUNCTION public.create_lab_proposal(p_workspace_id uuid, p_theme text, p_description text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_theme text := btrim(coalesce(p_theme, ''));
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stations WHERE workspace_id = p_workspace_id)
     OR NOT public.is_workspace_member(p_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'not a station member';
  END IF;
  IF char_length(v_theme) < 2 OR char_length(v_theme) > 30 THEN
    RAISE EXCEPTION 'theme must be 2-30 characters';
  END IF;
  -- 1人が同時に出せる提案は3つまで（発射台が埋まらないように）
  IF (SELECT count(*) FROM public.lab_proposals
      WHERE workspace_id = p_workspace_id AND proposed_by = v_uid AND status = 'open') >= 3 THEN
    RAISE EXCEPTION 'too many open proposals';
  END IF;

  INSERT INTO public.lab_proposals (workspace_id, theme, description, proposed_by)
  VALUES (p_workspace_id, v_theme, nullif(btrim(p_description), ''), v_uid)
  RETURNING id INTO v_id;

  INSERT INTO public.lab_proposal_supports (proposal_id, user_id) VALUES (v_id, v_uid);
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_lab_proposal(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_lab_proposal(uuid, text, text) TO authenticated;

-- ---------- 5. 賛同と打ち上げ ----------
CREATE OR REPLACE FUNCTION public.toggle_lab_support(p_proposal_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_p public.lab_proposals%ROWTYPE;
  v_goal integer;
  v_count integer;
  v_supported boolean;
  v_channel_id uuid;
  v_slug text;
  v_name text;
  v_hub uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO v_p FROM public.lab_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF NOT FOUND OR NOT public.is_workspace_member(v_p.workspace_id, v_uid) THEN
    RAISE EXCEPTION 'proposal not found';
  END IF;
  IF v_p.status <> 'open' THEN
    RAISE EXCEPTION 'already launched';
  END IF;

  IF EXISTS (SELECT 1 FROM public.lab_proposal_supports WHERE proposal_id = v_p.id AND user_id = v_uid) THEN
    DELETE FROM public.lab_proposal_supports WHERE proposal_id = v_p.id AND user_id = v_uid;
    v_supported := false;
  ELSE
    INSERT INTO public.lab_proposal_supports (proposal_id, user_id) VALUES (v_p.id, v_uid);
    v_supported := true;
  END IF;

  SELECT count(*) INTO v_count FROM public.lab_proposal_supports WHERE proposal_id = v_p.id;
  SELECT launch_goal INTO v_goal FROM public.stations WHERE workspace_id = v_p.workspace_id;

  IF v_count < v_goal THEN
    RETURN jsonb_build_object('supported', v_supported, 'count', v_count, 'launched', false);
  END IF;

  -- 打ち上げ: ラボのチャンネル・惑星・メンバー（賛同した人全員）を作り、ひろばに知らせる
  v_name := 'ラボ｜' || v_p.theme;
  v_slug := public.station_new_slug('lab');
  INSERT INTO public.channels (workspace_id, name, slug, is_private, created_by, topic)
  VALUES (v_p.workspace_id, v_name, v_slug, false, v_p.proposed_by, v_p.description)
  RETURNING id INTO v_channel_id;

  INSERT INTO public.channel_members (channel_id, user_id)
  SELECT v_channel_id, s.user_id FROM public.lab_proposal_supports s WHERE s.proposal_id = v_p.id
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  INSERT INTO public.station_rooms (channel_id, workspace_id, role, color, description, sort)
  VALUES (
    v_channel_id, v_p.workspace_id, 'lab', public.station_next_color(v_p.workspace_id),
    left(v_p.description, 200),
    coalesce((SELECT max(sort) FROM public.station_rooms WHERE workspace_id = v_p.workspace_id AND role = 'lab'), 0) + 10
  );

  UPDATE public.lab_proposals
     SET status = 'launched', launched_channel_id = v_channel_id, launched_at = now()
   WHERE id = v_p.id;

  SELECT r.channel_id INTO v_hub FROM public.station_rooms r
  WHERE r.workspace_id = v_p.workspace_id AND r.role = 'hub'
  ORDER BY r.sort LIMIT 1;
  IF v_hub IS NOT NULL THEN
    INSERT INTO public.messages (channel_id, user_id, content, system_event)
    VALUES (v_hub, v_p.proposed_by,
            '新しいラボ「' || v_name || '」が打ち上げに成功しました。賛同した' || v_count || '人で出発します。',
            'lab_launched');
  END IF;

  RETURN jsonb_build_object('supported', v_supported, 'count', v_count, 'launched', true, 'channel_slug', v_slug);
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_lab_support(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_lab_support(uuid) TO authenticated;

-- ---------- 6. チームをつくる ----------
CREATE OR REPLACE FUNCTION public.create_station_team(p_lab_channel_id uuid, p_name text, p_description text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_lab public.station_rooms%ROWTYPE;
  v_name text := btrim(coalesce(p_name, ''));
  v_channel_id uuid;
  v_slug text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  SELECT * INTO v_lab FROM public.station_rooms WHERE channel_id = p_lab_channel_id AND role = 'lab';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'lab not found';
  END IF;
  -- ラボに参加している人だけがチームをつくれる
  IF NOT EXISTS (SELECT 1 FROM public.channel_members WHERE channel_id = p_lab_channel_id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'join the lab first';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 30 THEN
    RAISE EXCEPTION 'name must be 2-30 characters';
  END IF;

  v_slug := public.station_new_slug('team');
  INSERT INTO public.channels (workspace_id, name, slug, is_private, created_by, topic)
  VALUES (v_lab.workspace_id, 'チーム｜' || v_name, v_slug, false, v_uid, nullif(btrim(p_description), ''))
  RETURNING id INTO v_channel_id;

  INSERT INTO public.channel_members (channel_id, user_id) VALUES (v_channel_id, v_uid)
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  INSERT INTO public.station_rooms (channel_id, workspace_id, role, color, description, parent_channel_id, sort)
  VALUES (
    v_channel_id, v_lab.workspace_id, 'team', v_lab.color, left(nullif(btrim(p_description), ''), 200), v_lab.channel_id,
    coalesce((SELECT max(sort) FROM public.station_rooms WHERE parent_channel_id = v_lab.channel_id), v_lab.sort) + 1
  );

  INSERT INTO public.messages (channel_id, user_id, content, system_event)
  VALUES (p_lab_channel_id, v_uid, 'チーム「' || v_name || '」が誕生しました。', 'team_born');

  RETURN v_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.create_station_team(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_station_team(uuid, text, text) TO authenticated;

-- ---------- 7. 年表 ----------
-- 決定事項はステーションの部屋（公開チャンネル）のものだけ。表示用に新しい順 500 件まで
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
      WHERE r.workspace_id = v_ws.id AND NOT c.is_archived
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
