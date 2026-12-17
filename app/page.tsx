import type { Metadata } from "next";
import { ClientWorkspace } from "@/components/editor/client-workspace";
import { siteOrigin } from "@/lib/site";

export const metadata: Metadata = {
  alternates: siteOrigin ? { canonical: "/" } : undefined,
};

export default function Home() {
  return (
    <>
      <ClientWorkspace />
      <noscript>
        <main>
          <h1>PDFKit</h1>
          <p>
            Free browser-based PDF editor. Enable JavaScript to edit, sign,
            merge and split PDFs locally.
          </p>
        </main>
      </noscript>
    </>
  );
}
