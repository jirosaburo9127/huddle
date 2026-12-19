-- ============================================================
-- Huddle 全体: 会員・チャンネルの RLS の穴を塞ぐ（2026-12-19 セキュリティ監査 P0）
--
-- 穴:
--   1. workspace_members_insert が WITH CHECK (user_id = auth.uid()) だけ
--      → ログインした誰でも、任意の WS に role='owner' で自分を追加できた
--   2. channel_members_insert が WITH CHECK (true)
--      → 誰でも非公開チャンネルに自分（や他人）を追加してメッセージを読めた
--   3. channels_update_icon が列の制限なし・WITH CHECK なし
--      → 参加者なら is_dm / is_private / workspace_id / created_by まで書き換えられた
--   4. channels_insert が WITH CHECK (auth.uid() IS NOT NULL) だけ → 他人の WS にチャンネルを作れた
--   5. workspace_members_delete が「同じ WS の会員なら誰でも、誰でも消せる」→ オーナーも外せた
--
-- 直し方:
--   1. 画面からの workspace_members への INSERT を禁止。参加は accept_invitation（招待トークンを検証、既存）だけ。
--      WS の作成は create_workspace_with_owner（作成者を owner にして #general も作る）にまとめる
--   2. channel_members の INSERT は次のどれかだけ:
--        a. 公開チャンネル（非公開・DM でない）に自分で入る
--        b. チャンネルの作成者が、同じ WS の会員を入れる（DM・非公開チャンネルの新規作成）
--        c. DM 以外のチャンネルの参加者が、同じ WS の会員を入れる（メンバー追加画面）
--      いずれも「入る人が同じ WS の会員」であることが必須
--   3. 画面から channels を UPDATE できるのは icon_url だけ（列の権限）。名前・設定の変更は既存 RPC が行う
--   4. channels の INSERT は、自分が会員の WS に、作成者=自分 のときだけ
--   5. workspace_members の DELETE は「自分が抜ける」か「管理者が owner 以外を外す」だけ
--
-- SECURITY DEFINER の RPC（accept_invitation / create_channel_with_member(s) / join_station_room 等）は
-- RLS を通らないので、この変更の影響を受けない。
-- ============================================================

-- ---------- 1. ワークスペースへの参加 ----------
DROP POLICY IF EXISTS workspace_members_insert ON public.workspace_members;

-- WS をつくる（作成者を owner にして #general を作る）。今までの画面の処理（workspaces と workspace_members を
-- 直接 INSERT → create_channel_with_member）を1つにまとめたもの
CREATE OR REPLACE FUNCTION public.create_workspace_with_owner(p_name text, p_slug text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_slug text := btrim(coalesce(p_slug, ''));
  v_ws_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'workspace name must be 1-80 characters';
  END IF;
  IF v_slug !~ '^[a-z0-9][a-z0-9-]{0,62}$' THEN
    RAISE EXCEPTION 'invalid workspace slug';
  END IF;
  -- 1人が1日につくれる WS の数を抑える（乱造防止）
  IF (SELECT count(*) FROM public.workspace_members wm JOIN public.workspaces w ON w.id = wm.workspace_id
      WHERE wm.user_id = v_uid AND wm.role = 'owner' AND w.created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'too many workspaces today';
  END IF;

  INSERT INTO public.workspaces (name, slug) VALUES (v_name, v_slug) RETURNING id INTO v_ws_id;
  INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES (v_ws_id, v_uid, 'owner');
  -- #general（作成者が自動で参加）
  PERFORM public.create_channel_with_member(v_ws_id, 'general', 'general', false);
  RETURN v_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace_with_owner(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_workspace_with_owner(text, text) TO authenticated;

-- ---------- 5. 会員を外す ----------
DROP POLICY IF EXISTS workspace_members_delete ON public.workspace_members;
CREATE POLICY workspace_members_delete ON public.workspace_members
  FOR DELETE USING (
    user_id = auth.uid()
    OR (role <> 'owner' AND public.is_workspace_admin(workspace_id, auth.uid()))
  );

-- ---------- 2. チャンネルへの追加 ----------
-- RLS の中で channel_members を読むと再帰するので、判定は SECURITY DEFINER 関数で行う
CREATE OR REPLACE FUNCTION public.can_add_channel_member(p_channel_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.channels c
    WHERE c.id = p_channel_id
      AND auth.uid() IS NOT NULL
      AND NOT c.is_archived
      AND public.is_workspace_member(c.workspace_id, auth.uid())
      AND public.is_workspace_member(c.workspace_id, p_user_id)
      AND (
        -- a. 公開チャンネルに自分で入る
        (p_user_id = auth.uid() AND NOT c.is_private AND NOT c.is_dm)
        -- b. 作成者が入れる（DM・非公開チャンネルをつくった直後のメンバー追加）
        OR c.created_by = auth.uid()
        -- c. DM 以外で、すでに参加している人が入れる（メンバー追加画面）
        OR (NOT c.is_dm AND EXISTS (
              SELECT 1 FROM public.channel_members cm
              WHERE cm.channel_id = c.id AND cm.user_id = auth.uid()))
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_add_channel_member(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_add_channel_member(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS channel_members_insert ON public.channel_members;
CREATE POLICY channel_members_insert ON public.channel_members
  FOR INSERT WITH CHECK (public.can_add_channel_member(channel_id, user_id));

-- ---------- 4. チャンネルをつくる ----------
DROP POLICY IF EXISTS channels_insert ON public.channels;
CREATE POLICY channels_insert ON public.channels
  FOR INSERT WITH CHECK (
    created_by = auth.uid()
    AND public.is_workspace_member(workspace_id, auth.uid())
  );

-- ---------- 3. チャンネルの変更 ----------
-- 画面から変えられる列は icon_url だけにする（ほかは RPC 経由）
REVOKE UPDATE ON public.channels FROM anon, authenticated;
GRANT UPDATE (icon_url) ON public.channels TO authenticated;

DROP POLICY IF EXISTS channels_update_icon ON public.channels;
CREATE POLICY channels_update_icon ON public.channels
  FOR UPDATE
  USING (public.is_channel_member(id, auth.uid()))
  WITH CHECK (public.is_channel_member(id, auth.uid()));
