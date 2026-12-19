import { headers } from "next/headers";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { getAuthUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { getStationPeople } from "@/lib/station/server";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

// 入口に貼るチェックイン用QRコード（管理者だけ）。印刷しやすいよう白地で出す。
export default async function StationCheckinQrPage({ params }: { params: Promise<{ workspace: string }> }) {
  const { workspace: workspaceSlug } = await params;
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const data = await getStationPeople(workspaceSlug);
  if (!data) redirect(`/${workspaceSlug}`);
  if (!data.is_admin) redirect(`/${workspaceSlug}/station/checkin`);

  // トークンは管理者だけが読める（RLS）
  const supabase = await createClient();
  const { data: secret, error } = await supabase
    .from("station_secrets")
    .select("checkin_token")
    .eq("workspace_id", data.workspace.id)
    .maybeSingle();
  if (error) throw new Error(`QRコードの準備に失敗しました: ${error.message}`);
  if (!secret) throw new Error("このステーションにはチェックイン用のコードがまだありません");

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const url = `${proto}://${host}/${workspaceSlug}/station/checkin?k=${secret.checkin_token}`;
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B1020", light: "#FFFFFF" } });

  return (
    <div className="h-full overflow-y-auto" style={{ background: "#F4F5F8", color: "#0B1020" }}>
      <style>{`@media print{.qr-noprint{display:none!important}body{background:#fff}}`}</style>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "32px 20px", display: "flex", flexDirection: "column", gap: 20, alignItems: "center" }}>
        <div className="qr-noprint" style={{ alignSelf: "stretch", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <a href={`/${workspaceSlug}/station/checkin`} style={{ color: "#4A5270", fontSize: 14, textDecoration: "none" }}>← チェックインに戻る</a>
          <PrintButton />
        </div>
        <div style={{ width: "100%", background: "#FFFFFF", borderRadius: 24, border: "1px solid #DADDE6", padding: "36px 28px", display: "flex", flexDirection: "column", gap: 18, alignItems: "center", textAlign: "center" }}>
          <span style={{ fontSize: 13, letterSpacing: "0.16em", color: "#C25A12" }}>{data.station.title}</span>
          <h1 style={{ margin: 0, fontSize: 28 }}>{data.station.building_name} チェックイン</h1>
          <div style={{ width: "min(320px, 100%)" }} dangerouslySetInnerHTML={{ __html: svg }} />
          <p style={{ margin: 0, fontSize: 16, lineHeight: 1.8 }}>スマホのカメラで読み取ってください。<br />Huddle にログインした状態でチェックインできます。</p>
        </div>
        <p className="qr-noprint" style={{ margin: 0, fontSize: 12, lineHeight: 1.7, color: "#4A5270" }}>
          このコードを知っている人は、ビルの外からでもチェックインできます。ビルの入口にだけ貼ってください。
        </p>
      </div>
    </div>
  );
}
