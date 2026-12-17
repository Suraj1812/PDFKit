import type { Metadata } from "next";
import { siteOrigin } from "@/lib/site";
import Link from "next/link";
import { Brand } from "@/components/editor/ui";
export const metadata: Metadata = {
  title: "About PDFKit",
  description:
    "Learn how PDFKit uses open-source browser technologies to edit your PDFs locally.",
  alternates: siteOrigin ? { canonical: "/about/" } : undefined,
};

export default function AboutPage() {
  return (
    <div className="start-page">
      <header className="site-header">
        <Brand />
        <Link className="button primary" href="/">
          Open workspace
        </Link>
      </header>
      <main className="site-article">
        <h1>About PDFKit</h1>
        <p>
          PDFKit is an open-source, browser-based workspace for editing and
          organizing PDFs. It uses PDF.js, PDFium, pdf-lib and Tesseract.js.
        </p>
        <h2>Editing PDFs</h2>
        <p>
          Native editing supports eligible top-level text and images. PDF
          layout, embedded fonts and sharing can affect editable scope. Scan
          recognition can add an invisible searchable layer while keeping the
          scan visible.
        </p>
        <p>
          <a href="/licenses/index.txt">Third-party licenses</a> ·{" "}
          <Link href="/privacy/">Privacy policy</Link>
        </p>
      </main>
    </div>
  );
}
