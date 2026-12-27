export type ConverterMode = "media" | "imagePdf" | "pdf" | "image";
export type MediaTarget = "mp3" | "wav" | "m4a";
export type MediaQuality = "compact" | "balanced" | "high";
export type ImageTarget = "image/png" | "image/jpeg" | "image/webp";
export type ImageCrop = "original" | "square" | "4:3" | "16:9";
export type ImageRotation = 0 | 90 | 180 | 270;
export type PdfOperation = "merge" | "arrange" | "rotate";

export const mediaBitrates: Record<Exclude<MediaTarget, "wav">, Record<MediaQuality, string>> = {
  mp3: { compact: "96k", balanced: "160k", high: "256k" },
  m4a: { compact: "96k", balanced: "160k", high: "256k" },
};

export const audioInputTypes = [
  "application/ogg",
  "audio/aac",
  "audio/flac",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
  "audio/opus",
  "audio/wav",
  "audio/x-wav",
  "video/mpeg",
  "audio/webm",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
  "video/x-msvideo",
] as const;

export const imageOutputTypes = ["image/png", "image/jpeg", "image/webp"] as const;
export const imageInputTypes = [...imageOutputTypes, "image/bmp"] as const;

export function imageTargets(inputType: string): ImageTarget[] {
  return imageOutputTypes.filter((type) => type !== inputType);
}

export function outputName(name: string, extension: string): string {
  const base = name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "converted";
  return `${base}.${extension.replace(/^\./, "")}`;
}

export function acceptsFile(mode: ConverterMode, file: Pick<File, "type" | "name">): boolean {
  if (mode === "media") {
    return audioInputTypes.includes(file.type as (typeof audioInputTypes)[number]) || /\.(aac|avi|flac|m4a|mkv|mov|mp3|mp4|mpeg|mpg|oga|ogg|opus|wav|webm)$/i.test(file.name);
  }
  if (mode === "pdf") {
    return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  }
  return imageInputTypes.includes(file.type as (typeof imageInputTypes)[number]) || /\.(bmp|png|jpe?g|webp)$/i.test(file.name);
}

export type ConverterSettings = {
  image: { target: ImageTarget; crop: ImageCrop; maxEdge: string; rotation: ImageRotation; quality: number };
  media: { target: MediaTarget; quality: MediaQuality; start: string; end: string };
  pdf: { operation: PdfOperation; pages: string; rotation: number };
};

// What a saved file was made with, besides the files themselves: two equal keys give the same file.
export function settingsKey(mode: ConverterMode, { image, media, pdf }: ConverterSettings): string {
  if (mode === "image") return JSON.stringify([mode, image.target, image.crop, image.maxEdge, image.rotation, image.quality]);
  if (mode === "media") {
    // As text, because JSON has no NaN: a time that cannot be read would count as an open end.
    return JSON.stringify([mode, media.target, media.quality, String(typedSeconds(media.start) ?? 0), String(typedSeconds(media.end))]);
  }
  if (mode === "pdf") return JSON.stringify([mode, pdf.operation, pdf.pages, pdf.rotation]);
  return mode;
}

// The seconds in a time field: null when it is empty, NaN when its text is no time. Nine digits are 31 years.
export function typedSeconds(text: string): number | null {
  const typed = text.normalize("NFKC").trim().replace(",", ".");
  if (typed === "") return null;
  return /^(\d{1,9}(\.\d*)?|\.\d+)$/.test(typed) ? Number(typed) : NaN;
}

export function inputSeconds(seconds: number): string {
  return String(Math.round(Math.max(0, seconds) * 1000) / 1000);
}

// Where a dragged handle may stand: inside the recording, and never past the other handle.
// The end handle at the very end leaves the end open, so nothing is cut off should the stated length be too short.
// Only handles are held back like this. A typed time stays as typed; the conversion takes it or says why not.
export function handleTime(boundary: "start" | "end", seconds: number, other: string, duration: number): string {
  const opposite = typedSeconds(other);
  if (boundary === "start") {
    const end = opposite !== null && opposite < duration ? opposite : duration;
    return inputSeconds(Math.min(seconds, end - 0.01));
  }
  const end = Math.max(seconds, (opposite || 0) + 0.01);
  return end > duration - 0.01 ? "" : inputSeconds(end);
}

// Above this many MB the page advises caution. Never a hard limit.
export function recommendedLimitMb(mode: ConverterMode, touchScreen: boolean): number {
  if (mode === "media") return touchScreen ? 250 : 1024;
  if (mode === "image") return touchScreen ? 30 : 100;
  return touchScreen ? 100 : 500;
}

export function parsePageSelection(value: string, pageCount: number): number[] {
  const selection: number[] = [];
  const seen = new Set<number>();
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0 || pageCount < 1) throw new Error("invalid page selection");

  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) throw new Error("invalid page selection");
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < 1 || start > pageCount || end > pageCount) throw new Error("page out of range");
    const direction = start <= end ? 1 : -1;
    for (let page = start; ; page += direction) {
      const index = page - 1;
      if (seen.has(index)) throw new Error("duplicate page");
      seen.add(index);
      selection.push(index);
      if (page === end) break;
    }
  }
  return selection;
}

export function imageCropSize(width: number, height: number, crop: ImageCrop): { width: number; height: number } {
  if (crop === "original") return { width, height };
  const ratio = crop === "square" ? 1 : crop === "4:3" ? 4 / 3 : 16 / 9;
  if (width / height > ratio) return { width: height * ratio, height };
  return { width, height: width / ratio };
}

export function imageOutputSize(
  width: number,
  height: number,
  crop: ImageCrop,
  maxEdge: number | null,
  rotation: ImageRotation,
): { width: number; height: number } {
  const cropped = imageCropSize(width, height, crop);
  const scale = maxEdge ? Math.min(1, maxEdge / Math.max(cropped.width, cropped.height)) : 1;
  const scaled = {
    width: Math.max(1, Math.round(cropped.width * scale)),
    height: Math.max(1, Math.round(cropped.height * scale)),
  };
  return rotation === 90 || rotation === 270
    ? { width: scaled.height, height: scaled.width }
    : scaled;
}

export function formatBytes(bytes: number, locale: "en" | "zh"): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB${locale === "zh" ? "" : ""}`;
}
