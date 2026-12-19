import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { StationMapData } from "./map";
import type { StationPeopleData } from "./people";

// ステーションマップのデータを取得する（リクエスト内で1回だけ実行）。
// ステーション未設定の WS・非メンバーの場合は null。
export const getStationMap = cache(async (workspaceSlug: string): Promise<StationMapData | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_station_map", { p_workspace_slug: workspaceSlug });
  if (error) {
    throw new Error(`ステーションの読み込みに失敗しました: ${error.message}`);
  }
  return (data as StationMapData | null) ?? null;
});

// WS でステーション表示が有効か（stations に行があるか）。
// 有効でない WS では軽いクエリ1本で済ませ、重い RPC は呼ばない。
export const isStationWorkspace = cache(async (workspaceSlug: string): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stations")
    .select("workspace_id, workspaces!inner(slug)")
    .eq("workspaces.slug", workspaceSlug)
    .maybeSingle();
  if (error) {
    // 判定に失敗しても通常のホームは出せるようにする（ログは残す）
    console.error("[station] isStationWorkspace failed:", error.message);
    return false;
  }
  return !!data;
});

// コミュニティ・チェックイン・パスポート画面のデータ（会員・パスポート・在館）。
// ステーション未設定の WS・非メンバーの場合は null。
export const getStationPeople = cache(async (workspaceSlug: string): Promise<StationPeopleData | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_station_people", { p_workspace_slug: workspaceSlug });
  if (error) {
    throw new Error(`ステーションの会員情報の読み込みに失敗しました: ${error.message}`);
  }
  return (data as StationPeopleData | null) ?? null;
});

// いまビルにいる人の数（チェックアウトしておらず、日本時間で今日チェックインした人）。
// 判定は get_station_people と同じ。
export async function getHereCount(workspaceId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("station_checkins")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .is("checked_out_at", null)
    .gte("checked_in_at", jstTodayStartIso());
  if (error) {
    throw new Error(`在館人数の読み込みに失敗しました: ${error.message}`);
  }
  return count ?? 0;
}

// 日本時間の今日 0:00 を ISO 文字列で返す
function jstTodayStartIso(): string {
  const jst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const y = jst.getUTCFullYear();
  const m = jst.getUTCMonth();
  const d = jst.getUTCDate();
  return new Date(Date.UTC(y, m, d) - 9 * 60 * 60 * 1000).toISOString();
}
