import type { Metadata, Viewport } from "next";
import { Geist_Mono, Lexend_Mega, Public_Sans } from "next/font/google";
import "./globals.css";

// Neubrutalist studio: Lexend Mega for loud display headings, Public Sans for everything else (from the
// ui-ux-pro-max "Neubrutalist Bold" pairing); Geist Mono for timecodes.
const lexendMega = Lexend_Mega({ subsets: ["latin"], variable: "--font-lexend-mega", display: "swap" });
const publicSans = Public_Sans({ subsets: ["latin"], variable: "--font-public", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: "OnCue — stay on script while you shoot",
  description: "Shoot from your script. OnCue follows where you are, ticks off each point as you say it, and tells you what you missed before you wrap.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fff6e5",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${lexendMega.variable} ${publicSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
