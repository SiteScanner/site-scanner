import type { Metadata } from "next";
import { JetBrains_Mono, Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { APP_CONFIG } from "@/lib/config";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
  variable: "--font-display",
});

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono-base",
});

export const metadata: Metadata = {
  title: `${APP_CONFIG.name} — Deterministic Security & Vulnerability Reporting`,
  description: APP_CONFIG.tagline,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${inter.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        suppressHydrationWarning
        className="min-h-screen antialiased selection:bg-[#f2d6cc]/75 selection:text-[#15191e]"
      >
        {children}
      </body>
    </html>
  );
}
