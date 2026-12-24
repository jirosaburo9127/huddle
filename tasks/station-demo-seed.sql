-- 宇宙WS(mie-space) の仮データ投入。デモ参加者は space-demo1〜6@example.com
-- 片付けは tasks/station-demo-cleanup.sql
BEGIN;
ALTER TABLE public.messages DISABLE TRIGGER "send-push-on-public-message",
  DISABLE TRIGGER trg_enforce_message_rate, DISABLE TRIGGER archive_link_on_message;
ALTER TABLE public.reactions DISABLE TRIGGER trigger_reaction_push, DISABLE TRIGGER trg_enforce_reaction_rate;

CREATE FUNCTION pg_temp.m(p_ch uuid, p_u uuid, p_txt text, p_ago interval, p_parent uuid DEFAULT NULL,
  p_status text DEFAULT NULL, p_why text DEFAULT NULL, p_due text DEFAULT NULL, p_decision boolean DEFAULT false)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.messages (channel_id, user_id, content, created_at, parent_id, status, is_decision, decision_why, decision_due, decision_marked_at)
  VALUES (p_ch, p_u, p_txt, now() - p_ago, p_parent, p_status, p_decision, p_why, p_due, CASE WHEN p_decision THEN now() - p_ago END)
  RETURNING id $$;
CREATE FUNCTION pg_temp.r(p_msg uuid, p_u uuid, p_e text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.reactions (message_id, user_id, emoji) VALUES (p_msg, p_u, p_e) $$;

DO $$
DECLARE
  ws uuid := '7356c3f0-d430-4169-a090-444ef2e23b04';
  u1 uuid := '39041123-588c-4c53-a046-6d10e791c889'; -- 中村 さくら(企業)
  u2 uuid := 'a4676895-8b09-4124-89f1-2c6dc67fb564'; -- 田中 航(大学)
  u3 uuid := '67724655-74e7-4f85-8209-d7b85f8918fb'; -- 鈴木 ひなた(高校生)
  u4 uuid := '17e30279-dbf1-4d4b-b688-72ad5c8eb3c5'; -- 佐藤 健一(運営)
  u5 uuid := 'f3de8878-bca6-428f-84b5-d0172ae6116e'; -- 伊藤 美咲(企業)
  u6 uuid := '9a080674-6654-4551-b371-f14029bc5df6'; -- 山本 陽太(教員)
  c_gen  uuid := '32c10dfe-642e-4b2b-a857-df505ba50914';
  c_food uuid := '113aec9c-93ab-47a2-9fb9-6c22cd3fa065';
  c_med  uuid := 'f7967d78-d2f2-43b6-baba-3496a4caf192';
  c_agri uuid := '3c18a790-1b53-48d1-8e0c-22ccc56fa08a';
  c_edu  uuid := '689f4d97-e61b-4483-abaa-8e7dca302c0a';
  c_base uuid := '350b7347-91bb-4409-8da5-2d49b118df54';
  us uuid[]; u uuid; c uuid; x uuid; y uuid; i1 uuid; i2 uuid; i3 uuid; p uuid; ev uuid;
BEGIN
  us := ARRAY[u1,u2,u3,u4,u5,u6];
  FOREACH u IN ARRAY us LOOP
    INSERT INTO public.workspace_members (workspace_id, user_id, role, joined_at) VALUES (ws, u, 'member', now() - interval '7 days');
    FOREACH c IN ARRAY ARRAY[c_gen,c_food,c_med,c_agri,c_edu,c_base] LOOP
      INSERT INTO public.channel_members (channel_id, user_id, joined_at, last_read_at) VALUES (c, u, now() - interval '7 days', now());
    END LOOP;
  END LOOP;

  INSERT INTO public.station_passports (workspace_id, user_id, member_no, org, member_type, skill, dream, status_message, lab_channel_ids, issued_at, avatar_suit, avatar_gear) VALUES
   (ws,u1,1,'伊勢食品（仮）','corp','商品開発・食品の試作','三重の食材を宇宙ステーションの食卓に','伊勢茶の試作中',ARRAY[c_food,c_agri],now()-interval '7 days','#E8833A','antenna'),
   (ws,u2,2,'三重大学（仮）','acad','衛星データの解析','宇宙から三重の畑を見守る','実習田の画像集め',ARRAY[c_agri,c_edu],now()-interval '7 days','#5B8DEF','fin'),
   (ws,u3,3,'県立高校 2年（仮）','youth','プログラミング・絵','宇宙の仕事につく','勉強会たのしみ',ARRAY[c_edu,c_food],now()-interval '6 days','#E2607A','antenna'),
   (ws,u4,4,'ステーション運営事務局（仮）','support','場づくり・イベント運営','三重を宇宙の入口にする','交流会の準備中',ARRAY[c_edu],now()-interval '7 days','#3FBF8A','none'),
   (ws,u5,5,'鈴鹿メディカル（仮）','corp','医療機器・見守りサービス','宇宙の体調管理を地域の見守りに','センサー比較表を作成中',ARRAY[c_med],now()-interval '6 days','#9C7BEA','fin'),
   (ws,u6,6,'県立農業高校 教員（仮）','acad','米・茶の栽培指導','生徒と宇宙の農業をやってみる','実習田の準備',ARRAY[c_agri,c_food],now()-interval '5 days','#E0B43C','antenna');

  -- ひろば
  x := pg_temp.m(c_gen,u4,'三重 宇宙プラットフォームのひろばです。はじめましての方は、ここで自己紹介をどうぞ。',interval '6 days 3 hours');
  PERFORM pg_temp.r(x,u1,'👍'); PERFORM pg_temp.r(x,u2,'👍'); PERFORM pg_temp.r(x,u3,'❤️');
  x := pg_temp.m(c_gen,u1,'伊勢食品の中村です。宇宙食ラボに入りました。地元の食材を宇宙に持っていく話がしたくて参加しました。よろしくお願いします。',interval '6 days 1 hour');
  PERFORM pg_temp.r(x,u4,'🙏');
  x := pg_temp.m(c_gen,u2,'三重大学で衛星データの研究をしている田中です。農業ラボで、畑の様子を宇宙から見る話をしています。',interval '5 days 6 hours');
  x := pg_temp.m(c_gen,u3,'高校2年の鈴木です。宇宙の勉強がしたくて来ました。教育ラボにいます！',interval '5 days 2 hours');
  PERFORM pg_temp.r(x,u4,'❤️'); PERFORM pg_temp.r(x,u6,'👍');
  PERFORM pg_temp.m(c_gen,u4,'ようこそ！教育ラボの勉強会が1月からはじまります。ぜひ来てください。',interval '5 days 1 hour',x);
  PERFORM pg_temp.m(c_gen,u5,'鈴鹿メディカルの伊藤です。医療×宇宙ラボで、宇宙での体調管理の話をしています。',interval '4 days 5 hours');
  PERFORM pg_temp.m(c_gen,u6,'農業高校で教員をしている山本です。生徒と一緒に衛星データを使ってみたいです。',interval '4 days 2 hours');
  x := pg_temp.m(c_gen,u4,'1月8日（金）18時から、1階ひろばで交流会をします。参加できる人は、予定の「参加」を押してください。',interval '2 days 4 hours');
  PERFORM pg_temp.r(x,u1,'了解しました！'); PERFORM pg_temp.r(x,u2,'👍');
  INSERT INTO public.events (message_id, channel_id, created_by, title, start_at, location, attendee_ids)
   VALUES (x, c_gen, u4, '新年の交流会', '2027-01-08 18:00+09', '1階 ひろば', ARRAY[u1,u2,u3,u6]);
  PERFORM pg_temp.m(c_gen,u1,'交流会の試食用に、伊勢茶のフリーズドライを持っていきます。',interval '1 day 3 hours');
  x := pg_temp.m(c_gen,u4,'交流会は毎月第2金曜に定例にします。',interval '3 hours',NULL,NULL,'毎回日程を決める手間を省き、初めての人も来やすくするため',NULL,true);
  PERFORM pg_temp.r(x,u5,'👍'); PERFORM pg_temp.r(x,u6,'ありがとうございます！');

  -- ラボ｜宇宙食
  PERFORM pg_temp.m(c_food,u1,'宇宙食ラボの最初の話題です。三重の食材で、宇宙食にできそうなものを出し合いませんか。',interval '5 days 4 hours');
  x := pg_temp.m(c_food,u3,'伊勢うどんはどうですか？ やわらかいので食べやすそうです。',interval '5 days 2 hours');
  PERFORM pg_temp.r(x,u1,'❤️');
  PERFORM pg_temp.m(c_food,u1,'いいですね。汁が飛ばないように、とろみを付けるのが課題になりそうです。',interval '5 days 1 hour',x);
  PERFORM pg_temp.m(c_food,u5,'医療の立場からいうと、宇宙では塩分を控えめにする必要があります。味付けは相談させてください。',interval '4 days 3 hours');
  PERFORM pg_temp.m(c_food,u1,'伊勢茶のフリーズドライを試作しています。お湯で戻したときの香りを確かめているところです。',interval '3 days 2 hours',NULL,'in_progress');
  PERFORM pg_temp.m(c_food,u2,'試作の写真があれば、こちらにも見せてください。',interval '2 days 5 hours');
  x := pg_temp.m(c_food,u1,'最初の試作は「伊勢茶」と「伊勢うどん」の2品に絞ります。',interval '1 day 2 hours',NULL,NULL,'地元で知られていて、宇宙で食べやすい形にしやすいため','3月末',true);
  PERFORM pg_temp.r(x,u3,'👍'); PERFORM pg_temp.r(x,u6,'👍');
  PERFORM pg_temp.m(c_food,u6,'農業高校の茶畑の茶葉も使えるか、生徒と相談してみます。',interval '5 hours');

  -- ラボ｜医療×宇宙
  PERFORM pg_temp.m(c_med,u5,'医療×宇宙ラボです。宇宙飛行士の体調管理の技術を、地域の高齢者の見守りに使えないか考えています。',interval '6 days 2 hours');
  PERFORM pg_temp.m(c_med,u2,'宇宙では骨や筋肉が弱りやすいと聞きました。同じ課題が高齢の方にもありますね。',interval '5 days 3 hours');
  PERFORM pg_temp.m(c_med,u5,'手首に付ける体調センサーの比較表を作っています。今週中に共有します。',interval '3 days 4 hours',NULL,'in_progress');
  PERFORM pg_temp.m(c_med,u4,'比較表ができたら、ひろばでも紹介させてください。',interval '2 days 6 hours');
  x := pg_temp.m(c_med,u5,'まずは鈴鹿市内の介護施設1か所で、見守りセンサーを試しに使ってもらいます。',interval '1 day 1 hour',NULL,NULL,'小さく始めて、使う人の声を先に集めるため','2月中',true);
  PERFORM pg_temp.r(x,u4,'👍');
  x := pg_temp.m(c_med,u3,'このテーマを、高校の課題研究にしてもいいですか？',interval '2 hours');
  PERFORM pg_temp.m(c_med,u5,'もちろんです。施設の見学にも一緒に行きましょう。',interval '1 hour',x);

  -- ラボ｜衛星データ×農業
  PERFORM pg_temp.m(c_agri,u2,'衛星データ×農業ラボです。人工衛星の画像で、田んぼや茶畑の育ち具合を見る方法を試しています。',interval '6 days 4 hours');
  PERFORM pg_temp.m(c_agri,u6,'農業高校の実習田で試せます。去年の収穫量の記録もあります。',interval '5 days 5 hours');
  PERFORM pg_temp.m(c_agri,u2,'助かります。収穫量と衛星画像を並べると、どこまで当たるか確かめられます。',interval '4 days 6 hours');
  PERFORM pg_temp.m(c_agri,u1,'茶畑の育ち具合がわかると、お茶の仕入れの計画にも使えそうです。',interval '3 days 5 hours');
  PERFORM pg_temp.m(c_agri,u2,'実習田の過去3年分の衛星画像を集めています。',interval '2 days 3 hours',NULL,'in_progress');
  x := pg_temp.m(c_agri,u6,'春の田植えから、実習田で衛星データと現地の記録を毎週つき合わせます。',interval '1 day 4 hours',NULL,NULL,'衛星で見た結果と実際の様子がどこまで合うかを確かめるため','4月から',true);
  PERFORM pg_temp.r(x,u2,'❤️'); PERFORM pg_temp.r(x,u1,'👍');
  x := pg_temp.m(c_agri,u3,'衛星の画像って、どこで見られるんですか？',interval '4 hours');
  PERFORM pg_temp.m(c_agri,u2,'無料で見られるサイトがあります。今度の勉強会で使い方を紹介しますね。',interval '3 hours',x);

  -- ラボ｜教育
  PERFORM pg_temp.m(c_edu,u4,'教育ラボです。子どもや学生が、宇宙を身近に感じられる場をつくります。',interval '6 days 5 hours');
  PERFORM pg_temp.m(c_edu,u3,'高校生向けに、宇宙の仕事をしている人の話を聞く会があったらうれしいです。',interval '5 days 4 hours');
  PERFORM pg_temp.m(c_edu,u6,'農業高校にも出前授業に来てもらえると助かります。',interval '4 days 4 hours');
  PERFORM pg_temp.m(c_edu,u2,'大学の研究室見学なら、すぐに受け入れられます。',interval '3 days 3 hours');
  PERFORM pg_temp.m(c_edu,u4,'1月の勉強会の内容を考えています。テーマの希望があれば書いてください。',interval '2 days 2 hours',NULL,'in_progress');
  x := pg_temp.m(c_edu,u4,'第1回の勉強会のテーマは「人工衛星で地球を見る」にします。講師は田中さんです。',interval '1 day 5 hours',NULL,NULL,'参加希望が一番多く、画像を見ながら楽しめるため','1月16日',true);
  PERFORM pg_temp.r(x,u3,'❤️'); PERFORM pg_temp.r(x,u2,'了解しました！');
  INSERT INTO public.events (message_id, channel_id, created_by, title, start_at, location, attendee_ids)
   VALUES (x, c_edu, u4, '勉強会「人工衛星で地球を見る」', '2027-01-16 14:00+09', '3階 教室', ARRAY[u2,u3,u6]);
  PERFORM pg_temp.m(c_edu,u3,'楽しみです！ 友だちも誘っていいですか？',interval '3 hours');

  -- チーム基地
  PERFORM pg_temp.m(c_base,u4,'チーム基地です。ラボから生まれたチームの活動を、ここで共有します。',interval '5 days 6 hours');
  PERFORM pg_temp.m(c_base,u1,'宇宙食ラボで「伊勢茶チーム」をつくる準備をしています。メンバー募集中です。',interval '3 days 1 hour');
  PERFORM pg_temp.m(c_base,u6,'生徒2人と一緒に参加したいです。',interval '2 days 1 hour');
  PERFORM pg_temp.m(c_base,u4,'チームができたら、ステーションマップに惑星として表示されます。',interval '1 day 6 hours');
  PERFORM pg_temp.m(c_base,u5,'医療ラボでも、見守りセンサーのチームを考えています。',interval '6 hours');

  -- 在館（今日のチェックイン）
  INSERT INTO public.station_checkins (workspace_id, user_id, area, checked_in_at) VALUES
   (ws,u4,'1階 ひろば',greatest(now()-interval '2 hours', (date_trunc('day', now() AT TIME ZONE 'Asia/Tokyo') AT TIME ZONE 'Asia/Tokyo'))),
   (ws,u2,'2階 ラボフロア',greatest(now()-interval '1 hour', (date_trunc('day', now() AT TIME ZONE 'Asia/Tokyo') AT TIME ZONE 'Asia/Tokyo'))),
   (ws,u3,'3階 教室',now());

  -- 打ち上げ申請（賛同 4/10）
  INSERT INTO public.lab_proposals (workspace_id, theme, description, proposed_by, created_at)
   VALUES (ws,'宇宙×観光','星空や宇宙の施設をめぐる、三重ならではの観光を考えるラボ',u1,now()-interval '3 days') RETURNING id INTO p;
  INSERT INTO public.lab_proposal_supports (proposal_id, user_id, created_at) VALUES
   (p,u1,now()-interval '3 days'),(p,u2,now()-interval '2 days'),(p,u4,now()-interval '1 day'),(p,u6,now()-interval '5 hours');

  -- アイディア市場
  INSERT INTO public.station_ideas (workspace_id, idea_no, author_id, title, body, lab_channel_id, content_hash, created_at)
   VALUES (ws,1,u3,'宇宙でチョコレートを作ったらどうなる？','重力がない場所でチョコを固めると、形や口どけが変わるかもしれません。宇宙で作ったチョコをおみやげにできたら面白いと思いました。',c_food,
    encode(sha256(convert_to('宇宙でチョコレートを作ったらどうなる？'||E'\n'||'重力がない場所でチョコを固めると、形や口どけが変わるかもしれません。宇宙で作ったチョコをおみやげにできたら面白いと思いました。','UTF8')),'hex'), now()-interval '5 days')
   RETURNING id INTO i1;
  INSERT INTO public.station_ideas (workspace_id, idea_no, author_id, title, body, lab_channel_id, content_hash, created_at)
   VALUES (ws,2,u6,'茶畑の育ち具合を衛星で毎週お知らせ','衛星画像から茶畑の育ち具合を読み取り、農家さんに毎週お知らせします。摘み取りの時期を決めやすくなります。',c_agri,
    encode(sha256(convert_to('茶畑の育ち具合を衛星で毎週お知らせ'||E'\n'||'衛星画像から茶畑の育ち具合を読み取り、農家さんに毎週お知らせします。摘み取りの時期を決めやすくなります。','UTF8')),'hex'), now()-interval '4 days')
   RETURNING id INTO i2;
  INSERT INTO public.station_ideas (workspace_id, idea_no, author_id, title, body, lab_channel_id, content_hash, created_at)
   VALUES (ws,3,u5,'宇宙の体調センサーで高齢者を見守る','宇宙飛行士の体調を見る技術を、ひとり暮らしの高齢者の見守りに使います。家族が離れていても安心できます。',c_med,
    encode(sha256(convert_to('宇宙の体調センサーで高齢者を見守る'||E'\n'||'宇宙飛行士の体調を見る技術を、ひとり暮らしの高齢者の見守りに使います。家族が離れていても安心できます。','UTF8')),'hex'), now()-interval '2 days')
   RETURNING id INTO i3;
  INSERT INTO public.station_idea_values (idea_id, workspace_id, user_id, points, created_at) VALUES
   (i1,ws,u1,30,now()-interval '4 days'),(i1,ws,u2,10,now()-interval '3 days'),(i1,ws,u5,20,now()-interval '1 day'),(i1,ws,u6,10,now()-interval '3 hours'),(i1,ws,u4,10,now()-interval '1 hour'),
   (i2,ws,u1,30,now()-interval '3 days'),(i2,ws,u2,30,now()-interval '2 days'),(i2,ws,u4,10,now()-interval '5 hours'),
   (i3,ws,u3,10,now()-interval '1 day'),(i3,ws,u4,20,now()-interval '2 hours'),(i3,ws,u6,5,now()-interval '1 hour');
  INSERT INTO public.station_idea_offers (idea_id, offered_by, org, message, created_at) VALUES
   (i1,u1,'伊勢食品（仮）','うちで実現しませんか？ 試作用のチョコと工場の設備を用意できます。まずは地上で試作してみましょう。',now()-interval '20 hours');
END $$;

ALTER TABLE public.messages ENABLE TRIGGER "send-push-on-public-message",
  ENABLE TRIGGER trg_enforce_message_rate, ENABLE TRIGGER archive_link_on_message;
ALTER TABLE public.reactions ENABLE TRIGGER trigger_reaction_push, ENABLE TRIGGER trg_enforce_reaction_rate;
COMMIT;
