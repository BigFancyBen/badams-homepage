import type { Metadata, Viewport } from "next";
import { MuseumLite } from "../components/museum-lite/MuseumLite";

/* A feasibility spike: a slice of the /museum hall drawn with three.js instead of the Godot
   export. Not linked from anywhere and not for search results (so not in INDEXED_PAGES either). */
export const metadata: Metadata = {
  title: "Museum, three.js spike",
  description: "A slice of the museum hall rebuilt in three.js to measure it against the Godot version.",
  alternates: { canonical: "/museum-lite" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { viewportFit: "cover", themeColor: "#06070a" };

export default function MuseumLitePage() {
  return (
    <main className="bg-[#06070a]">
      <h1 className="sr-only">Museum hall: three.js spike</h1>
      <MuseumLite />
    </main>
  );
}
