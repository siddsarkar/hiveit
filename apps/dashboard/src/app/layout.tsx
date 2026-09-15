import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { AppShell } from "../components/shell/AppShell.tsx";
import "./globals.css";
import { Providers } from "./providers.tsx";

export const metadata: Metadata = {
  title: "hiveit",
  description: "Self-hosted product analytics",
};

/** Bundled with the export, so an air-gapped install renders the same as any other. */
const outfit = localFont({
  src: "./fonts/outfit-latin.woff2",
  weight: "300 700",
  display: "swap",
  variable: "--font-outfit",
});

/**
 * Applies the stored theme before first paint. The root is dark unless the
 * viewer chose light, so only that choice needs stamping to avoid a flash.
 */
const THEME_BOOTSTRAP = `try{var t=localStorage.getItem("hiveit.theme");document.documentElement.setAttribute("data-theme",t==="light"?"light":"dark")}catch(e){}`;

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={outfit.variable}>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: fixed literal, no interpolation */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-screen bg-page text-ink antialiased">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
