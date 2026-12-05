import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource/inter-tight/600.css";
import "@fontsource/inter-tight/700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "JobsMap – Where Singapore's most wanted employers work",
  description: "A map of Singapore's most sought-after local and foreign employers, with addresses, nearest MRT and careers links.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1513" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-SG">
      <body>{children}</body>
    </html>
  );
}
