import type { Metadata, Viewport } from "next";
import { Archivo, Courier_Prime } from "next/font/google";
import "./globals.css";

// Archivo for the interface (has a width axis we use for condensed stage labels);
// Courier Prime for script lines — the screenplay typeface creators recognise.
const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo", axes: ["wdth"], display: "swap" });
const courier = Courier_Prime({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-courier", display: "swap" });

export const metadata: Metadata = {
  title: "OnCue — stay on script while you shoot",
  description: "Shoot from your script. OnCue follows where you are, ticks off each point as you say it, and tells you what you missed before you wrap.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f5f6f2",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${courier.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
