import type { createClient } from "@/lib/supabase/client";

type BrowserClient = ReturnType<typeof createClient>;

type DmRow = { id: string; slug: string; channel_members: { user_id: string }[] };

// 「あいさつする」: 相手との DM を開く（無ければ作る）。開く先の slug を返す。
// 処理は create-dm-modal.tsx の handleSelectMember と同じ手順
// （既存DMを探す → 無ければ ID をクライアントで決めて channels と channel_members を作る）。
export async function openOrCreateDm(
  supabase: BrowserClient,
  { workspaceId, currentUserId, targetUserId }: { workspaceId: string; currentUserId: string; targetUserId: string },
): Promise<string> {
  const { data: dms, error: fetchError } = await supabase
    .from("channels")
    .select("id, slug, channel_members(user_id)")
    .eq("workspace_id", workspaceId)
    .eq("is_dm", true);
  if (fetchError) throw new Error(fetchError.message);

  const existing = (dms as DmRow[] | null)?.find((ch) => {
    const ids = ch.channel_members.map((m) => m.user_id);
    return ids.length === 2 && ids.includes(currentUserId) && ids.includes(targetUserId);
  });
  if (existing) return existing.slug;

  // 作成直後は自分がまだ channel_members に居らず SELECT が RLS で弾かれるため、ID を先に決める
  const channelId = crypto.randomUUID();
  const slug = `dm-${crypto.randomUUID()}`;
  const { error: insertError } = await supabase.from("channels").insert({
    id: channelId,
    workspace_id: workspaceId,
    name: "dm",
    slug,
    is_dm: true,
    is_private: true,
    created_by: currentUserId,
  });
  if (insertError) throw new Error(insertError.message);

  const { error: memberError } = await supabase.from("channel_members").insert([
    { channel_id: channelId, user_id: currentUserId },
    { channel_id: channelId, user_id: targetUserId },
  ]);
  if (memberError) {
    // 作りかけのチャンネルを消してから失敗を返す
    await supabase.from("channels").delete().eq("id", channelId);
    throw new Error(memberError.message);
  }
  return slug;
}
