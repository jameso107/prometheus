import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { SyncButton } from "@/components/SyncButton";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Prometheus — World Cup Predictions",
  description:
    "Statistics, news and model-driven predictions for every World Cup match.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
            <Link href="/" className="flex items-center gap-2">
              <span className="text-xl">🔥</span>
              <span className="font-semibold tracking-tight">
                Prometheus
              </span>
              <span className="hidden text-xs text-muted sm:inline">
                World Cup intelligence
              </span>
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              <Link
                href="/"
                className="rounded-md px-3 py-1.5 text-muted hover:bg-surface hover:text-foreground"
              >
                Calendar
              </Link>
              <Link
                href="/accuracy"
                className="rounded-md px-3 py-1.5 text-muted hover:bg-surface hover:text-foreground"
              >
                Model
              </Link>
              <SyncButton />
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6">
          {children}
        </main>
        <footer className="border-t border-border py-4 text-center text-xs text-muted">
          Elo + Poisson model · football-data.org · Google News · optional Claude
          analysis
        </footer>
      </body>
    </html>
  );
}
