import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { DEFAULT_READING_MODE } from "@/lib/plain/config";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { FamilyBadge } from "@/components/family-badge";
import { StaleBuildReload } from "@/components/stale-build-reload";
import { NewVersionNotice } from "@/components/new-version-notice";
import { STALE_BUILD_HEAD_SCRIPT } from "@/lib/stale-build";
import { clientErrorHeadScript } from "@/lib/client-errors";
import { BUILD_ID } from "@/lib/build-id";
import { ClientWatch } from "@/components/client-watch";
import { QuietNote, SiteAnalytics } from "@/components/quiet-note";
import appCss from "../styles.css?url";
import { NEW_HERE_HEAD_SCRIPT } from "@/lib/plain/new-here";
import geistLatin from "../assets/fonts/geist-latin.woff2?url";

const APP_NAME = "Pulse Desk";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: APP_NAME },
      { name: "description", content: "Public-data market and event desk with entry and exit signals." },
      // The browser bar follows the theme: the page's own background in each, matching styles.css.
      { name: "theme-color", content: "#f5f6fb", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#090b14", media: "(prefers-color-scheme: dark)" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      // ux2: one typeface (Geist, OFL), served from the site itself: no outside font host, no second family.
      { rel: "preload", href: geistLatin, as: "font", type: "font/woff2", crossOrigin: "anonymous" },
    ],
  }),
  component: () => (
    <html lang="en" data-reading={DEFAULT_READING_MODE} suppressHydrationWarning>
      <head>
        {/* First in the head: the error reporter (src/lib/client-errors.ts), then the stale-build guard
            (src/lib/stale-build.ts), so both are listening before any site script is asked for. */}
        <script dangerouslySetInnerHTML={{ __html: clientErrorHeadScript(BUILD_ID) }} />
        <script dangerouslySetInnerHTML={{ __html: STALE_BUILD_HEAD_SCRIPT }} />
        {/* tabs15: hides Today's first-visit guide before the first paint when it was closed (no late shift). */}
        <script dangerouslySetInnerHTML={{ __html: NEW_HERE_HEAD_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        <ClientWatch />
        <PreviewHostBridge />
        <StaleBuildReload />
        <NewVersionNotice />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <FamilyBadge />
        <QuietNote />
        {/* Vercel Web Analytics (owner 2026-12-14): page views only, read in the Vercel dashboard. Not in the quiet
            view (weak1, src/lib/quiet-view.ts): those loads are the desk's own checks, not visitors. */}
        <SiteAnalytics />
        <Scripts />
      </body>
    </html>
  ),
});
