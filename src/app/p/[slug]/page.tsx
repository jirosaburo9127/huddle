import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { PublicStationView, type PublicStation } from "./public-view";

// 宇宙ワークスペースの紹介ページ（ログインした人だけ。未ログインは proxy でログイン画面へ）。
// データは get_public_station だけ。公開を有効にした WS の集計値・惑星・協賛企業名しか返らない。
export const dynamic = "force-dynamic";

const getPublicStation = cache(async (slug: string): Promise<PublicStation | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_public_station", { p_workspace_slug: slug });
  if (error) throw new Error(`公開ページを読み込めませんでした: ${error.message}`);
  return (data as PublicStation | null) ?? null;
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublicStation(slug);
  if (!data) return { title: "Huddle" };
  return { title: data.name, description: data.intro ?? `${data.name} の公開ページ` };
}

export default async function PublicStationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await getPublicStation(slug);
  if (!data) notFound();
  return <PublicStationView data={data} />;
}
