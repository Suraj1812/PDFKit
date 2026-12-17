import type { Metadata } from "next";
import { siteOrigin } from "@/lib/site";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowRight,
  FileText,
  FolderOpen,
  GlobeLock,
  Layers3,
  ScanText,
} from "lucide-react";
import { Brand } from "@/components/editor/ui";

export const metadata: Metadata = {
  title: "Edit and organize PDFs privately",
  description:
    "Open PDFs on your device, edit original text, organize pages and export. Try PDFKit with a sample document.",
  alternates: siteOrigin ? { canonical: "/start/" } : undefined,
};

export default function StartPage() {
  return (
    <div className="start-page">
      <header className="site-header">
        <Brand href="/start/" />
        <nav>
          <Link href="/about/">About</Link>
          <Link href="/privacy/">Privacy</Link>
          <Link className="button primary" href="/">
            Open workspace <ArrowRight size={16} />
          </Link>
        </nav>
      </header>
      <main>
        <section className="start-hero">
          <div className="start-copy">
            <span className="site-flag">
              <GlobeLock size={15} /> A private workspace for PDFs
            </span>
            <h1>
              Edit PDFs.
              <br />
              Keep them yours.
            </h1>
            <p>
              Change text, organize pages, and sign documents directly in your
              browser. Your files stay on your device.
            </p>
            <div className="start-actions">
              <Link className="button primary" href="/?open=1">
                <FolderOpen size={17} /> Open a PDF
              </Link>
              <Link className="button secondary" href="/?sample=1">
                Try the sample <ArrowRight size={16} />
              </Link>
            </div>
          </div>
          <div className="hero-document">
            <div className="hero-tab">
              <FileText size={15} /> The Atrium Project.pdf
            </div>
            <div className="hero-paper">
              <div className="hero-paper-label">
                FORM &amp; FIELD<span>CONCEPT PROPOSAL / 2026</span>
              </div>
              <strong>
                The Atrium
                <br />
                Project
              </strong>
              <p>A courtyard retreat shaped by light and material.</p>
              <div
                className="hero-photo"
                role="img"
                aria-label="Terracotta courtyard with a monumental arch"
              />
            </div>
          </div>
        </section>
        <section className="start-features" aria-label="PDFKit features">
          <article>
            <FileText />
            <h2>Edit original text</h2>
            <p>Make changes to supported PDF text and image objects.</p>
          </article>
          <article>
            <Layers3 />
            <h2>Organize pages</h2>
            <p>Reorder, merge, rotate and split documents.</p>
          </article>
          <article>
            <ScanText />
            <h2>Search scanned pages</h2>
            <p>Recognize English and Hindi text with local OCR.</p>
          </article>
          <article>
            <ArrowDownToLine />
            <h2>Export your work</h2>
            <p>Save PDFs, selected pages, images and plain text.</p>
          </article>
        </section>
      </main>
    </div>
  );
}
