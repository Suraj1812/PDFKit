import type { MetadataRoute } from "next";
import { siteOrigin, siteRoutes } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return siteOrigin
    ? siteRoutes.map((path) => ({ url: new URL(path, siteOrigin).href }))
    : [];
}
