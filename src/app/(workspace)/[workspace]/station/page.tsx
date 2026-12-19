import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getHereCount, getStationMap } from "@/lib/station/server";
import { StationView } from "./station-view";

// 惑星の人数・未読・最新投稿は開くたびに最新を出す
export const dynamic = "force-dynamic";

export default async function StationPage({
  params,
}: {
  params: Promise<{ workspace: string }>;
}) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const data = await getStationMap(workspaceSlug);
  // ステーション未設定の WS では通常のホームへ戻す
  if (!data) redirect(`/${workspaceSlug}`);

  const hereCount = await getHereCount(data.workspace.id);

  return <StationView data={data} currentUserId={user.id} hereCount={hereCount} />;
}
