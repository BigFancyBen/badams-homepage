import type { Metadata, Viewport } from "next";
import { sizedExhibits } from "../components/museum-lite/exhibitSizes";
import { MuseumLite } from "../components/museum-lite/MuseumLite";

/* The museum of /museum drawn with three.js instead of the Godot export (see MuseumLite.tsx).
   Not linked from anywhere and not for search results (so not in INDEXED_PAGES either). */
export const metadata: Metadata = {
  title: "Game version, three.js",
  description: "A walkable 3D museum of Ben Adams's projects, lit to an original track: the three.js build.",
  alternates: { canonical: "/museum-lite" },
  robots: { index: false, follow: false },
};

/* The scene fills the screen edge to edge; its controls pad themselves with
   env(safe-area-inset-*), which only applies under viewport-fit=cover. */
export const viewport: Viewport = { viewportFit: "cover", themeColor: "#06070a" };

export default function MuseumLitePage() {
  return (
    <main className="bg-[#06070a]">
      <h1 className="sr-only">Ben Adams: game version</h1>
      <MuseumLite exhibits={sizedExhibits()} />
    </main>
  );
}
