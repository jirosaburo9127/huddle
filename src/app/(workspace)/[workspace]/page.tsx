import { redirect } from "next/navigation";
import HomePage from "./home/page";
import { isStationWorkspace } from "@/lib/station/server";

// ワークスペースのトップページ = ホーム（タイムライン）。
// ステーション表示が有効な WS（stations に行がある WS）では、トップをステーションマップ（/station）へ転送する。
// 転送にしているのは URL を1つにそろえるため（みかんボタンなど URL で画面を判定している部品がそのまま効く）。
// 以前のロビー表示は workspace-lobby.tsx に残してある（戻す場合はここを差し替える）。
export const dynamic = "force-dynamic";

export default async function WorkspaceTopPage(props: { params: Promise<{ workspace: string }> }) {
  const { workspace } = await props.params;
  if (await isStationWorkspace(workspace)) {
    redirect(`/${workspace}/station`);
  }
  return <HomePage params={props.params} />;
}
