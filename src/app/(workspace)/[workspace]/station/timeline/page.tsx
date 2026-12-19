import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getStationTimeline } from "@/lib/station/server";
import { TimelineView } from "./timeline-view";

export const dynamic = "force-dynamic";

export default async function StationTimelinePage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const data = await getStationTimeline(workspaceSlug);
  if (!data) redirect(`/${workspaceSlug}`);

  return <TimelineView data={data} />;
}
