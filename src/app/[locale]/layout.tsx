import { notFound } from "next/navigation";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { fileConverterCopy, type FileConverterLocale } from "@/features/file-converter/copy";

export function generateStaticParams() {
  return Object.keys(fileConverterCopy).map((locale) => ({ locale }));
}

const OTHER: Record<string, string> = { en: "zh", zh: "en" };
const LABEL: Record<string, string> = { en: "中文", zh: "English" };

interface Props {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  // A path like /de would otherwise render an empty shell with no copy in it.
  if (!(locale in fileConverterCopy)) notFound();
  const key = locale as FileConverterLocale;

  return (
    <ThemeProvider>
      {/* The reading column is this wrapper, and `main` is its exact width.
          The padding lives out here on purpose: a browser test asserts that
          the converter spans `main` edge to edge, which is false the moment
          `main` itself carries horizontal padding. */}
      <div
        lang={locale === "zh" ? "zh-CN" : "en"}
        className="max-w-2xl mx-auto px-6 min-h-screen flex flex-col"
      >
        <header className="pt-10 pb-6 flex items-center justify-between">
          <a href={`/${locale}`} className="font-medium text-text-primary no-underline">
            LocalConvert
          </a>
          <div className="flex items-center gap-4 text-sm">
            <a href={`/${OTHER[key]}`} className="text-text-secondary hover:text-accent">
              {LABEL[key]}
            </a>
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="py-10 text-sm text-text-tertiary">
          by{" "}
          <a href="https://alexshen.dev" className="hover:text-accent">
            Alex Shen
          </a>
          {" · "}
          <a href="https://github.com/shenxingy/localconvert" className="hover:text-accent">
            Source
          </a>
        </footer>
      </div>
    </ThemeProvider>
  );
}
