import type { Metadata } from "next";
import { Archivo_Narrow, IBM_Plex_Mono } from "next/font/google";
import { SANS } from "./typography";

const archivo = Archivo_Narrow({
  subsets: ["latin"],
  variable: "--font-archivo",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-plex",
  display: "swap",
});

const title = "Middle Fork Rafting Simulator";
const description =
  "A multiplayer whitewater game in Godot 4.7. Every player generates the same river from a shared seed, and the host simulates the raft against the local current.";

export const metadata: Metadata = {
  /* Discord unfurls these links in chat, so the card art has to resolve to an
     absolute URL rather than to whatever host rendered the page. */
  metadataBase: new URL("https://benadams.dev"),
  /* The game goes by its own name: `absolute` keeps the site's "| benadams.dev"
     suffix off this page, and the template keeps it off the pages below. */
  title: { absolute: title, template: "%s" },
  description,
  openGraph: {
    title,
    description,
    type: "website",
    siteName: "benadams.dev",
    images: [{ url: "/river/og.jpg", width: 1200, height: 630, alt: "A paddle raft launching off a wave in a whitewater reach, an inner tube in the foreground" }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: ["/river/og.jpg"],
  },
};

export default function RiverLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${archivo.variable} ${plexMono.variable} ${SANS} bg-[#0d1113] text-[#f2efe3]`}>
      {children}
    </div>
  );
}
