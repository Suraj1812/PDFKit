import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/manrope/wght.css";
import {
  description,
  shareImage,
  siteBase,
  siteName,
  siteOrigin,
  siteTitle,
} from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: siteBase,
  title: { default: siteTitle, template: "%s | PDFKit" },
  description,
  applicationName: siteName,
  category: "Productivity",
  referrer: "strict-origin-when-cross-origin",
  keywords: [
    "free PDF editor",
    "edit PDF text",
    "client-side PDF editor",
    "merge PDF",
    "split PDF",
    "sign PDF",
    "offline PDF tools",
    "PDF OCR",
  ],
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32", type: "image/x-icon" },
      { url: "/brand/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/icon-96.png", sizes: "96x96", type: "image/png" },
      { url: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: {
      url: "/brand/apple-touch.png",
      sizes: "180x180",
      type: "image/png",
    },
  },
  manifest: "/manifest.webmanifest",
  robots: {
    index: process.env.VERCEL_ENV !== "preview",
    follow: true,
    googleBot: {
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    url: siteOrigin ? "/" : undefined,
    title: siteTitle,
    description,
    siteName,
    locale: "en_US",
    images: [shareImage],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description,
    images: [{ url: shareImage.url, alt: shareImage.alt }],
  },
};

export const viewport: Viewport = {
  themeColor: "#5541e7",
  colorScheme: "light dark",
};

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: siteName,
  description,
  url: siteOrigin,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Any operating system with a modern web browser",
  browserRequirements: "Requires JavaScript, WebAssembly and Canvas",
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
  featureList: [
    "Edit PDF text and images",
    "Reorder, merge and split pages",
    "Fill PDF forms",
    "Sign PDFs",
    "Recognize scanned text",
    "Export PDFs and images",
  ],
  image: new URL(shareImage.url, siteBase).href,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        {children}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
          }}
        />
      </body>
    </html>
  );
}
