-- ============================================================
-- 宇宙ワークスペース（ステーション表示）第1段階: 土台
--
-- 目的:
--   「三重 宇宙プラットフォーム」のように stations に行がある WS だけで、
--   チャンネルを惑星として描く「ステーションマップ」を有効にする。
--   既存テーブル（channels / messages / events）には列を足さず、
--   宇宙用の情報は station_* テーブルだけに持つ。stations に行がない WS は
--   これまでと何も変わらない。
--
-- 内容:
--   1. is_workspace_admin()      … owner/admin 判定ヘルパー（今後の承認系で共通利用）
--   2. stations                  … WS 単位の宇宙設定（行がある＝有効）
--   3. station_rooms             … チャンネル→惑星の対応（hub/lab/team・色・親ラボ）
--   4. get_station_map()         … マップ表示用データを1回で返す RPC
--   5. join_station_room()       … 未参加の公開ルームに自分で入る RPC
--   6. toggle_event_attendance() … 予定への参加を自分の分だけ切り替える RPC
--      （既存の update_event は本文を書き換えて edited_at も更新するため使わない）
-- ============================================================

-- ---------- 1. 管理者判定ヘルパー ----------
CREATE OR REPLACE FUNCTION public.is_workspace_admin(p_workspace_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = p_workspace_id
      AND user_id = p_user_id
      AND role IN ('owner', 'admin')
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_workspace_admin(uuid, uuid) TO authenticated;

-- ---------- 2. stations ----------
CREATE TABLE IF NOT EXISTS public.stations (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '宇宙ステーション',
  building_name text NOT NULL DEFAULT '拠点ビル',
  operator_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stations_select ON public.stations;
CREATE POLICY stations_select ON public.stations
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

-- 作成・削除は SQL（運営作業）でのみ行う。画面からは管理者が更新だけできる
DROP POLICY IF EXISTS stations_update ON public.stations;
CREATE POLICY stations_update ON public.stations
  FOR UPDATE USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

-- ---------- 3. station_rooms ----------
CREATE TABLE IF NOT EXISTS public.station_rooms (
  channel_id uuid PRIMARY KEY REFERENCES public.channels(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('hub', 'lab', 'team')),
  color text NOT NULL DEFAULT '#FF8A3D' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  description text CHECK (description IS NULL OR char_length(description) <= 200),
  -- team の場合だけ、所属するラボ（role='lab' のルーム）を指す
  parent_channel_id uuid REFERENCES public.channels(id) ON DELETE SET NULL,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS station_rooms_workspace_idx ON public.station_rooms(workspace_id);
CREATE INDEX IF NOT EXISTS station_rooms_parent_idx ON public.station_rooms(parent_channel_id);

-- チャンネルと親ラボが同じ WS に属していることを保証する
CREATE OR REPLACE FUNCTION public.station_rooms_check_workspace()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.channels
    WHERE id = NEW.channel_id AND workspace_id = NEW.workspace_id AND NOT is_dm
  ) THEN
    RAISE EXCEPTION 'station room channel must belong to the workspace';
  END IF;
  IF NEW.parent_channel_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.station_rooms
    WHERE channel_id = NEW.parent_channel_id AND workspace_id = NEW.workspace_id AND role = 'lab'
  ) THEN
    RAISE EXCEPTION 'parent must be a lab room in the same workspace';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS station_rooms_check_workspace ON public.station_rooms;
CREATE TRIGGER station_rooms_check_workspace
  BEFORE INSERT OR UPDATE ON public.station_rooms
  FOR EACH ROW EXECUTE FUNCTION public.station_rooms_check_workspace();

ALTER TABLE public.station_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS station_rooms_select ON public.station_rooms;
CREATE POLICY station_rooms_select ON public.station_rooms
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

DROP POLICY IF EXISTS station_rooms_insert ON public.station_rooms;
CREATE POLICY station_rooms_insert ON public.station_rooms
  FOR INSERT WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

DROP POLICY IF EXISTS station_rooms_update ON public.station_rooms;
CREATE POLICY station_rooms_update ON public.station_rooms
  FOR UPDATE USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

DROP POLICY IF EXISTS station_rooms_delete ON public.station_rooms;
CREATE POLICY station_rooms_delete ON public.station_rooms
  FOR DELETE USING (public.is_workspace_admin(workspace_id, auth.uid()));

-- ---------- 4. get_station_map ----------
-- マップ表示に必要なものを1回で返す。
--   - 未参加の公開ルームは「名前・説明・人数」だけ返し、会話の中身は返さない
--   - 非公開ルームは参加者にだけ返す
--   - 予定・決定事項・進行中は、参加中のルームの分だけ
CREATE OR REPLACE FUNCTION public.get_station_map(p_workspace_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ws public.workspaces%ROWTYPE;
  v_station public.stations%ROWTYPE;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO v_ws FROM public.workspaces WHERE slug = p_workspace_slug;
  IF NOT FOUND OR NOT public.is_workspace_member(v_ws.id, v_uid) THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_station FROM public.stations WHERE workspace_id = v_ws.id;
  IF NOT FOUND THEN
    RETURN NULL; -- ステーション未設定の WS
  END IF;

  WITH rooms AS (
    SELECT
      r.channel_id, r.role, r.color, r.description, r.parent_channel_id, r.sort, r.created_at,
      c.name, c.slug, c.is_private,
      cm.user_id IS NOT NULL AS is_member,
      cm.last_read_at
    FROM public.station_rooms r
    JOIN public.channels c ON c.id = r.channel_id
    LEFT JOIN public.channel_members cm ON cm.channel_id = r.channel_id AND cm.user_id = v_uid
    WHERE r.workspace_id = v_ws.id
      AND NOT COALESCE(c.is_archived, false)
      AND (NOT c.is_private OR cm.user_id IS NOT NULL)
  ),
  member_rooms AS (
    SELECT channel_id FROM rooms WHERE is_member
  )
  SELECT jsonb_build_object(
    'workspace', jsonb_build_object('id', v_ws.id, 'name', v_ws.name, 'slug', v_ws.slug),
    'station', jsonb_build_object(
      'title', v_station.title,
      'building_name', v_station.building_name,
      'operator_name', v_station.operator_name
    ),
    'is_admin', public.is_workspace_admin(v_ws.id, v_uid),
    'rooms', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'channel_id', rm.channel_id,
        'name', rm.name,
        'slug', rm.slug,
        'role', rm.role,
        'color', rm.color,
        'description', rm.description,
        'parent_channel_id', rm.parent_channel_id,
        'sort', rm.sort,
        'is_private', rm.is_private,
        'is_member', rm.is_member,
        'member_count', (SELECT count(*) FROM public.channel_members x WHERE x.channel_id = rm.channel_id),
        'team_count', (
          SELECT count(*) FROM public.station_rooms t
          JOIN public.channels tc ON tc.id = t.channel_id
          WHERE t.parent_channel_id = rm.channel_id AND t.role = 'team' AND NOT COALESCE(tc.is_archived, false)
        ),
        'unread_count', CASE WHEN rm.is_member THEN (
          SELECT count(*) FROM public.messages m
          WHERE m.channel_id = rm.channel_id
            AND m.user_id <> v_uid
            AND m.deleted_at IS NULL
            AND m.system_event IS NULL
            AND (rm.last_read_at IS NULL OR m.created_at > rm.last_read_at)
        ) ELSE 0 END,
        'last_message', CASE WHEN rm.is_member THEN (
          SELECT jsonb_build_object('content', left(m.content, 120), 'created_at', m.created_at)
          FROM public.messages m
          WHERE m.channel_id = rm.channel_id AND m.deleted_at IS NULL AND m.system_event IS NULL
          ORDER BY m.created_at DESC LIMIT 1
        ) ELSE NULL END,
        -- 直近に投稿した人（最大4人）。惑星のまわりに顔を出す
        'recent_people', CASE WHEN rm.is_member THEN COALESCE((
          SELECT jsonb_agg(jsonb_build_object('name', p.display_name, 'avatar_url', p.avatar_url))
          FROM (
            SELECT m.user_id, max(m.created_at) AS last_at
            FROM public.messages m
            WHERE m.channel_id = rm.channel_id AND m.deleted_at IS NULL AND m.system_event IS NULL
              AND m.created_at > now() - interval '30 days'
            GROUP BY m.user_id
            ORDER BY last_at DESC
            LIMIT 4
          ) u
          JOIN public.profiles p ON p.id = u.user_id
          WHERE NOT COALESCE(p.is_bot, false)
        ), '[]'::jsonb) ELSE '[]'::jsonb END
      ) ORDER BY rm.sort, rm.created_at)
      FROM rooms rm
    ), '[]'::jsonb),
    'events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id,
        'title', e.title,
        'start_at', e.start_at,
        'location', e.location,
        'channel_id', e.channel_id,
        'going_count', COALESCE(array_length(e.attendee_ids, 1), 0),
        'i_am_going', v_uid = ANY(COALESCE(e.attendee_ids, '{}'::uuid[]))
      ) ORDER BY e.start_at)
      FROM (
        SELECT * FROM public.events
        WHERE channel_id IN (SELECT channel_id FROM member_rooms)
          AND start_at >= now() - interval '3 hours'
          AND start_at < now() + interval '60 days'
        ORDER BY start_at
        LIMIT 6
      ) e
    ), '[]'::jsonb),
    'decisions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id, 'channel_id', d.channel_id, 'content', left(d.content, 200),
        'at', COALESCE(d.decision_marked_at, d.created_at)
      ) ORDER BY COALESCE(d.decision_marked_at, d.created_at) DESC)
      FROM (
        SELECT * FROM public.messages
        WHERE channel_id IN (SELECT channel_id FROM member_rooms)
          AND is_decision AND deleted_at IS NULL
        ORDER BY COALESCE(decision_marked_at, created_at) DESC
        LIMIT 30
      ) d
    ), '[]'::jsonb),
    'ideas', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'channel_id', i.channel_id, 'content', left(i.content, 200), 'at', i.created_at
      ) ORDER BY i.created_at DESC)
      FROM (
        SELECT * FROM public.messages
        WHERE channel_id IN (SELECT channel_id FROM member_rooms)
          AND status = 'in_progress' AND NOT COALESCE(is_decision, false) AND deleted_at IS NULL
        ORDER BY created_at DESC
        LIMIT 30
      ) i
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_station_map(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_station_map(text) TO authenticated;

-- ---------- 5. join_station_room ----------
-- channel_members の INSERT ポリシーに頼らず、
-- 「同じ WS のメンバーが、非公開でないステーションのルームに入る」場合だけ許す
CREATE OR REPLACE FUNCTION public.join_station_room(p_channel_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ws uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT r.workspace_id INTO v_ws
  FROM public.station_rooms r
  JOIN public.channels c ON c.id = r.channel_id
  WHERE r.channel_id = p_channel_id
    AND NOT c.is_private
    AND NOT COALESCE(c.is_archived, false);

  IF v_ws IS NULL OR NOT public.is_workspace_member(v_ws, v_uid) THEN
    RAISE EXCEPTION 'cannot join this room';
  END IF;

  INSERT INTO public.channel_members (channel_id, user_id)
  VALUES (p_channel_id, v_uid)
  ON CONFLICT DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.join_station_room(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_station_room(uuid) TO authenticated;

-- ---------- 6. toggle_event_attendance ----------
-- 自分の参加だけを追加/削除する。予定の本文や edited_at は触らない。
-- 戻り値: 切り替え後に参加しているか
CREATE OR REPLACE FUNCTION public.toggle_event_attendance(p_event_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_event public.events%ROWTYPE;
  v_going boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO v_event FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_event.channel_id IS NULL
     OR NOT public.is_channel_member(v_event.channel_id, v_uid) THEN
    RAISE EXCEPTION 'event not found';
  END IF;

  v_going := v_uid = ANY(COALESCE(v_event.attendee_ids, '{}'::uuid[]));

  UPDATE public.events
  SET attendee_ids = CASE
    WHEN v_going THEN array_remove(COALESCE(attendee_ids, '{}'::uuid[]), v_uid)
    ELSE array_append(COALESCE(attendee_ids, '{}'::uuid[]), v_uid)
  END
  WHERE id = p_event_id;

  RETURN NOT v_going;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_event_attendance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_event_attendance(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
