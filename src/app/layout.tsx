import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "99 Group Employee Quiz Studio | PropTech AI Assessment",
  description:
    "Multi-step agentic quiz generator for 99 Group employees (Rumah123, 99.co, SRX) with live Google Search Grounding, Bloom's Taxonomy mapping, and LLM-as-a-Judge quality gate.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600&family=Manrope:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[var(--bg-paper)] text-[var(--ink-primary)] antialiased selection:bg-[var(--accent-sage)] selection:text-[var(--accent-forest)]">
        {children}
      </body>
    </html>
  );
}
