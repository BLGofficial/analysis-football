import type { Metadata, Viewport } from "next";
import { Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";

import { cn } from "@/lib/utils";

import "./globals.css";

const sofiaSans = Sofia_Sans({ variable: "--font-sofia-sans", subsets: ["latin", "latin-ext"], display: "swap" });
const sofiaCondensed = Sofia_Sans_Extra_Condensed({ variable: "--font-sofia-condensed", subsets: ["latin", "latin-ext"], display: "swap" });

export const metadata: Metadata = {
  title: "Live matches • D3VIG Football Analyzer",
  description: "Live scores, match stats, event timelines and lineups from the top football leagues.",
};

export const viewport: Viewport = {
  themeColor: "#060807",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={cn("dark h-full antialiased", sofiaSans.variable, sofiaCondensed.variable)}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
