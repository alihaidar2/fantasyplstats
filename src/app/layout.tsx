import type { Metadata } from "next";
import "./globals.css";
import { fontVariables } from "./fonts";
import Header from "@/components/layout/header";
import Footer from "@/components/layout/footer";
import Analytics from "@/components/layout/analytics";
import { ThemeProvider } from "@/hooks/use-theme";
import { rootMetadata } from "@/lib/metadata";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = rootMetadata;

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
          className="sr-only z-50 rounded-md bg-brand px-3 py-2 font-medium text-on-brand focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <ThemeProvider defaultTheme="system">
          <div className="min-h-dvh md:flex">
            <Header />
            <div className="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
              <main id="main" tabIndex={-1} className="page outline-none">
                {children}
              </main>
              <Footer />
            </div>
          </div>
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
