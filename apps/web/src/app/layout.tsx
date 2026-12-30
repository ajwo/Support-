import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Emfin Support Desk — Unified Live Chat & Ticketing",
  description: "Multi-website customer support inbox with AI first-responder and email ticketing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen overflow-hidden">{children}</body>
    </html>
  );
}
