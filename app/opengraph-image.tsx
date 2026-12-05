import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { companies } from "@/lib/data";

// The picture shown when a JobsMap link is shared (WhatsApp, LinkedIn, Telegram, Slack…).
export const alt = "JobsMap: a map of Singapore's most wanted employers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const fontDir = join(process.cwd(), "node_modules/@fontsource/inter-tight/files");

export default async function Image() {
  const [bold, semi] = await Promise.all([
    readFile(join(fontDir, "inter-tight-latin-700-normal.woff")),
    readFile(join(fontDir, "inter-tight-latin-600-normal.woff")),
  ]);
  const local = companies.filter((c) => c.origin === "Local").length;
  const pub = companies.filter((c) => c.origin === "Public").length;
  const foreign = companies.length - local - pub;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#0d3b36", color: "#e9efe9", fontFamily: "Inter Tight", position: "relative" }}>
        {/* Transit-map motif, same language as the tab icon */}
        <svg width="620" height="630" viewBox="0 0 620 630" style={{ position: "absolute", right: 0, top: 0 }}>
          <path d="M150 560 H220 L420 250 H640" fill="none" stroke="#ff6f59" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M140 -20 V180 L330 370 H640" fill="none" stroke="#ffffff" strokeOpacity="0.9" strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M520 -20 V660" fill="none" stroke="#9fd8c4" strokeOpacity="0.35" strokeWidth="26" strokeLinecap="round" />
          <circle cx="220" cy="560" r="26" fill="#ffffff" stroke="#ff6f59" strokeWidth="14" />
          <circle cx="420" cy="250" r="26" fill="#ffffff" stroke="#ff6f59" strokeWidth="14" />
          <circle cx="330" cy="370" r="22" fill="#0d3b36" stroke="#ffffff" strokeWidth="14" />
          <circle cx="140" cy="180" r="22" fill="#0d3b36" stroke="#ffffff" strokeWidth="14" />
          <circle cx="520" cy="250" r="34" fill="#ffffff" stroke="#0d3b36" strokeWidth="10" />
          <circle cx="520" cy="370" r="34" fill="#ffffff" stroke="#0d3b36" strokeWidth="10" />
        </svg>

        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "72px 0 64px 80px", width: 640 }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 600, color: "#9fd8c4" }}>JobsMap</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
            <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.02, letterSpacing: "-0.03em" }}>
              Where Singapore&apos;s most wanted employers work
            </div>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: "#b9c6c0" }}>
              Offices, nearest MRT and careers links
            </div>
          </div>
          <div style={{ display: "flex", gap: 32, fontSize: 28, fontWeight: 600 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 22, height: 22, borderRadius: 11, background: "#ff6f59" }} />
              {local} local
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ width: 22, height: 22, borderRadius: 11, background: "#ffffff" }} />
              {foreign} foreign
            </div>
            {pub > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 22, height: 22, borderRadius: 5, background: "#7cc4ef" }} />
                {pub} public sector
              </div>
            )}
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Inter Tight", data: bold, weight: 700, style: "normal" },
        { name: "Inter Tight", data: semi, weight: 600, style: "normal" },
      ],
    },
  );
}
