-- 宇宙ワークスペースの公開ページを「ログインした人だけ」にする（2026-12-20 オーナー指示）
-- 画面側は proxy で /p/ を認証必須に戻した。DB 側も未ログイン（anon）からは呼べないようにする
REVOKE EXECUTE ON FUNCTION public.get_public_station(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_station(text) TO authenticated;
