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
  // アバター（宇宙飛行士の宇宙服の色と頭の装備）
  avatar_suit?: string;
  avatar_gear?: string;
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

// ---------- アバター ----------
// 宇宙服の色（DB の CHECK 制約と同じ並び）
export const AVATAR_SUITS = ["#5B8DEF", "#3FBF8A", "#9C7BEA", "#E8833A", "#E0B43C", "#E2607A"] as const;
export const AVATAR_GEARS = [
  { key: "antenna", label: "アンテナ" },
  { key: "fin", label: "ひれ" },
  { key: "none", label: "なし" },
] as const;
export type AvatarGear = (typeof AVATAR_GEARS)[number]["key"];

export type AvatarLook = { suit: string; gear: AvatarGear; code: string };

// パスポート未発行の人も、user_id から色を決めて毎回同じ見た目にする
export function avatarOf(p: Pick<StationPerson, "user_id" | "passport"> | null | undefined, fallbackId = ""): AvatarLook {
  const id = p?.user_id ?? fallbackId;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const suit = p?.passport?.avatar_suit && (AVATAR_SUITS as readonly string[]).includes(p.passport.avatar_suit)
    ? p.passport.avatar_suit
    : AVATAR_SUITS[h % AVATAR_SUITS.length];
  const g = p?.passport?.avatar_gear;
  const gear: AvatarGear = g === "antenna" || g === "fin" || g === "none" ? g : "antenna";
  const code = p?.passport ? String(p.passport.member_no).padStart(3, "0") : "---";
  return { suit, gear, code };
}
