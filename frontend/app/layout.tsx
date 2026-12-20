import OfflineNotice from "@/components/OfflineNotice";
import PageCards from "@/components/PageCards";
import type { Metadata, Viewport } from "next";
import { Lora, Inter } from "next/font/google";
import "./globals.css";
import { SPLASH_SCREENS } from "@/lib/splash-screens";
import { LedgerMain, DesktopTopBar, MobileTopBar, TabBar, AddBookFab, PredictFab } from "@/components/Nav";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import SearchOverlay from "@/components/SearchOverlay";
import AppearanceSheet from "@/components/AppearanceSheet";
import { PredictJobsProvider } from "@/lib/predict-jobs";
import { PredictJobBanner } from "@/components/PredictJobStatus";
import UndoToast from "@/components/UndoToast";
import { APPEARANCE_BOOT_SCRIPT } from "@/lib/appearance";

const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "The Reading Ledger",
  description: "A working record of books read, rated, and predicted.",
  // Installable-PWA wiring. The manifest is a static file in `public/` rather
  // than an `app/manifest.ts` route on purpose: the auth proxy's matcher already
  // excludes `*.json`, so /manifest.json is reachable signed-out, whereas the
  // generated route's /manifest.webmanifest would be gated (see proxy.ts).
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-180.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Ledger",
    // Parchment ground behind the status bar, matching background_color.
    statusBarStyle: "default",
    // Shown while the installed app launches, instead of a blank white flash.
    startupImage: SPLASH_SCREENS,
  },
  // Next 16 emits only the standard `mobile-web-app-capable`; iOS still needs
  // Apple's own tag before it will show the apple-touch-startup-image launch
  // screens above (without it, a home-screen launch is a blank flash).
  other: { "apple-mobile-web-app-capable": "yes" },
};

// `themeColor` is a viewport export, not metadata, since Next 14 (it is
// deprecated on `metadata`). #FFFCF5 is --color-surface — the sticky Nav's
// background — so the browser/OS chrome blends into the header.
export const viewport: Viewport = {
  // Matches the surface behind the status bar in each scheme (--color-surface
  // light / dark), so the OS chrome blends into the app in both.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFCF5" },
    { media: "(prefers-color-scheme: dark)", color: "#232823" },
  ],
  // Edge-to-edge on notched phones: the page draws under the status bar / home
  // indicator area and the shell pads itself with env(safe-area-inset-*) (top
  // bar, tab bar, main column) — the installed app no longer sits in a box.
  viewportFit: "cover",
};

export default function RootLayout({
  children,
  modal,
}: Readonly<{
  children: React.ReactNode;
  /** The @modal parallel slot — the Add-a-Book or Predict sheet when a floating button opens it. */
  modal: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: the appearance script below sets data-* /
    // color-scheme on <html> before React hydrates.
    <html lang="en" className={`${lora.variable} ${inter.variable}`} suppressHydrationWarning>
      <head>
        {/* Appearance settings (lib/appearance.ts), applied before the first paint
            so a dark-mode reader never sees a light flash. */}
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-screen flex flex-col" suppressHydrationWarning>
        <a href="#ledger-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[9999] focus:rounded-xl focus:p-3 focus:bg-(--color-surface) focus:text-(--color-ink)">Skip to main content</a>
        <ServiceWorkerRegistrar />
        {/* A prediction run is minutes of LLM calls. Its state lives in this
            provider — ABOVE {children} — so switching tabs unmounts the Predict
            page but not the work: the run keeps going, the nav shows a live
            pill, and the banner announces the finish from whatever page the
            reader has wandered to. Inert (and free) until a run is started. */}
        <PredictJobsProvider>
          {/* App shell: a slim top bar on desktop; on phones a compact top bar +
              fixed bottom tab bar (see components/Nav.tsx). The main column
              carries bottom padding on phones so content clears the tab bar
              and the home indicator. overflow-x-clip on <main> (clip, not
              hidden, so sticky still works): one over-wide row must never
              widen the page — on iOS that drags the fixed tab bar with it. */}
          <DesktopTopBar />
          <MobileTopBar />
          <LedgerMain>
            <OfflineNotice />
            <PageCards>{children}</PageCards>
          </LedgerMain>
          <TabBar />
          <PredictFab />
          <AddBookFab />
          <SearchOverlay />
          <AppearanceSheet />
          {modal}
          <PredictJobBanner />
          <UndoToast />
        </PredictJobsProvider>
      </body>
    </html>
  );
}
