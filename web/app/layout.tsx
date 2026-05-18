import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creative Pipeline Dashboard",
  description: "Review generated campaign creatives from the creative automation pipeline",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav style={{
          borderBottom: "1px solid var(--border)",
          padding: "12px 24px",
          display: "flex",
          alignItems: "center",
          gap: "16px",
          background: "var(--surface)",
        }}>
          <a href="/" style={{ fontWeight: 700, fontSize: 16, color: "var(--text)" }}>
            <span style={{ color: "var(--accent)" }}>●</span> Creative Pipeline
          </a>
          <span style={{ color: "var(--border)" }}>|</span>
          <a href="/" style={{ color: "var(--text-muted)", fontSize: 13 }}>Run Report</a>
        </nav>
        <main style={{ maxWidth: 1100, margin: "0 auto", padding: "32px 24px" }}>
          {children}
        </main>
      </body>
    </html>
  );
}
