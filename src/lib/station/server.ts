import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { StationMapData } from "./map";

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
