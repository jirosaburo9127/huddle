// アイディア市場（get_idea_market の戻り値）の型と表示用の小さな処理

export type IdeaOffer = {
  id: string;
  org: string;
  message: string;
  created_at: string;
  offered_by: string;
};

export type Idea = {
  id: string;
  idea_no: number;
  title: string;
  body: string | null;
  status: "open" | "hidden";
  lab_channel_id: string | null;
  lab_name: string | null;
  content_hash: string;
  created_at: string;
  author: {
    id: string;
    name: string;
    member_no: number | null;
    avatar_suit: string | null;
    avatar_gear: string | null;
  };
  value: number;
  fans: number;
  week: number;
  given_by_me: number;
  // 直近7日間（日本時間、古い順）に付いたポイント
  hist: number[];
  offers: IdeaOffer[];
};

export type IdeaMarketData = {
  is_admin: boolean;
  member_type: string | null;
  can_post: boolean;
  can_offer: boolean;
  monthly_points: number;
  remaining: number;
  labs: { channel_id: string; name: string; color: string }[];
  ideas: Idea[];
};

// 「IDEA-0031」のような記録番号
export function ideaNo(no: number): string {
  return `IDEA-${String(no).padStart(4, "0")}`;
}
