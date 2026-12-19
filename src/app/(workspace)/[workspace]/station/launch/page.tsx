import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getLaunchPageData, getStationWorkspace } from "@/lib/station/server";
import { LaunchView } from "./launch-view";

export const dynamic = "force-dynamic";

export default async function StationLaunchPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const ws = await getStationWorkspace(workspaceSlug);
  if (!ws) redirect(`/${workspaceSlug}`);

  const data = await getLaunchPageData(ws, user.id);
  return <LaunchView data={data} />;
}
