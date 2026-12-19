import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getStationPeople } from "@/lib/station/server";
import { CommunityView } from "./community-view";

export const dynamic = "force-dynamic";

export default async function StationCommunityPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const data = await getStationPeople(workspaceSlug);
  if (!data) redirect(`/${workspaceSlug}`);

  return <CommunityView data={data} currentUserId={user.id} />;
}
