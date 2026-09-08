import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileConverter } from "@/features/file-converter/file-converter";
import { fileConverterCopy, type FileConverterLocale } from "@/features/file-converter/copy";
import "@/features/file-converter/file-converter.css";

interface Props {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!(locale in fileConverterCopy)) return {};
  const copy = fileConverterCopy[locale as FileConverterLocale];
  return {
    title: copy.title,
    description: copy.description,
    alternates: {
      canonical: `/${locale}`,
      languages: { en: "/en", "zh-CN": "/zh" },
    },
    openGraph: {
      title: copy.title,
      description: copy.description,
      url: `/${locale}`,
      type: "website",
      images: [{ url: "/icon.svg" }],
    },
  };
}

export default async function Page({ params }: Props) {
  const { locale } = await params;
  if (!(locale in fileConverterCopy)) notFound();
  return <FileConverter locale={locale as FileConverterLocale} />;
}
