import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { getStationWorkspace } from "@/lib/station/server";
import { TeamView, type TeamPageData } from "./team-view";

export const dynamic = "force-dynamic";

// 決定事項がこの数たまったチームは「取材候補」
const STORY_CANDIDATE_DECISIONS = 5;

type TaskRow = {
  id: string;
  title: string;
  status: "todo" | "in_progress" | "done";
  message_id: string | null;
  created_at: string;
  task_assignees: { user_id: string }[];
};

export default async function StationTeamPage({
  params,
}: {
  params: Promise<{ workspace: string; channelSlug: string }>;
}) {
  const { workspace: workspaceSlug, channelSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const ws = await getStationWorkspace(workspaceSlug);
  if (!ws) redirect(`/${workspaceSlug}`);

  const supabase = await createClient();
  const { data: channel, error: chErr } = await supabase
    .from("channels")
    .select("id, name, slug, topic, created_at, station_rooms!station_rooms_channel_id_fkey!inner(role, color, description, parent_channel_id)")
    .eq("workspace_id", ws.id)
    .eq("slug", channelSlug)
    .maybeSingle();
  if (chErr) throw new Error(`チームを読み込めませんでした: ${chErr.message}`);
  const room = channel ? (Array.isArray(channel.station_rooms) ? channel.station_rooms[0] : channel.station_rooms) : null;
  if (!channel || !room || room.role !== "team") redirect(`/${workspaceSlug}/station`);

  const [labRes, membersRes, tasksRes, decisionsRes, storiesRes] = await Promise.all([
    room.parent_channel_id
      ? supabase.from("channels").select("name, slug").eq("id", room.parent_channel_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("channel_members").select("user_id, profiles(display_name, avatar_url)").eq("channel_id", channel.id),
    supabase
      .from("tasks")
      .select("id, title, status, message_id, created_at, task_assignees(user_id)")
      .eq("channel_id", channel.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
    // 決定事項はこのチャンネルのもの全部を数えて、ミッション化していないものを並べる
    supabase
      .from("messages")
      .select("id, content, created_at, decision_marked_at")
      .eq("channel_id", channel.id)
      .eq("is_decision", true)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase.from("team_stories").select("id, episode_no, title, status, status_note, video_url").eq("channel_id", channel.id).order("episode_no"),
  ]);
  for (const r of [labRes, membersRes, tasksRes, decisionsRes, storiesRes]) {
    if (r.error) throw new Error(`チームを読み込めませんでした: ${r.error.message}`);
  }

  type MemberRow = { user_id: string; profiles: { display_name: string | null; avatar_url: string | null } | null };
  const members = ((membersRes.data ?? []) as unknown as MemberRow[]).map((m) => ({
    user_id: m.user_id,
    display_name: m.profiles?.display_name ?? null,
    avatar_url: m.profiles?.avatar_url ?? null,
  }));
  const isMember = members.some((m) => m.user_id === user.id);
  const tasks = (tasksRes.data ?? []) as TaskRow[];
  const decisions = (decisionsRes.data ?? []) as { id: string; content: string; created_at: string }[];
  const decisionIds = new Set(decisions.map((d) => d.id));
  const taskedMessageIds = new Set(tasks.map((t) => t.message_id).filter((id): id is string => !!id));

  const data: TeamPageData = {
    workspace: ws,
    team: {
      channelId: channel.id,
      name: channel.name,
      slug: channel.slug,
      description: room.description ?? channel.topic ?? null,
      color: room.color,
      createdAt: channel.created_at,
    },
    lab: labRes.data ? { name: labRes.data.name, slug: labRes.data.slug } : null,
    members,
    isMember,
    missions: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      fromDecision: !!t.message_id && decisionIds.has(t.message_id),
      assigneeIds: t.task_assignees.map((a) => a.user_id),
    })),
    decisionsWithoutMission: decisions.filter((d) => !taskedMessageIds.has(d.id)).slice(0, 10),
    decisionCount: decisions.length,
    storyCandidate: decisions.length >= STORY_CANDIDATE_DECISIONS,
    storyCandidateThreshold: STORY_CANDIDATE_DECISIONS,
    stories: (storiesRes.data ?? []) as TeamPageData["stories"],
  };

  return <TeamView data={data} currentUserId={user.id} />;
}
