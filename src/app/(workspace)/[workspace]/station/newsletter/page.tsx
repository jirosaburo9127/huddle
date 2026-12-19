import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { getStationWorkspace } from "@/lib/station/server";
import { NewsletterView, type Newsletter } from "./newsletter-view";

export const dynamic = "force-dynamic";

// 新しい号から表示する数（古い号はひろばの投稿にも残っている）
const ISSUES_SHOWN = 12;

export default async function StationNewsletterPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const ws = await getStationWorkspace(workspaceSlug);
  if (!ws) redirect(`/${workspaceSlug}`);

  const supabase = await createClient();
  const [{ data: isAdmin, error: adminErr }, { data: rows, error }] = await Promise.all([
    supabase.rpc("is_workspace_admin", { p_workspace_id: ws.id, p_user_id: user.id }),
    // RLS: 会員は配信済みだけ、管理者は下書きも見える
    supabase
      .from("station_newsletters")
      .select("id, issue_no, period_start, period_end, body, highlight, status, sent_at")
      .eq("workspace_id", ws.id)
      .order("issue_no", { ascending: false })
      .limit(ISSUES_SHOWN),
  ]);
  if (adminErr) throw new Error(`権限を確認できませんでした: ${adminErr.message}`);
  if (error) throw new Error(`ステーション通信を読み込めませんでした: ${error.message}`);

  return <NewsletterView workspace={ws} isAdmin={!!isAdmin} issues={(rows ?? []) as Newsletter[]} />;
}
