import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { KidsView, type KidsBoard } from "./kids-view";

export const dynamic = "force-dynamic";

export default async function StationKidsPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  // 見る人（キッズ / 大人 / 管理者）によって返す内容が変わる RPC
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_kids_board", { p_workspace_slug: workspaceSlug });
  if (error) throw new Error(`キッズの質問ポストを読み込めませんでした: ${error.message}`);
  if (!data) redirect(`/${workspaceSlug}`);

  return <KidsView board={data as KidsBoard} />;
}
