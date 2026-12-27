import type { Metadata, Viewport } from "next";
import "./globals.css";
import { fontVariables } from "./fonts";
import Header from "@/components/layout/header";
import Footer from "@/components/layout/footer";
import Analytics from "@/components/layout/analytics";
import { ThemeProvider } from "@/hooks/use-theme";
import { rootMetadata, rootViewport } from "@/lib/metadata";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = rootMetadata;
export const viewport: Viewport = rootViewport;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        {/* Applies a stored light or dark choice before the first paint (see src/lib/theme.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="antialiased">
        <a
          href="#main"
          className="sr-only z-50 rounded-full bg-panel px-4 py-2 font-semibold text-fg shadow-card focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <ThemeProvider defaultTheme="system">
          {/* overflow-x-clip: each page's band paints its grass as wide as the window (see .band in globals.css). */}
          <div className="flex min-h-dvh flex-col overflow-x-clip pb-[5.5rem] installed:pb-[6.5rem] nav:pb-0">
            <Header />
            <main id="main" tabIndex={-1} className="page outline-none">
              {children}
            </main>
            <Footer />
          </div>
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
