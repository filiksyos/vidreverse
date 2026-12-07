import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

const description = "Turn public Instagram videos and Facebook Reels into AI prompts you can use to recreate them.";

export const metadata: Metadata = {
  metadataBase: new URL("https://vidreverse.com"),
  title: "VidReverse",
  description,
  alternates: { canonical: "/" },
  openGraph: { type: "website", title: "VidReverse", description, url: "/" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full bg-[#fffdf8] antialiased`}>
      <body className="min-h-full">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
