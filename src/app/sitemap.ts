import type { MetadataRoute } from "next";
import { fileConverterCopy } from "@/features/file-converter/copy";

export default function sitemap(): MetadataRoute.Sitemap {
  return Object.keys(fileConverterCopy).map((locale) => ({
    url: `https://convert.alexshen.dev/${locale}`,
    lastModified: new Date(),
    changeFrequency: "monthly" as const,
    priority: locale === "en" ? 1 : 0.8,
  }));
}
