import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { getStationPeople } from "@/lib/station/server";
import { CheckinView } from "./checkin-view";

export const dynamic = "force-dynamic";

// 入口のQRコードは /[ws]/station/checkin?k=<トークン> を指す。
// トークンが付いているときだけチェックインできる（サーバー側 station_check_in でも照合する）。
export default async function StationCheckinPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ k?: string | string[] }>;
}) {
  const { workspace: workspaceSlug } = await params;
  const { k } = await searchParams;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const data = await getStationPeople(workspaceSlug);
  if (!data) redirect(`/${workspaceSlug}`);

  const token = typeof k === "string" && /^[0-9a-f]{64}$/.test(k) ? k : null;

  return <CheckinView data={data} currentUserId={user.id} token={token} />;
}
