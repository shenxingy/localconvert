import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://convert.alexshen.dev"),
  robots: { index: true, follow: true },
};

// `lang` is set on the locale layout's wrapper instead of here: this shell is
// rendered for every route including the bare `/` that middleware redirects
// away from, and guessing a language for it would be wrong half the time.
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html suppressHydrationWarning>
      <body className={`${inter.variable} font-sans antialiased`}>{children}</body>
    </html>
  );
}
