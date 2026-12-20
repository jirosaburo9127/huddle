-- 宇宙ワークスペース: 会員のアバター（宇宙飛行士の宇宙服の色と頭の装備）を持つ（2026-12-20）
-- ラボの部屋の「部屋の様子」や会話の吹き出しで、顔写真の代わりに出す。胸の番号は会員番号
ALTER TABLE public.station_passports
  ADD COLUMN IF NOT EXISTS avatar_suit text NOT NULL DEFAULT '#5B8DEF',
  ADD COLUMN IF NOT EXISTS avatar_gear text NOT NULL DEFAULT 'antenna';

ALTER TABLE public.station_passports DROP CONSTRAINT IF EXISTS station_passports_avatar_suit_check;
ALTER TABLE public.station_passports ADD CONSTRAINT station_passports_avatar_suit_check
  CHECK (avatar_suit IN ('#5B8DEF', '#3FBF8A', '#9C7BEA', '#E8833A', '#E0B43C', '#E2607A'));
ALTER TABLE public.station_passports DROP CONSTRAINT IF EXISTS station_passports_avatar_gear_check;
ALTER TABLE public.station_passports ADD CONSTRAINT station_passports_avatar_gear_check
  CHECK (avatar_gear IN ('antenna', 'fin', 'none'));

-- 自分のアバターを変える（パスポートを発行済みの人だけ）
CREATE OR REPLACE FUNCTION public.set_station_avatar(p_workspace_id uuid, p_suit text, p_gear text)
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
     SET avatar_suit = p_suit, avatar_gear = p_gear, updated_at = now()
   WHERE workspace_id = p_workspace_id AND user_id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'passport not issued';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_station_avatar(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_station_avatar(uuid, text, text) TO authenticated;

-- get_station_people のパスポートにアバターを足す（それ以外は 20261219030000 の定義のまま）
CREATE OR REPLACE FUNCTION public.get_station_people(p_workspace_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
                                             'dream', NULL, 'status_message', NULL, 'lab_channel_ids', '[]'::jsonb, 'issued_at', sp.issued_at,
                                             'avatar_suit', sp.avatar_suit, 'avatar_gear', sp.avatar_gear),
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
                'lab_channel_ids', to_jsonb(sp.lab_channel_ids), 'issued_at', sp.issued_at,
                'avatar_suit', sp.avatar_suit, 'avatar_gear', sp.avatar_gear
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
$function$;
