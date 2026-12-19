"use client";

import { useCallback, useMemo, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { openOrCreateDm } from "@/lib/station/open-dm";
import { displayNameOf, type StationPerson } from "@/lib/station/people";
import { C, memberTypeOf } from "@/lib/station/theme";

// 人のアイコン（写真があれば写真、なければ名前の頭文字）
export function PersonAvatar({
  person,
  size,
  color,
  rounded = "circle",
  glow = false,
}: {
  person: Pick<StationPerson, "display_name" | "avatar_url">;
  size: number;
  color: string;
  rounded?: "circle" | "tile";
  glow?: boolean;
}) {
  const name = displayNameOf(person);
  const style: CSSProperties = {
    flex: "0 0 auto", width: size, height: size, boxSizing: "border-box",
    borderRadius: rounded === "circle" ? "50%" : Math.round(size * 0.28),
    border: `${size >= 60 ? 3 : 2}px solid ${color}`, background: "#1C2547", color: C.text,
    display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
    fontSize: Math.round(size * 0.42), boxShadow: glow ? `0 0 16px ${color}88` : undefined,
  };
  return (
    <span style={style} aria-hidden="true">
      {person.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={person.avatar_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        Array.from(name)[0]
      )}
    </span>
  );
}

export function MemberTypeBadge({ type, size = "md" }: { type: string | null | undefined; size?: "sm" | "md" }) {
  const t = memberTypeOf(type);
  if (!t) return null;
  return (
    <span
      style={{
        alignSelf: "flex-start", padding: size === "sm" ? "2px 10px" : "3px 12px", borderRadius: 999,
        fontSize: size === "sm" ? 11 : 13, color: C.ink, background: t.color, whiteSpace: "nowrap",
      }}
    >
      {t.label}会員
    </span>
  );
}

// 「あいさつする」= 相手との DM を開く（無ければ作る）
export function useGreet(workspaceId: string, workspaceSlug: string, currentUserId: string) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const greet = useCallback(
    async (targetUserId: string) => {
      if (busyId) return;
      setBusyId(targetUserId);
      setError(null);
      try {
        const slug = await openOrCreateDm(supabase, { workspaceId, currentUserId, targetUserId });
        router.push(`/${workspaceSlug}/${slug}`);
        router.refresh();
      } catch (e) {
        setError(`あいさつを開けませんでした（${e instanceof Error ? e.message : "不明なエラー"}）`);
        setBusyId(null);
      }
    },
    [busyId, supabase, workspaceId, currentUserId, router, workspaceSlug],
  );

  return { greet, busyId, error };
}
