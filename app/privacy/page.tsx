import type { Metadata } from "next";
import { siteOrigin } from "@/lib/site";
import Link from "next/link";
import { Brand } from "@/components/editor/ui";
export const metadata: Metadata = { title: "Privacy", description: "Learn how PDFKit handles local PDF processing, local document storage and external links.", alternates: siteOrigin ? { canonical: "/privacy/" } : undefined };

export default function PrivacyPage() {
  return <div className="start-page"><header className="site-header"><Brand /><Link className="button primary" href="/">Open workspace</Link></header><main className="site-article">
    <h1>Privacy</h1><p>PDFKit processes PDFs in your browser. The app serves static software, worker, font and OCR files from the same website. It has no upload endpoint, account or analytics.</p>
    <h2>Files on this device</h2><p>Editing keeps documents in memory. Choosing “Save on this device” stores the latest revision in this browser’s IndexedDB. Remove saved copies from the Recent files dialog or clear the site’s storage in browser settings.</p>
    <h2>External links</h2><p>Links inside PDFs require an explicit click. Links can take you to sites with their own privacy policies.</p>
  </main></div>;
}
