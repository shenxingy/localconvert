import { degrees, PDFDocument } from "pdf-lib";
import {
  imageCropSize,
  mediaBitrates,
  type ImageCrop,
  type ImageRotation,
  type ImageTarget,
  type MediaQuality,
  type MediaTarget,
} from "./core";

let mediaEngine: import("@ffmpeg/ffmpeg").FFmpeg | null = null;
let engineStops = 0;

// FFmpeg read the file and wrote no sound: the start lies beyond its end, or there is no sound in it.
export class NothingEncodedError extends Error {}

export function createDownload(blob: Blob, name: string, autoDownload: boolean): string {
  const url = URL.createObjectURL(blob);
  if (autoDownload) {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
  }
  return url;
}

export async function imageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}> {
  if ("createImageBitmap" in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Older Safari releases can expose createImageBitmap but reject some otherwise decodable files.
    }
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    close: () => URL.revokeObjectURL(url),
  };
}

export async function canvasFor(
  file: File,
  options?: { crop: ImageCrop; maxEdge: number | null; rotation: ImageRotation },
): Promise<HTMLCanvasElement> {
  const decoded = await imageSource(file);
  const crop = options?.crop ?? "original";
  const cropped = imageCropSize(decoded.width, decoded.height, crop);
  const sourceX = (decoded.width - cropped.width) / 2;
  const sourceY = (decoded.height - cropped.height) / 2;
  const scale = options?.maxEdge
    ? Math.min(1, options.maxEdge / Math.max(cropped.width, cropped.height))
    : 1;
  const baseWidth = Math.max(1, Math.round(cropped.width * scale));
  const baseHeight = Math.max(1, Math.round(cropped.height * scale));
  const rotation = options?.rotation ?? 0;
  const canvas = document.createElement("canvas");
  canvas.width = rotation === 90 || rotation === 270 ? baseHeight : baseWidth;
  canvas.height = rotation === 90 || rotation === 270 ? baseWidth : baseHeight;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable");
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(rotation * Math.PI / 180);
    context.drawImage(
      decoded.source,
      sourceX,
      sourceY,
      cropped.width,
      cropped.height,
      -baseWidth / 2,
      -baseHeight / 2,
      baseWidth,
      baseHeight,
    );
  } finally {
    decoded.close();
  }
  return canvas;
}

export function canvasBlob(canvas: HTMLCanvasElement, type: ImageTarget, quality = 0.92): Promise<Blob> {
  if (type === "image/jpeg") {
    const flattened = document.createElement("canvas");
    flattened.width = canvas.width;
    flattened.height = canvas.height;
    const context = flattened.getContext("2d");
    if (!context) throw new Error("Canvas is unavailable");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, flattened.width, flattened.height);
    context.drawImage(canvas, 0, 0);
    canvas = flattened;
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob || blob.type !== type) reject(new Error("Image encoding failed"));
      else resolve(blob);
    }, type, quality);
  });
}

export async function imagesToPdf(files: File[]): Promise<Blob> {
  const pdf = await PDFDocument.create();
  for (const file of files) {
    const canvas = await canvasFor(file);
    const blob = await canvasBlob(canvas, file.type === "image/jpeg" ? "image/jpeg" : "image/png");
    const bytes = await blob.arrayBuffer();
    const image = blob.type === "image/jpeg" ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
    const portrait = image.height >= image.width;
    const [pageWidth, pageHeight] = portrait ? [595.28, 841.89] : [841.89, 595.28];
    const margin = 28;
    const scale = Math.min((pageWidth - margin * 2) / image.width, (pageHeight - margin * 2) / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    const page = pdf.addPage([pageWidth, pageHeight]);
    page.drawImage(image, {
      x: (pageWidth - width) / 2,
      y: (pageHeight - height) / 2,
      width,
      height,
    });
  }
  return new Blob([Uint8Array.from(await pdf.save())], { type: "application/pdf" });
}

export async function mergePdfs(files: File[]): Promise<Blob> {
  const merged = await PDFDocument.create();
  for (const file of files) {
    const source = await PDFDocument.load(await file.arrayBuffer());
    const pages = await merged.copyPages(source, source.getPageIndices());
    pages.forEach((page) => merged.addPage(page));
  }
  return new Blob([Uint8Array.from(await merged.save())], { type: "application/pdf" });
}

export async function getPdfPageCount(file: File): Promise<number> {
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  return pdf.getPageCount();
}

export async function arrangePdf(file: File, pages: number[]): Promise<Blob> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, pages);
  copied.forEach((page) => output.addPage(page));
  return new Blob([Uint8Array.from(await output.save())], { type: "application/pdf" });
}

export async function rotatePdf(file: File, pages: number[], rotation: 90 | 180 | 270): Promise<Blob> {
  const pdf = await PDFDocument.load(await file.arrayBuffer());
  for (const pageIndex of pages) {
    const page = pdf.getPage(pageIndex);
    page.setRotation(degrees((page.getRotation().angle + rotation) % 360));
  }
  return new Blob([Uint8Array.from(await pdf.save())], { type: "application/pdf" });
}

const mediaOutputs: Record<MediaTarget, { codecArgs: string[]; mime: string }> = {
  mp3: { codecArgs: ["-codec:a", "libmp3lame"], mime: "audio/mpeg" },
  wav: { codecArgs: ["-codec:a", "pcm_s16le"], mime: "audio/wav" },
  m4a: { codecArgs: ["-codec:a", "aac"], mime: "audio/mp4" },
};

async function loadMediaEngine(): Promise<import("@ffmpeg/ffmpeg").FFmpeg> {
  const stops = engineStops;
  const { FFmpeg } = await import("@ffmpeg/ffmpeg");
  if (stops !== engineStops) throw new Error("The media engine was stopped before it was loaded");
  if (!mediaEngine) mediaEngine = new FFmpeg();
  if (!mediaEngine.loaded) {
    await mediaEngine.load({
      coreURL: "/ffmpeg/ffmpeg-core.js",
      wasmURL: "/ffmpeg/ffmpeg-core.wasm",
    });
  }
  return mediaEngine;
}

function mediaInputName(file: File): string {
  const extension = file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "input";
  return `input.${extension}`;
}

export async function analyzeMediaWaveform(source: Blob, sampleCount = 96): Promise<{
  duration: number;
  peaks: number[];
}> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await source.arrayBuffer());
    const peaks = Array.from({ length: sampleCount }, (_, sampleIndex) => {
      const start = Math.floor(sampleIndex / sampleCount * decoded.length);
      const end = Math.max(start + 1, Math.floor((sampleIndex + 1) / sampleCount * decoded.length));
      let peak = 0;
      for (let channelIndex = 0; channelIndex < decoded.numberOfChannels; channelIndex += 1) {
        const channel = decoded.getChannelData(channelIndex);
        const stride = Math.max(1, Math.floor((end - start) / 64));
        for (let index = start; index < end; index += stride) peak = Math.max(peak, Math.abs(channel[index] ?? 0));
      }
      return peak;
    });
    const maximum = Math.max(...peaks, 0.001);
    return {
      duration: decoded.duration,
      peaks: peaks.map((peak) => Math.max(0.08, peak / maximum)),
    };
  } finally {
    await context.close();
  }
}

export async function createMediaPreview(
  file: File,
  onProgress: (progress: number) => void,
): Promise<Blob> {
  const [{ fetchFile }, ffmpeg] = await Promise.all([
    import("@ffmpeg/util"),
    loadMediaEngine(),
  ]);
  const input = mediaInputName(file);
  const output = "preview.mp3";
  const progressHandler = ({ progress }: { progress: number }) => onProgress(Math.max(0, Math.min(1, progress)));
  ffmpeg.on("progress", progressHandler);
  try {
    await ffmpeg.writeFile(input, await fetchFile(file));
    const code = await ffmpeg.exec(["-i", input, "-vn", "-codec:a", "libmp3lame", "-b:a", "96k", output]);
    if (code !== 0) throw new Error(`FFmpeg exited with ${code}`);
    const data = await ffmpeg.readFile(output);
    if (typeof data === "string") throw new Error("Unexpected media preview output");
    return new Blob([Uint8Array.from(data)], { type: "audio/mpeg" });
  } finally {
    ffmpeg.off("progress", progressHandler);
    await Promise.allSettled([ffmpeg.deleteFile(input), ffmpeg.deleteFile(output)]);
  }
}

export async function convertMedia(
  file: File,
  target: MediaTarget,
  quality: MediaQuality,
  trim: { start: number; end: number | null },
  onProgress: (progress: number) => void,
): Promise<Blob> {
  const [{ fetchFile }, ffmpeg] = await Promise.all([
    import("@ffmpeg/util"),
    loadMediaEngine(),
  ]);
  const progressHandler = ({ progress }: { progress: number }) => onProgress(Math.max(0, Math.min(1, progress)));
  let nothingEncoded = false;
  const logHandler = ({ message }: { message: string }) => {
    // The last line FFmpeg writes. It only knows no overhead when not one sample was written, in every format;
    // its plainer "nothing was encoded" is missing for M4A.
    if (message.includes("muxing overhead: unknown")) nothingEncoded = true;
  };
  ffmpeg.on("progress", progressHandler);
  ffmpeg.on("log", logHandler);
  const input = mediaInputName(file);
  const output = `output.${target}`;
  try {
    await ffmpeg.writeFile(input, await fetchFile(file));
    const trimArgs = [
      ...(trim.start > 0 ? ["-ss", String(trim.start)] : []),
      ...(trim.end !== null ? ["-t", String(trim.end - trim.start)] : []),
    ];
    const qualityArgs = target === "wav" ? [] : ["-b:a", mediaBitrates[target][quality]];
    const code = await ffmpeg.exec([
      "-i",
      input,
      ...trimArgs,
      "-vn",
      ...mediaOutputs[target].codecArgs,
      ...qualityArgs,
      output,
    ]);
    if (code !== 0) throw new Error(`FFmpeg exited with ${code}`);
    if (nothingEncoded) throw new NothingEncodedError("FFmpeg wrote no sound");
    const data = await ffmpeg.readFile(output);
    if (typeof data === "string") throw new Error("Unexpected media output");
    return new Blob([Uint8Array.from(data)], { type: mediaOutputs[target].mime });
  } finally {
    ffmpeg.off("progress", progressHandler);
    ffmpeg.off("log", logHandler);
    await Promise.allSettled([ffmpeg.deleteFile(input), ffmpeg.deleteFile(output)]);
  }
}

// Also stops a job whose engine has not arrived yet.
export function terminateMediaEngine() {
  engineStops += 1;
  if (!mediaEngine) return;
  mediaEngine.terminate();
  mediaEngine = null;
}
