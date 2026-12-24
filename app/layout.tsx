import Link from "next/link";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import { Suspense } from "react";
import BrandMark from "./BrandMark";
import CallProvider from "./calls/CallProvider";
import OnboardingGate from "./OnboardingGate";
import { PreferencesProvider } from "./PreferencesProvider";
import LoginAlert from "./LoginAlert";
import SecurityGate from "./SecurityGate";
import SiteHeader from "./SiteHeader";
import Tour from "./Tour";
import "./globals.css";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });
const sans = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata = {
  title: "Bandmates - Find your people",
  description: "Meet musicians around the world who share your sound and make something together.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${display.variable} ${sans.variable}`}>
      <body>
        <PreferencesProvider>
          <a className="skip-link" href="#main-content">Skip to main content</a>
          <SecurityGate>
          <SiteHeader />
          <LoginAlert />
          <Suspense fallback={null}><OnboardingGate /></Suspense>
          <Suspense fallback={null}><Tour /></Suspense>
          <CallProvider><main id="main-content" tabIndex={-1}>{children}</main></CallProvider>
          </SecurityGate>
          <footer className="site-footer">
            <Link className="brand footer-brand" href="/"><BrandMark />bandmates<span className="brand-period">.</span></Link>
            <span>Good music has no borders.</span>
            <Link className="footer-settings" href="/settings">Accessibility &amp; settings</Link>
          </footer>
        </PreferencesProvider>
      </body>
    </html>
  );
}
