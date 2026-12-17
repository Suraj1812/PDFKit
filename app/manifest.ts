import type { MetadataRoute } from "next";
import { description } from "@/lib/site";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PDFKit",
    short_name: "PDFKit",
    description,
    start_url: "/",
    display: "standalone",
    background_color: "#f6f4fc",
    theme_color: "#5541e7",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      {
        src: "/brand/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/brand/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
