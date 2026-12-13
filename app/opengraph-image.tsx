import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { APP_NAME } from "@/lib/config";

// Link preview (Open Graph + Twitter): navy, serif title, site fonts.
export const alt = `${APP_NAME}: Split rides to RDU with Duke students`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpengraphImage() {
  const fonts = path.join(process.cwd(), "assets/fonts");
  const [serif, sans] = await Promise.all([
    readFile(path.join(fonts, "SourceSerif4-SemiBold.ttf")),
    readFile(path.join(fonts, "SourceSans3-SemiBold.ttf")),
  ]);
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "#012169",
          color: "#ffffff",
          fontFamily: "Source Sans 3",
          position: "relative",
        }}
      >
        <div style={{ fontFamily: "Source Serif 4", fontSize: 132, fontWeight: 600, letterSpacing: "-2px" }}>{APP_NAME}</div>
        <div style={{ marginTop: 12, fontSize: 44, fontWeight: 600 }}>Split rides to RDU with Duke students</div>
        <div style={{ position: "absolute", bottom: 48, fontSize: 30, color: "#b9c6e4", letterSpacing: "1px" }}>devilrides.app</div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Source Serif 4", data: serif, weight: 600, style: "normal" },
        { name: "Source Sans 3", data: sans, weight: 600, style: "normal" },
      ],
    },
  );
}
