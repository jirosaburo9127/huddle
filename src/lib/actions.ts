"use server";

import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

// ワークスペース作成
export async function createWorkspace(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("未認証");

  const name = formData.get("name") as string;
  const asciiSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60).replace(/-$/, "");
  const slug = asciiSlug || `ws-${crypto.randomUUID().slice(0, 8)}`;

  // WS の作成・作成者を owner に・#general の作成を1つの RPC でまとめて行う。
  // 画面から workspace_members へ直接 INSERT できると、誰でも他人の WS に owner として入れてしまうため
  // （2026-12-19 監査 P0）、INSERT は RPC だけに限っている。
  const { data: createdSlug, error } = await supabase.rpc("create_workspace_with_owner", {
    p_name: name,
    p_slug: slug,
  });

  if (error || typeof createdSlug !== "string") {
    throw new Error(`ワークスペース作成失敗: ${error?.message ?? "不明なエラー"}`);
  }

  redirect(`/${createdSlug}/general`);
}

// メッセージ送信
export async function sendMessage(channelId: string, content: string, parentId?: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("未認証");

  const { data, error } = await supabase
    .from("messages")
    .insert({
      channel_id: channelId,
      user_id: user.id,
      content,
      parent_id: parentId || null,
    })
    .select("*, profiles(*)")
    .single();

  if (error) throw new Error(error.message);
  return data;
}

// ログアウト
// 注: scope: "local" を指定することで、現在のセッション (このデバイス) だけを
// 無効化する。デフォルトの "global" だと全デバイスのセッションがサーバ側で
// 一括 revoke されてしまい、Web でログアウトしたら iOS アプリでもログアウト
// される、という事故が起きる。
export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
