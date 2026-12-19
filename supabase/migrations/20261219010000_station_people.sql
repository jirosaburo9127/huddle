-- ============================================================
-- 宇宙ワークスペース 第2段階: 人とビル（パスポート・チェックイン・コミュニティ）
--
-- 内容:
--   1. stations.areas            … ビルのエリア（チェックイン時に選ぶ）
--   2. station_secrets           … 入口QR用のトークン（管理者だけが読める）
--   3. station_passports         … 宇宙パスポート（書き込みは RPC だけ）
--   4. station_checkins          … ビルの在館記録（書き込みは RPC だけ）
--   5. save_station_passport()   … パスポートの発行・更新（会員の種類は発行時だけ本人が選べる）
--   6. set_station_status()      … 「いまのひとこと」の更新
--   7. station_check_in() / station_check_out()
--   8. get_station_people()      … コミュニティ・チェックイン・パスポート画面用の一括取得
--
-- 在館の判定: checked_out_at が空 かつ 日本時間で今日チェックインしたもの。
--   チェックアウトし忘れても日付が変われば在館扱いから外れる（cron 不要）。
-- 会員の種類: kids は本人が選べない（子どもを装う／子どもが大人を装うのを防ぐ）。
--   発行後の種類の変更は管理者だけ（第4段階の管理画面で扱う）。
-- ============================================================

-- ---------- 1. エリア ----------
ALTER TABLE public.stations
  ADD COLUMN IF NOT EXISTS areas text[] NOT NULL DEFAULT ARRAY['1階 ひろば', '2階 ラボフロア', '3階 教室'];

-- ---------- 2. 入口QRのトークン ----------
-- stations は会員全員が読めるため、トークンは別テーブルにして管理者だけに見せる
CREATE TABLE IF NOT EXISTS public.station_secrets (
  workspace_id uuid PRIMARY KEY REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  checkin_token text NOT NULL DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.station_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS station_secrets_select ON public.station_secrets;
CREATE POLICY station_secrets_select ON public.station_secrets
  FOR SELECT USING (public.is_workspace_admin(workspace_id, auth.uid()));

-- 既存のステーションにもトークンを用意する
INSERT INTO public.station_secrets (workspace_id)
SELECT workspace_id FROM public.stations
ON CONFLICT (workspace_id) DO NOTHING;

-- ---------- 3. パスポート ----------
CREATE TABLE IF NOT EXISTS public.station_passports (
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  member_no integer NOT NULL,
  org text CHECK (org IS NULL OR char_length(org) <= 60),
  member_type text NOT NULL CHECK (member_type IN ('corp', 'acad', 'youth', 'kids', 'support')),
  skill text CHECK (skill IS NULL OR char_length(skill) <= 100),
  dream text CHECK (dream IS NULL OR char_length(dream) <= 200),
  status_message text CHECK (status_message IS NULL OR char_length(status_message) <= 40),
  lab_channel_ids uuid[] NOT NULL DEFAULT '{}',
  issued_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id),
  UNIQUE (workspace_id, member_no)
);

ALTER TABLE public.station_passports ENABLE ROW LEVEL SECURITY;

-- 読むのは同じ WS の会員。書き込みポリシーは置かない（RPC 経由のみ）
DROP POLICY IF EXISTS station_passports_select ON public.station_passports;
CREATE POLICY station_passports_select ON public.station_passports
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

-- ---------- 4. 在館記録 ----------
CREATE TABLE IF NOT EXISTS public.station_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  area text,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  checked_out_at timestamptz
);

CREATE INDEX IF NOT EXISTS station_checkins_open_idx
  ON public.station_checkins (workspace_id, user_id)
  WHERE checked_out_at IS NULL;

ALTER TABLE public.station_checkins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS station_checkins_select ON public.station_checkins;
CREATE POLICY station_checkins_select ON public.station_checkins
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

-- ---------- 5. パスポートの発行・更新 ----------
CREATE OR REPLACE FUNCTION public.save_station_passport(
  p_workspace_id uuid,
  p_org text,
  p_member_type text,
  p_skill text,
  p_dream text,
  p_lab_channel_ids uuid[]
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_labs uuid[];
  v_no integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stations WHERE workspace_id = p_workspace_id)
     OR NOT public.is_workspace_member(p_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'not a station member';
  END IF;

  -- 興味のあるラボは、この WS のラボだけに絞る（他 WS のチャンネル ID を混ぜられない）
  SELECT coalesce(array_agg(r.channel_id ORDER BY r.sort), '{}')
    INTO v_labs
  FROM public.station_rooms r
  WHERE r.workspace_id = p_workspace_id
    AND r.role = 'lab'
    AND r.channel_id = ANY (coalesce(p_lab_channel_ids, '{}'));

  -- 既に発行済みなら、会員の種類と番号はそのまま（種類の変更は管理者だけ）
  UPDATE public.station_passports
     SET org = nullif(btrim(p_org), ''),
         skill = nullif(btrim(p_skill), ''),
         dream = nullif(btrim(p_dream), ''),
         lab_channel_ids = v_labs,
         updated_at = now()
   WHERE workspace_id = p_workspace_id AND user_id = v_uid
  RETURNING member_no INTO v_no;

  IF FOUND THEN
    RETURN v_no;
  END IF;

  IF p_member_type IS NULL OR p_member_type NOT IN ('corp', 'acad', 'youth', 'support') THEN
    RAISE EXCEPTION 'invalid member type';
  END IF;

  -- 会員番号は WS ごとの連番。同時発行で番号がぶつからないよう WS 単位でロックする
  PERFORM pg_advisory_xact_lock(hashtext('station_passport_no:' || p_workspace_id::text));
  SELECT coalesce(max(member_no), 0) + 1 INTO v_no
  FROM public.station_passports WHERE workspace_id = p_workspace_id;

  INSERT INTO public.station_passports
    (workspace_id, user_id, member_no, org, member_type, skill, dream, lab_channel_ids)
  VALUES
    (p_workspace_id, v_uid, v_no, nullif(btrim(p_org), ''), p_member_type,
     nullif(btrim(p_skill), ''), nullif(btrim(p_dream), ''), v_labs);

  RETURN v_no;
END;
$$;

REVOKE ALL ON FUNCTION public.save_station_passport(uuid, text, text, text, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_station_passport(uuid, text, text, text, text, uuid[]) TO authenticated;

-- ---------- 6. いまのひとこと ----------
CREATE OR REPLACE FUNCTION public.set_station_status(p_workspace_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  UPDATE public.station_passports
     SET status_message = nullif(btrim(p_status), ''), updated_at = now()
   WHERE workspace_id = p_workspace_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'passport not issued';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_station_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_station_status(uuid, text) TO authenticated;

-- ---------- 7. チェックイン / チェックアウト ----------
-- 入口のQR（トークン入りURL）を開いた人だけがチェックインできる
CREATE OR REPLACE FUNCTION public.station_check_in(p_workspace_id uuid, p_token text, p_area text)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_areas text[];
  v_area text;
  v_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT public.is_workspace_member(p_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'not a station member';
  END IF;
  IF p_token IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.station_secrets
    WHERE workspace_id = p_workspace_id AND checkin_token = p_token
  ) THEN
    RAISE EXCEPTION 'invalid checkin code';
  END IF;

  SELECT areas INTO v_areas FROM public.stations WHERE workspace_id = p_workspace_id;
  v_area := CASE WHEN p_area = ANY (v_areas) THEN p_area ELSE NULL END;

  -- 前の在館記録が残っていれば閉じてから入れ直す（1人1件）
  UPDATE public.station_checkins
     SET checked_out_at = now()
   WHERE workspace_id = p_workspace_id AND user_id = v_uid AND checked_out_at IS NULL;

  INSERT INTO public.station_checkins (workspace_id, user_id, area)
  VALUES (p_workspace_id, v_uid, v_area)
  RETURNING checked_in_at INTO v_at;

  RETURN v_at;
END;
$$;

REVOKE ALL ON FUNCTION public.station_check_in(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.station_check_in(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.station_check_out(p_workspace_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  UPDATE public.station_checkins
     SET checked_out_at = now()
   WHERE workspace_id = p_workspace_id AND user_id = auth.uid() AND checked_out_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.station_check_out(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.station_check_out(uuid) TO authenticated;

-- ---------- 8. 人の一覧 ----------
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
    'station', jsonb_build_object('title', v_st.title, 'building_name', v_st.building_name, 'areas', to_jsonb(v_st.areas)),
    'is_admin', public.is_workspace_admin(v_ws.id, v_uid),
    'labs', coalesce((
      SELECT jsonb_agg(jsonb_build_object('channel_id', r.channel_id, 'name', c.name, 'color', r.color) ORDER BY r.sort)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      WHERE r.workspace_id = v_ws.id AND r.role = 'lab'
    ), '[]'::jsonb),
    'people', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', p.id,
        'display_name', p.display_name,
        'avatar_url', p.avatar_url,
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
      ) ORDER BY sp.member_no NULLS LAST, p.display_name)
      FROM public.workspace_members wm
      JOIN public.profiles p ON p.id = wm.user_id
      LEFT JOIN public.station_passports sp ON sp.workspace_id = v_ws.id AND sp.user_id = p.id
      WHERE wm.workspace_id = v_ws.id
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_station_people(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_station_people(text) TO authenticated;
