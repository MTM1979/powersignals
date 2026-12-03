import type { ReactNode } from "react";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { ScrollManager } from "./ScrollManager";
import { Ticker } from "./Ticker";

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <Header />
      <Ticker />
      <main id="main-content">{children}</main>
      <Footer />
      <ScrollManager />
    </div>
  );
}
