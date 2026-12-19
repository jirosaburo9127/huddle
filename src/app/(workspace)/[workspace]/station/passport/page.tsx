import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getStationPeople } from "@/lib/station/server";
import { PassportView } from "./passport-view";

export const dynamic = "force-dynamic";

export default async function StationPassportPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const data = await getStationPeople(workspaceSlug);
  // ステーション未設定の WS では通常のホームへ戻す
  if (!data) redirect(`/${workspaceSlug}`);

  return <PassportView data={data} currentUserId={user.id} />;
}
