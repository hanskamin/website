import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import Experience from "./experience/Experience";

const sans = localFont({
  variable: "--font-sans",
  src: [
    { path: "./fonts/sans-400.woff2", weight: "400" },
    { path: "./fonts/sans-500.woff2", weight: "500" },
    { path: "./fonts/sans-600.woff2", weight: "600" },
    { path: "./fonts/sans-700.woff2", weight: "700" },
  ],
});

const matchSerif = localFont({
  variable: "--match-serif",
  src: "./fonts/serif.woff2",
  preload: false,
});

export const metadata: Metadata = {
  title: { default: "Hans Kamin", template: "%s · Hans Kamin" },
  description: "Hans Kamin -- musician, tennis player, software engineer. Live from Centre Court.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f7f5eb",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${sans.variable} ${matchSerif.variable}`}>
      <body>
        <Experience />
        {children}
      </body>
    </html>
  );
}
