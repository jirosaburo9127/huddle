// コミュニティ・チェックイン・パスポート画面で使うデータの型と共通処理（get_station_people の戻り値）

export type StationPassport = {
  member_no: number;
  org: string | null;
  member_type: string;
  skill: string | null;
  dream: string | null;
  status_message: string | null;
  lab_channel_ids: string[];
  issued_at: string;
};

export type StationPerson = {
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
  // キッズ会員か（本人・管理者以外には名前と写真を伏せて返ってくる）
  is_kid?: boolean;
  passport: StationPassport | null;
  checkin: { area: string | null; checked_in_at: string } | null;
};

export type StationLab = { channel_id: string; name: string; color: string };

export type StationPeopleData = {
  workspace: { id: string; slug: string; name: string };
  station: { title: string; building_name: string; areas: string[] };
  is_admin: boolean;
  labs: StationLab[];
  people: StationPerson[];
};

// 「MSP-0031」のような会員番号の表示
export function passportNo(no: number): string {
  return `MSP-${String(no).padStart(4, "0")}`;
}

export function displayNameOf(p: Pick<StationPerson, "display_name">): string {
  return p.display_name?.trim() || "名前未設定";
}

// ラボ名から「ラボ｜」の前置きを外した短い名前（チップ用）
export function shortLabName(name: string): string {
  return name.replace(/^ラボ\s*[｜|]\s*/, "");
}

// 自分と興味のあるラボが重なる人を、重なりの多い順に並べる（自分とパスポート未発行の人は除く）
export function suggestMates(me: StationPerson | null, people: StationPerson[], max: number): StationPerson[] {
  const mine = new Set(me?.passport?.lab_channel_ids ?? []);
  if (mine.size === 0) return [];
  return people
    .filter((p) => p.user_id !== me?.user_id && p.passport && !p.is_kid)
    .map((p) => ({ p, shared: (p.passport?.lab_channel_ids ?? []).filter((id) => mine.has(id)).length }))
    .filter((x) => x.shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, max)
    .map((x) => x.p);
}
