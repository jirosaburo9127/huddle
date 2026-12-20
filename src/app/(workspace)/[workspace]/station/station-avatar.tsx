// 宇宙飛行士のアバター（大人向け: 顔は描かず、バイザーに宇宙服の色が映るだけ）。
// 胸のプレートに会員番号。グラデーションは使わない
import type { AvatarLook } from "@/lib/station/people";
import { STATION_MONO } from "@/lib/station/theme";

export function AstroAvatar({ look, size, title }: { look: AvatarLook; size: number; title?: string }) {
  const { suit, gear, code } = look;
  return (
    <svg
      viewBox="0 0 100 120"
      width={size}
      height={Math.round(size * 1.2)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      style={{ flexShrink: 0, display: "block" }}
    >
      {gear === "antenna" && (
        <g>
          <line x1="64" y1="16" x2="70" y2="4" stroke="#C9D0E4" strokeWidth="2.5" strokeLinecap="round" />
          <rect x="67" y="1" width="6" height="6" fill={suit} />
        </g>
      )}
      {gear === "fin" && <rect x="44" y="6" width="12" height="14" rx="3" fill={suit} />}
      <rect x="22" y="62" width="56" height="40" rx="8" fill="#0B1124" opacity="0.5" />
      <rect x="28" y="60" width="44" height="48" rx="10" fill={suit} />
      <rect x="28" y="72" width="44" height="4" fill="#0B1020" opacity="0.25" />
      <rect x="36" y="81" width="28" height="13" rx="2" fill="#E6EAF5" />
      <text x="50" y="91" textAnchor="middle" fontFamily={STATION_MONO} fontSize="10" fill="#0B1020">
        {code}
      </text>
      <rect x="34" y="104" width="12" height="13" rx="3" fill="#C9D0E4" />
      <rect x="54" y="104" width="12" height="13" rx="3" fill="#C9D0E4" />
      <rect x="35" y="56" width="30" height="7" rx="3" fill="#C9D0E4" />
      <circle cx="50" cy="36" r="27" fill="#E6EAF5" />
      <circle cx="50" cy="36" r="27" fill="none" stroke={suit} strokeWidth="2.5" />
      <path d="M28 33 Q50 20 72 33 L70 46 Q50 54 30 46 Z" fill="#0B1020" />
      <path d="M36 31 Q46 26 56 27" fill="none" stroke={suit} strokeWidth="2.5" strokeLinecap="round" opacity="0.85" />
      <path d="M60 43 L66 40" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
    </svg>
  );
}
