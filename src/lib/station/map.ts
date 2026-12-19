// 宇宙ワークスペース（ステーション表示）の共通定義。
// データは RPC get_station_map（supabase/migrations/20261219000000_station_foundation.sql）が返す。

export type StationRoomRole = "hub" | "lab" | "team";

export type StationPerson = { name: string; avatar_url: string | null };

export type StationRoom = {
  channel_id: string;
  name: string;
  slug: string;
  role: StationRoomRole;
  color: string;
  description: string | null;
  parent_channel_id: string | null;
  sort: number;
  is_private: boolean;
  is_member: boolean;
  member_count: number;
  team_count: number;
  unread_count: number;
  last_message: { content: string; created_at: string } | null;
  recent_people: StationPerson[];
};

export type StationEvent = {
  id: string;
  title: string;
  start_at: string;
  location: string | null;
  channel_id: string;
  going_count: number;
  i_am_going: boolean;
};

export type StationLogItem = { id: string; channel_id: string; content: string; at: string };

export type StationMapData = {
  workspace: { id: string; name: string; slug: string };
  station: { title: string; building_name: string; operator_name: string | null };
  is_admin: boolean;
  rooms: StationRoom[];
  events: StationEvent[];
  decisions: StationLogItem[];
  ideas: StationLogItem[];
};

// 惑星の成長段階。親ラボに属するチームの数で決まる（4つ目以降は「大きな惑星」のまま）
export const PLANET_STAGES = ["星のたね", "小さな星", "リングの惑星", "大きな惑星"] as const;

export function planetStage(teamCount: number): string {
  return PLANET_STAGES[Math.min(Math.max(teamCount, 0), PLANET_STAGES.length - 1)];
}

// 惑星の直径(px)。中心のひろばは大きく、ラボはチームが増えるほど大きくなる
export function planetSize(room: Pick<StationRoom, "role" | "team_count">, isCenter: boolean): number {
  const teams = Math.min(room.team_count, 4);
  if (isCenter) return 108 + teams * 12;
  if (room.role === "hub") return 54 + teams * 8;
  return 62 + teams * 16;
}

export type PlanetPosition = { x: number; y: number }; // マップ内の % 座標

// ラボが4つまではデザインどおりの位置。それ以上は中心のまわりの楕円に等間隔で並べる
const LAB_PRESETS: PlanetPosition[] = [
  { x: 19, y: 24 },
  { x: 72, y: 22 },
  { x: 19, y: 70 },
  { x: 76, y: 70 },
];

/**
 * マップに出す惑星（チーム以外のルーム）の位置を決める。
 * - 最初の hub（並び順が一番前）= 中心
 * - 残りの hub = 下側に横並び
 * - lab = 中心のまわり
 */
export function layoutPlanets(rooms: StationRoom[]): Map<string, PlanetPosition & { isCenter: boolean }> {
  const result = new Map<string, PlanetPosition & { isCenter: boolean }>();
  const planets = rooms.filter((r) => r.role !== "team");
  const hubs = planets.filter((r) => r.role === "hub");
  const labs = planets.filter((r) => r.role === "lab");

  const [center, ...otherHubs] = hubs;
  if (center) result.set(center.channel_id, { x: 50, y: 46, isCenter: true });

  otherHubs.forEach((r, i) => {
    const n = otherHubs.length;
    const x = n === 1 ? 50 : 30 + (40 * i) / (n - 1);
    result.set(r.channel_id, { x, y: 86, isCenter: false });
  });

  labs.forEach((r, i) => {
    if (labs.length <= LAB_PRESETS.length) {
      result.set(r.channel_id, { ...LAB_PRESETS[i], isCenter: false });
      return;
    }
    // 上から時計回りに楕円上へ配置
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / labs.length;
    result.set(r.channel_id, {
      x: 50 + Math.cos(angle) * 34,
      y: 46 + Math.sin(angle) * 34,
      isCenter: false,
    });
  });

  return result;
}

// 宇宙船（予定）の位置。マップの四隅寄りに交互に置く
const SHIP_SLOTS: PlanetPosition[] = [
  { x: 82, y: 9 },
  { x: 14, y: 92 },
  { x: 88, y: 92 },
  { x: 40, y: 8 },
];

export function shipPosition(index: number): PlanetPosition {
  return SHIP_SLOTS[index % SHIP_SLOTS.length];
}

// 背景の星。毎回同じ並びになるよう決め打ちの式で作る（ハイドレーションずれ防止）
export const BACKGROUND_STARS = Array.from({ length: 24 }, (_, k) => ({
  x: (k * 37.7) % 100,
  y: (k * 61.3 + 7) % 100,
  size: k % 5 === 0 ? 3 : 2,
  opacity: k % 3 === 0 ? 0.8 : 0.35,
}));

const JST = "Asia/Tokyo";

export function formatMonthDay(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("ja-JP", { timeZone: JST, month: "numeric", day: "numeric" }).format(d);
}

export function formatEventWhen(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: JST,
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    new Intl.DateTimeFormat("ja-JP", { timeZone: JST, dateStyle: "short" }).format(d) ===
    new Intl.DateTimeFormat("ja-JP", { timeZone: JST, dateStyle: "short" }).format(now);
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: JST,
    ...(sameDay ? {} : { month: "numeric", day: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function initialOf(name: string | null | undefined): string {
  const t = (name || "").trim();
  return t ? Array.from(t)[0] : "？";
}
