import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getHereCount, getStationMap, getStationPeople } from "@/lib/station/server";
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

  // 部屋の画面のアバター・在館表示に使う
  const [hereCount, people] = await Promise.all([getHereCount(data.workspace.id), getStationPeople(workspaceSlug)]);

  return <StationView data={data} currentUserId={user.id} hereCount={hereCount} people={people?.people ?? []} />;
}
