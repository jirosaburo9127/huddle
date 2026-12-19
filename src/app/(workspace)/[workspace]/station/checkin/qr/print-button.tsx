"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      style={{ minHeight: 40, padding: "0 18px", borderRadius: 999, border: "none", background: "#FF8A3D", color: "#1A0E05", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
    >
      印刷する
    </button>
  );
}
