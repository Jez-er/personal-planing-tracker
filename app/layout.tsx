import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = { title: "Планування" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="uk">
      <body className="bg-page text-ink min-h-screen font-sans antialiased">
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-8">{children}</main>
      </body>
    </html>
  );
}
