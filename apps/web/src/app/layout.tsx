import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Emfin Support Desk — Unified Live Chat & Ticketing",
  description: "Multi-website customer support inbox with AI first-responder and email ticketing.",
  icons: {
    icon: [{ url: "/logo.webp", type: "image/webp" }],
    shortcut: "/logo.webp",
    apple: "/logo.webp",
  },
};

const themeInitScript = `
  try {
    var t = localStorage.getItem('emfin_theme');
    if (t === 'dark') document.documentElement.classList.add('dark');
  } catch (e) {}
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen overflow-hidden">{children}</body>
    </html>
  );
}
