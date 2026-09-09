import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "../components/shell/AppShell.tsx";
import "./globals.css";
import { Providers } from "./providers.tsx";

export const metadata: Metadata = {
  title: "hiveit",
  description: "Self-hosted product analytics",
};

/**
 * Applies the stored theme before first paint. Without this the page flashes
 * the system theme on every navigation in a static export.
 */
const THEME_BOOTSTRAP = `try{var t=localStorage.getItem("hiveit.theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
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
