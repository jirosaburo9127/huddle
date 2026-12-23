import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getIdeaMarket, getStationWorkspace } from "@/lib/station/server";
import { IdeasView } from "./ideas-view";

export const dynamic = "force-dynamic";

export default async function StationIdeasPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const ws = await getStationWorkspace(workspaceSlug);
  if (!ws) redirect(`/${workspaceSlug}`);

  const data = await getIdeaMarket(ws.id);
  if (!data) redirect(`/${workspaceSlug}`);
  return <IdeasView workspace={ws} data={data} currentUserId={user.id} />;
}
