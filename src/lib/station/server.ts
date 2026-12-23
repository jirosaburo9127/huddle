import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { StationMapData } from "./map";
import type { StationPeopleData } from "./people";
import type { LabProposal, LaunchPageData, TimelineData } from "./labs";
import type { IdeaMarketData } from "./ideas";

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
// 在館記録は本人と管理者しか直接読めないので、集計は RPC で行う（判定は get_station_people と同じ）。
export async function getHereCount(workspaceId: string): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_station_here_count", { p_workspace_id: workspaceId });
  if (error) {
    throw new Error(`在館人数の読み込みに失敗しました: ${error.message}`);
  }
  return (data as number | null) ?? 0;
}

// 年表のデータ（部屋・打ち上げ・決定事項）。ステーション未設定の WS・非メンバーの場合は null。
export const getStationTimeline = cache(async (workspaceSlug: string): Promise<TimelineData | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_station_timeline", { p_workspace_slug: workspaceSlug });
  if (error) {
    throw new Error(`年表の読み込みに失敗しました: ${error.message}`);
  }
  return (data as TimelineData | null) ?? null;
});

// 打ち上げ申請の一覧（RLS で同じ WS の会員だけが読める）
export async function getLaunchPageData(
  workspace: { id: string; slug: string; name: string },
  currentUserId: string,
): Promise<LaunchPageData> {
  const supabase = await createClient();
  const [{ data: st, error: stErr }, { data: rows, error: pErr }] = await Promise.all([
    supabase.from("stations").select("launch_goal").eq("workspace_id", workspace.id).single(),
    supabase
      .from("lab_proposals")
      .select("id, theme, description, status, created_at, launched_at, proposed_by, profiles!lab_proposals_proposed_by_fkey(display_name), channels!lab_proposals_launched_channel_id_fkey(slug), lab_proposal_supports(user_id)")
      .eq("workspace_id", workspace.id)
      .order("created_at", { ascending: false }),
  ]);
  if (stErr) throw new Error(`打ち上げの設定を読み込めませんでした: ${stErr.message}`);
  if (pErr) throw new Error(`打ち上げ申請を読み込めませんでした: ${pErr.message}`);

  type Row = {
    id: string;
    theme: string;
    description: string | null;
    status: "open" | "launched";
    created_at: string;
    launched_at: string | null;
    proposed_by: string;
    profiles: { display_name: string | null } | null;
    channels: { slug: string } | null;
    lab_proposal_supports: { user_id: string }[];
  };
  const proposals: LabProposal[] = ((rows ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    theme: r.theme,
    description: r.description,
    proposedBy: { id: r.proposed_by, name: r.profiles?.display_name?.trim() || "名前未設定" },
    status: r.status,
    launchedChannelSlug: r.channels?.slug ?? null,
    createdAt: r.created_at,
    launchedAt: r.launched_at,
    supportCount: r.lab_proposal_supports.length,
    supportedByMe: r.lab_proposal_supports.some((s) => s.user_id === currentUserId),
  }));
  return { workspace, goal: st.launch_goal as number, proposals };
}

// ステーションが有効な WS の基本情報（非メンバー・未設定なら null）
export const getStationWorkspace = cache(async (workspaceSlug: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("workspaces")
    .select("id, slug, name, stations!inner(workspace_id)")
    .eq("slug", workspaceSlug)
    .maybeSingle();
  if (error) throw new Error(`ワークスペースを読み込めませんでした: ${error.message}`);
  if (!data) return null;
  return { id: data.id as string, slug: data.slug as string, name: data.name as string };
});

// アイディア市場のデータ（非メンバー・ステーション未設定なら null）
export async function getIdeaMarket(workspaceId: string): Promise<IdeaMarketData | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_idea_market", { p_workspace_id: workspaceId });
  if (error) {
    throw new Error(`アイディア市場の読み込みに失敗しました: ${error.message}`);
  }
  return (data as IdeaMarketData | null) ?? null;
}
