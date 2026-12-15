export const siteName = "PDFKit";
export const siteTitle = "PDFKit — Free Private PDF Editor";
export const description = "Edit PDF text, sign documents, merge or split pages, and make scanned PDFs searchable. PDFKit works in your browser and keeps files on your device.";

// Vercel exposes the production hostname on production and preview builds.
// SITE_URL can be used for a preferred custom domain on any static host.
function productionOrigin() {
  const systemDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const value = process.env.SITE_URL || (systemDomain ? `https://${systemDomain}` : undefined);
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
  } catch { return undefined; }
}

export const siteOrigin = productionOrigin();
export const siteBase = new URL(siteOrigin || "http://localhost:4173");
export const siteRoutes = ["/", "/start/", "/about/", "/privacy/"] as const;
export const shareImage = {
  url: "/brand/share.jpg",
  alt: "PDFKit — Your PDFs. Your workspace. A preview of the PDF editor.",
  width: 1200,
  height: 630,
  type: "image/jpeg",
};
