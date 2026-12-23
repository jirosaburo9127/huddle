-- ============================================================
-- 宇宙ワークスペース: アイディア市場
--
-- 参加者がアイディアを出し、ほかの参加者が「応援ポイント」で価値を付ける。
-- 価値が集まったアイディアに、企業会員が「うちで実現しませんか？」と声を掛けられる。
--
-- 内容:
--   1. station_ideas        … アイディア本体。出した時点の本文の指紋（sha256）と記録番号を残す。書き換え不可
--   2. station_idea_values  … 付けた価値（ポイント）。1人あたり日本時間の月ごとに 100pt まで
--   3. station_idea_offers  … 企業会員からの声掛け
--   4. create_station_idea() / give_idea_value() / offer_station_idea() / hide_station_idea()
--   5. get_idea_market()    … 画面用のデータを1回で返す
--
-- 書き込みはすべて RPC 経由（テーブルに INSERT/UPDATE ポリシーは置かない）。
-- ポイントはお金に換えない（資金決済法などに関わらないため）。
-- キッズ会員はアイディアを出せない・声を掛けられない（価値を付けるのは可）。
-- ============================================================

-- ---------- 1. アイディア ----------
CREATE TABLE IF NOT EXISTS public.station_ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  idea_no integer NOT NULL,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 60),
  body text CHECK (body IS NULL OR char_length(body) <= 1000),
  lab_channel_id uuid REFERENCES public.channels(id) ON DELETE SET NULL,
  -- 出した時点の「題＋本文」の sha256。あとで本文が同じか確かめられる
  content_hash text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idea_no)
);

CREATE INDEX IF NOT EXISTS station_ideas_ws_idx ON public.station_ideas (workspace_id, created_at DESC);

-- ---------- 2. 付けた価値 ----------
CREATE TABLE IF NOT EXISTS public.station_idea_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid NOT NULL REFERENCES public.station_ideas(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.stations(workspace_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  points integer NOT NULL CHECK (points BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS station_idea_values_idea_idx ON public.station_idea_values (idea_id);
CREATE INDEX IF NOT EXISTS station_idea_values_user_idx ON public.station_idea_values (workspace_id, user_id, created_at);

-- ---------- 3. 企業からの声掛け ----------
CREATE TABLE IF NOT EXISTS public.station_idea_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id uuid NOT NULL REFERENCES public.station_ideas(id) ON DELETE CASCADE,
  offered_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  org text NOT NULL CHECK (char_length(org) BETWEEN 1 AND 60),
  message text NOT NULL CHECK (char_length(message) BETWEEN 2 AND 300),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS station_idea_offers_idea_idx ON public.station_idea_offers (idea_id, created_at);

ALTER TABLE public.station_ideas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.station_idea_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.station_idea_offers ENABLE ROW LEVEL SECURITY;

-- 読むのは同じ WS の会員（非表示にしたアイディアは管理者だけ）
DROP POLICY IF EXISTS station_ideas_select ON public.station_ideas;
CREATE POLICY station_ideas_select ON public.station_ideas
  FOR SELECT USING (
    public.is_workspace_member(workspace_id, auth.uid())
    AND (status = 'open' OR public.is_workspace_admin(workspace_id, auth.uid()))
  );

DROP POLICY IF EXISTS station_idea_values_select ON public.station_idea_values;
CREATE POLICY station_idea_values_select ON public.station_idea_values
  FOR SELECT USING (public.is_workspace_member(workspace_id, auth.uid()));

DROP POLICY IF EXISTS station_idea_offers_select ON public.station_idea_offers;
CREATE POLICY station_idea_offers_select ON public.station_idea_offers
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.station_ideas i
    WHERE i.id = station_idea_offers.idea_id
      AND public.is_workspace_member(i.workspace_id, auth.uid())
  ));

-- 1人が1か月に配れるポイント
CREATE OR REPLACE FUNCTION public.station_idea_monthly_points()
RETURNS integer LANGUAGE sql IMMUTABLE AS $$ SELECT 100 $$;

-- その人が今月（日本時間）すでに使ったポイント
CREATE OR REPLACE FUNCTION public.station_idea_spent(p_workspace_id uuid, p_user_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(sum(points), 0)::integer
  FROM public.station_idea_values
  WHERE workspace_id = p_workspace_id
    AND user_id = p_user_id
    AND created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Tokyo') AT TIME ZONE 'Asia/Tokyo');
$$;

REVOKE ALL ON FUNCTION public.station_idea_spent(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- キッズ会員か
CREATE OR REPLACE FUNCTION public.station_is_kid(p_workspace_id uuid, p_user_id uuid)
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

REVOKE ALL ON FUNCTION public.station_is_kid(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ---------- 4-1. アイディアを出す ----------
CREATE OR REPLACE FUNCTION public.create_station_idea(
  p_workspace_id uuid, p_title text, p_body text, p_lab_channel_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_no integer;
  v_id uuid;
  v_at timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stations WHERE workspace_id = p_workspace_id)
     OR NOT public.is_workspace_member(p_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'not a station member';
  END IF;
  IF public.station_is_kid(p_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'kids cannot post ideas';
  END IF;
  IF char_length(v_title) < 2 OR char_length(v_title) > 60 THEN
    RAISE EXCEPTION 'title must be 2-60 characters';
  END IF;
  IF v_body IS NOT NULL AND char_length(v_body) > 1000 THEN
    RAISE EXCEPTION 'body too long';
  END IF;
  -- ラボはこの WS のラボの部屋だけ
  IF p_lab_channel_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.station_rooms
    WHERE channel_id = p_lab_channel_id AND workspace_id = p_workspace_id AND role = 'lab'
  ) THEN
    RAISE EXCEPTION 'invalid lab';
  END IF;
  -- 連投よけ: 1人1日5件まで
  IF (SELECT count(*) FROM public.station_ideas
      WHERE workspace_id = p_workspace_id AND author_id = v_uid AND created_at > now() - interval '1 day') >= 5 THEN
    RAISE EXCEPTION 'too many ideas today';
  END IF;

  -- 記録番号は WS ごとの連番。同時に出されても重ならないように WS 単位でロックする
  PERFORM pg_advisory_xact_lock(hashtext('station_idea_no:' || p_workspace_id::text));
  SELECT coalesce(max(idea_no), 0) + 1 INTO v_no FROM public.station_ideas WHERE workspace_id = p_workspace_id;

  INSERT INTO public.station_ideas (workspace_id, idea_no, author_id, title, body, lab_channel_id, content_hash, created_at)
  VALUES (
    p_workspace_id, v_no, v_uid, v_title, v_body, p_lab_channel_id,
    encode(sha256(convert_to(v_title || E'\n' || coalesce(v_body, ''), 'UTF8')), 'hex'),
    v_at
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id, 'idea_no', v_no);
END;
$$;

REVOKE ALL ON FUNCTION public.create_station_idea(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_station_idea(uuid, text, text, uuid) TO authenticated;

-- ---------- 4-2. 価値を付ける ----------
CREATE OR REPLACE FUNCTION public.give_idea_value(p_idea_id uuid, p_points integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_idea public.station_ideas%ROWTYPE;
  v_spent integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_points IS NULL OR p_points < 1 OR p_points > public.station_idea_monthly_points() THEN
    RAISE EXCEPTION 'invalid points';
  END IF;
  SELECT * INTO v_idea FROM public.station_ideas WHERE id = p_idea_id;
  IF NOT FOUND OR v_idea.status <> 'open' OR NOT public.is_workspace_member(v_idea.workspace_id, v_uid) THEN
    RAISE EXCEPTION 'idea not found';
  END IF;
  IF v_idea.author_id = v_uid THEN
    RAISE EXCEPTION 'cannot value own idea';
  END IF;

  -- 同じ人の同時押しで上限を超えないように、人ごとにロックしてから数える
  PERFORM pg_advisory_xact_lock(hashtext('station_idea_pts:' || v_idea.workspace_id::text || ':' || v_uid::text));
  v_spent := public.station_idea_spent(v_idea.workspace_id, v_uid);
  IF v_spent + p_points > public.station_idea_monthly_points() THEN
    RAISE EXCEPTION 'not enough points';
  END IF;

  INSERT INTO public.station_idea_values (idea_id, workspace_id, user_id, points)
  VALUES (v_idea.id, v_idea.workspace_id, v_uid, p_points);

  RETURN jsonb_build_object(
    'remaining', public.station_idea_monthly_points() - v_spent - p_points,
    'value', (SELECT coalesce(sum(points), 0) FROM public.station_idea_values WHERE idea_id = v_idea.id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.give_idea_value(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.give_idea_value(uuid, integer) TO authenticated;

-- ---------- 4-3. 企業からの声掛け ----------
-- 声を掛けられるのは、パスポートの会員種別が「企業」の人と管理者
CREATE OR REPLACE FUNCTION public.offer_station_idea(p_idea_id uuid, p_message text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_idea public.station_ideas%ROWTYPE;
  v_msg text := btrim(coalesce(p_message, ''));
  v_org text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  SELECT * INTO v_idea FROM public.station_ideas WHERE id = p_idea_id;
  IF NOT FOUND OR v_idea.status <> 'open' OR NOT public.is_workspace_member(v_idea.workspace_id, v_uid) THEN
    RAISE EXCEPTION 'idea not found';
  END IF;
  IF v_idea.author_id = v_uid THEN
    RAISE EXCEPTION 'cannot offer own idea';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM public.station_passports
       WHERE workspace_id = v_idea.workspace_id AND user_id = v_uid AND member_type = 'corp'
     ) AND NOT public.is_workspace_admin(v_idea.workspace_id, v_uid) THEN
    RAISE EXCEPTION 'only corporate members can offer';
  END IF;
  IF char_length(v_msg) < 2 OR char_length(v_msg) > 300 THEN
    RAISE EXCEPTION 'message must be 2-300 characters';
  END IF;
  -- 同じ人が同じアイディアに声を掛けるのは1日1回まで
  IF EXISTS (
    SELECT 1 FROM public.station_idea_offers
    WHERE idea_id = v_idea.id AND offered_by = v_uid AND created_at > now() - interval '1 day'
  ) THEN
    RAISE EXCEPTION 'already offered today';
  END IF;

  -- 名乗りはパスポートの所属。無ければ表示名
  SELECT coalesce(nullif(btrim(sp.org), ''), nullif(btrim(pr.display_name), ''), '企業会員')
    INTO v_org
  FROM public.profiles pr
  LEFT JOIN public.station_passports sp ON sp.user_id = pr.id AND sp.workspace_id = v_idea.workspace_id
  WHERE pr.id = v_uid;

  INSERT INTO public.station_idea_offers (idea_id, offered_by, org, message)
  VALUES (v_idea.id, v_uid, left(v_org, 60), v_msg)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.offer_station_idea(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_station_idea(uuid, text) TO authenticated;

-- ---------- 4-4. 運営が非表示にする / 戻す ----------
CREATE OR REPLACE FUNCTION public.hide_station_idea(p_idea_id uuid, p_hidden boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ws uuid;
BEGIN
  SELECT workspace_id INTO v_ws FROM public.station_ideas WHERE id = p_idea_id;
  IF v_ws IS NULL OR NOT public.is_workspace_admin(v_ws, auth.uid()) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;
  UPDATE public.station_ideas SET status = CASE WHEN p_hidden THEN 'hidden' ELSE 'open' END WHERE id = p_idea_id;
END;
$$;

REVOKE ALL ON FUNCTION public.hide_station_idea(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hide_station_idea(uuid, boolean) TO authenticated;

-- ---------- 5. 画面用データ ----------
-- 価値は付いたポイントの合計。hist は直近7日間（日本時間、古い順）に付いたポイント。
CREATE OR REPLACE FUNCTION public.get_idea_market(p_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_admin boolean;
  v_type text;
  v_today date := (now() AT TIME ZONE 'Asia/Tokyo')::date;
BEGIN
  IF v_uid IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.stations WHERE workspace_id = p_workspace_id)
     OR NOT public.is_workspace_member(p_workspace_id, v_uid) THEN
    RETURN NULL;
  END IF;
  v_admin := public.is_workspace_admin(p_workspace_id, v_uid);
  SELECT member_type INTO v_type FROM public.station_passports WHERE workspace_id = p_workspace_id AND user_id = v_uid;

  RETURN jsonb_build_object(
    'is_admin', v_admin,
    'member_type', v_type,
    'can_post', NOT coalesce(v_type = 'kids', false),
    'can_offer', coalesce(v_type = 'corp', false) OR v_admin,
    'monthly_points', public.station_idea_monthly_points(),
    'remaining', public.station_idea_monthly_points() - public.station_idea_spent(p_workspace_id, v_uid),
    'labs', coalesce((
      SELECT jsonb_agg(jsonb_build_object('channel_id', r.channel_id, 'name', c.name, 'color', r.color) ORDER BY r.sort, c.name)
      FROM public.station_rooms r JOIN public.channels c ON c.id = r.channel_id
      WHERE r.workspace_id = p_workspace_id AND r.role = 'lab'
    ), '[]'::jsonb),
    'ideas', coalesce((
      SELECT jsonb_agg(x.j ORDER BY x.created_at DESC)
      FROM (
        SELECT i.created_at, jsonb_build_object(
          'id', i.id,
          'idea_no', i.idea_no,
          'title', i.title,
          'body', i.body,
          'status', i.status,
          'lab_channel_id', i.lab_channel_id,
          'lab_name', lc.name,
          'content_hash', i.content_hash,
          'created_at', i.created_at,
          'author', jsonb_build_object(
            'id', i.author_id,
            'name', coalesce(nullif(btrim(pr.display_name), ''), '名前未設定'),
            'member_no', sp.member_no,
            'avatar_suit', sp.avatar_suit,
            'avatar_gear', sp.avatar_gear
          ),
          'value', coalesce(v.total, 0),
          'fans', coalesce(v.fans, 0),
          'week', coalesce(v.week, 0),
          'given_by_me', coalesce(v.mine, 0),
          'hist', (
            SELECT jsonb_agg(coalesce((
              SELECT sum(points) FROM public.station_idea_values vv
              WHERE vv.idea_id = i.id AND (vv.created_at AT TIME ZONE 'Asia/Tokyo')::date = d.day
            ), 0) ORDER BY d.day)
            FROM (SELECT (v_today - g)::date AS day FROM generate_series(0, 6) g) d
          ),
          'offers', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
              'id', o.id, 'org', o.org, 'message', o.message, 'created_at', o.created_at,
              'offered_by', o.offered_by
            ) ORDER BY o.created_at)
            FROM public.station_idea_offers o WHERE o.idea_id = i.id
          ), '[]'::jsonb)
        ) AS j
        FROM public.station_ideas i
        JOIN public.profiles pr ON pr.id = i.author_id
        LEFT JOIN public.station_passports sp ON sp.workspace_id = i.workspace_id AND sp.user_id = i.author_id
        LEFT JOIN public.channels lc ON lc.id = i.lab_channel_id
        LEFT JOIN LATERAL (
          SELECT sum(points) AS total,
                 count(DISTINCT user_id) AS fans,
                 sum(points) FILTER (WHERE created_at > now() - interval '7 days') AS week,
                 sum(points) FILTER (WHERE user_id = v_uid) AS mine
          FROM public.station_idea_values WHERE idea_id = i.id
        ) v ON true
        WHERE i.workspace_id = p_workspace_id
          AND (i.status = 'open' OR v_admin)
      ) x
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_idea_market(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_idea_market(uuid) TO authenticated;
