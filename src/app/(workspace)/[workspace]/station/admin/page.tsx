import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { getStationPeople } from "@/lib/station/server";
import { AdminView, type AdminData } from "./admin-view";

export const dynamic = "force-dynamic";

// 運営管理画面（WS の owner / admin だけ）。書き込みはすべて RLS か RPC で管理者に限っている
export default async function StationAdminPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const people = await getStationPeople(workspaceSlug);
  if (!people) redirect(`/${workspaceSlug}`);
  if (!people.is_admin) redirect(`/${workspaceSlug}/station`);
  const wsId = people.workspace.id;

  const supabase = await createClient();
  const [stationRes, roomsRes, sponsorsRes, storiesRes, kidsRes] = await Promise.all([
    supabase
      .from("stations")
      .select("title, building_name, operator_name, launch_goal, areas, public_enabled, public_intro, contact_email")
      .eq("workspace_id", wsId)
      .single(),
    supabase
      .from("station_rooms")
      .select("channel_id, role, color, description, parent_channel_id, sort, channels!station_rooms_channel_id_fkey(name, slug)")
      .eq("workspace_id", wsId)
      .order("sort"),
    supabase.from("station_sponsors").select("id, name, plan, channel_id, active, sort").eq("workspace_id", wsId).order("sort").order("created_at"),
    supabase.from("team_stories").select("id, channel_id, episode_no, title, status, status_note, video_url").order("episode_no"),
    supabase
      .from("kids_questions")
      .select("id, grade_label, question, status, answer, answer_status, created_at, answered_at")
      .eq("workspace_id", wsId)
      .or("status.eq.pending,answer_status.eq.pending")
      .order("created_at", { ascending: true }),
  ]);
  for (const r of [stationRes, roomsRes, sponsorsRes, storiesRes, kidsRes]) {
    if (r.error) throw new Error(`運営管理画面を読み込めませんでした: ${r.error.message}`);
  }

  type RoomRow = {
    channel_id: string;
    role: "hub" | "lab" | "team";
    color: string;
    description: string | null;
    parent_channel_id: string | null;
    sort: number;
    channels: { name: string; slug: string } | null;
  };
  const rooms = ((roomsRes.data ?? []) as unknown as RoomRow[]).map((r) => ({
    channel_id: r.channel_id,
    role: r.role,
    color: r.color,
    description: r.description,
    parent_channel_id: r.parent_channel_id,
    name: r.channels?.name ?? "（名前なし）",
    slug: r.channels?.slug ?? "",
  }));
  const roomIds = new Set(rooms.map((r) => r.channel_id));

  const data: AdminData = {
    workspace: people.workspace,
    currentUserId: user.id,
    station: stationRes.data as AdminData["station"],
    rooms,
    people: people.people,
    sponsors: (sponsorsRes.data ?? []) as AdminData["sponsors"],
    // RLS では自分が会員の全 WS の物語が返るので、この WS の部屋のものだけにする
    stories: ((storiesRes.data ?? []) as AdminData["stories"]).filter((s) => roomIds.has(s.channel_id)),
    kidsQueue: (kidsRes.data ?? []) as AdminData["kidsQueue"],
  };

  return <AdminView data={data} />;
}
