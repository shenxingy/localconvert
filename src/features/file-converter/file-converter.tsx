"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  acceptsFile,
  formatBytes,
  handleTime,
  imageOutputSize,
  imageTargets,
  outputName,
  parsePageSelection,
  recommendedLimitMb,
  settingsKey,
  typedSeconds,
  type ConverterMode,
  type ImageCrop,
  type ImageRotation,
  type ImageTarget,
  type MediaQuality,
  type MediaTarget,
  type PdfOperation,
} from "./core";
import { fileConverterCopy, type FileConverterLocale } from "./copy";
import {
  arrangePdf,
  analyzeMediaWaveform,
  canvasBlob,
  canvasFor,
  convertMedia,
  createMediaPreview,
  createDownload,
  getPdfPageCount,
  imageSource,
  imagesToPdf,
  mergePdfs,
  rotatePdf,
  NothingEncodedError,
  terminateMediaEngine,
} from "./operations";

function mediaClock(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${(safe - minutes * 60).toFixed(2).padStart(5, "0")}`;
}

function hasTouchScreen(): boolean {
  return window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
}

const converterModes: ConverterMode[] = ["media", "imagePdf", "pdf", "image"];

export function FileConverter({ locale }: { locale: FileConverterLocale }) {
  const copy = fileConverterCopy[locale];
  const inputRef = useRef<HTMLInputElement>(null);
  const resultUrlRef = useRef<string | null>(null);
  const imagePreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const imagePreviewTokenRef = useRef(0);
  const selectionTokenRef = useRef(0);
  const conversionTokenRef = useRef(0);
  const conversionActiveRef = useRef(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mediaPreviewUrlRef = useRef<string | null>(null);
  const mediaPreviewTokenRef = useRef(0);
  const mediaPreviewFallbackRef = useRef(false);
  const mediaElementRef = useRef<HTMLMediaElement>(null);
  const [mode, setMode] = useState<ConverterMode>("media");
  const [files, setFiles] = useState<File[]>([]);
  const [imageTarget, setImageTarget] = useState<ImageTarget>("image/jpeg");
  const [imageCrop, setImageCrop] = useState<ImageCrop>("original");
  const [imageMaxEdge, setImageMaxEdge] = useState("original");
  const [imageRotation, setImageRotation] = useState<ImageRotation>(0);
  const [imageQuality, setImageQuality] = useState(82);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const [imagePreviewReady, setImagePreviewReady] = useState(false);
  const [mediaTarget, setMediaTarget] = useState<MediaTarget>("mp3");
  const [mediaQuality, setMediaQuality] = useState<MediaQuality>("balanced");
  const [trimStart, setTrimStart] = useState("");
  const [trimEnd, setTrimEnd] = useState("");
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaPreviewKind, setMediaPreviewKind] = useState<"audio" | "video">("audio");
  const [mediaPreviewStatus, setMediaPreviewStatus] = useState<"idle" | "ready" | "preparing" | "failed">("idle");
  const [mediaPreviewProgress, setMediaPreviewProgress] = useState(0);
  const [mediaPlayable, setMediaPlayable] = useState(false);
  const [statedLength, setStatedLength] = useState(0);
  const [soundLength, setSoundLength] = useState({ seconds: 0, exact: false });
  const [mediaCurrentTime, setMediaCurrentTime] = useState(0);
  const [mediaPlaying, setMediaPlaying] = useState(false);
  const [mediaWaveform, setMediaWaveform] = useState<number[]>([]);
  const [pdfOperation, setPdfOperation] = useState<PdfOperation>("merge");
  const [pdfPageCount, setPdfPageCount] = useState<number | null>(null);
  const [pdfPages, setPdfPages] = useState("");
  const [pdfRotation, setPdfRotation] = useState<90 | 180 | 270>(90);
  const [status, setStatus] = useState<"idle" | "loading" | "working">("idle");
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<{ url: string; name: string; size: number; files: File[]; settings: string } | null>(null);

  // The settings are locked while a conversion runs, and a finished file is offered only
  // while the page still shows the files and settings it was made with.
  const busy = status !== "idle";
  const settings = settingsKey(mode, {
    image: { target: imageTarget, crop: imageCrop, maxEdge: imageMaxEdge, rotation: imageRotation, quality: imageQuality },
    media: { target: mediaTarget, quality: mediaQuality, start: trimStart, end: trimEnd },
    pdf: { operation: pdfOperation, pages: pdfPages, rotation: pdfRotation },
  });
  const currentResult = result?.files === files && result.settings === settings ? result : null;
  const countingPages = mode === "pdf" && pdfOperation !== "merge" && files.length > 0 && pdfPageCount === null;
  const typedStart = typedSeconds(trimStart);
  const typedEnd = typedSeconds(trimEnd);
  const timesReadable = !Number.isNaN(typedStart) && !Number.isNaN(typedEnd);
  // A player may state an estimate. Only the length of a sound file that was read to its end is exact:
  // the sound in a video can be shorter than the video, and a preview is not the file itself.
  const mediaDuration = soundLength.exact ? soundLength.seconds : Math.max(statedLength, soundLength.seconds);
  const durationKnown = mediaDuration > 0;
  const limitMb = files.length > 0 ? recommendedLimitMb(mode, hasTouchScreen()) : 0;
  const advisory = files.reduce((total, file) => total + file.size, 0) > limitMb * 1024 ** 2
    ? copy.largeFileWarning.replace("{limit}", `${limitMb} MB`)
    : "";

  // Whoever leaves the page leaves its jobs: none of them may save a file later or run on into the next visit.
  useEffect(() => () => {
    selectionTokenRef.current += 1;
    conversionTokenRef.current += 1;
    mediaPreviewTokenRef.current += 1;
    terminateMediaEngine();
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    if (mediaPreviewUrlRef.current) URL.revokeObjectURL(mediaPreviewUrlRef.current);
  }, []);

  useEffect(() => {
    const file = mode === "image" ? files[0] : undefined;
    const canvas = imagePreviewCanvasRef.current;
    const token = ++imagePreviewTokenRef.current;
    setImagePreviewReady(false);
    if (!file || !canvas) return;
    canvas.width = 0;
    canvas.height = 0;
    const selectedMaxEdge = imageMaxEdge === "original" ? 1600 : Math.min(1600, Number(imageMaxEdge));
    void canvasFor(file, {
      crop: imageCrop,
      maxEdge: selectedMaxEdge,
      rotation: imageRotation,
    }).then((preview) => {
      if (imagePreviewTokenRef.current !== token || !imagePreviewCanvasRef.current) return;
      const visible = imagePreviewCanvasRef.current;
      visible.width = preview.width;
      visible.height = preview.height;
      const context = visible.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable");
      context.drawImage(preview, 0, 0);
      setImagePreviewReady(true);
    }).catch(() => {
      if (imagePreviewTokenRef.current === token) setMessage(copy.unsupported);
    });
  }, [copy.unsupported, files, imageCrop, imageMaxEdge, imageRotation, mode]);

  const modeCopy = {
    media: [copy.mediaTitle, copy.mediaHint],
    imagePdf: [copy.pdfTitle, copy.pdfHint],
    pdf: [copy.pdfToolsTitle, copy.pdfToolsHint],
    image: [copy.imageTitle, copy.imageHint],
  } as const;

  function clearResult() {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = null;
    setResult(null);
  }

  function clearImagePreview() {
    imagePreviewTokenRef.current += 1;
    setImagePreviewReady(false);
    setImageDimensions(null);
  }

  function clearMediaPreview() {
    mediaPreviewTokenRef.current += 1;
    // Every job writes to the same file names, so the preview of the file before must not run on beside the next job.
    if (mediaPreviewStatus === "preparing") terminateMediaEngine();
    mediaElementRef.current?.pause();
    if (mediaPreviewUrlRef.current) URL.revokeObjectURL(mediaPreviewUrlRef.current);
    mediaPreviewUrlRef.current = null;
    setMediaPreview(null);
    setMediaPreviewStatus("idle");
    setMediaPreviewProgress(0);
    setMediaPlayable(false);
    mediaPreviewFallbackRef.current = false;
    setStatedLength(0);
    setSoundLength({ seconds: 0, exact: false });
    setMediaCurrentTime(0);
    setMediaPlaying(false);
    setMediaWaveform([]);
    setTrimStart("");
    setTrimEnd("");
  }

  function clearPreviews() {
    clearImagePreview();
    clearMediaPreview();
  }

  function completeDownload(blob: Blob, name: string) {
    clearResult();
    const url = createDownload(blob, name, !hasTouchScreen());
    resultUrlRef.current = url;
    setResult({ url, name, size: blob.size, files, settings });
  }

  function selectMode(nextMode: ConverterMode) {
    if (conversionActiveRef.current) return;
    selectionTokenRef.current += 1;
    setMode(nextMode);
    setFiles([]);
    setMessage("");
    setProgress(0);
    setPdfPageCount(null);
    setPdfPages("");
    clearPreviews();
    clearResult();
  }

  function selectPdfOperation(operation: PdfOperation) {
    if (conversionActiveRef.current) return;
    selectionTokenRef.current += 1;
    setPdfOperation(operation);
    setFiles([]);
    setPdfPageCount(null);
    setPdfPages("");
    setMessage("");
    clearResult();
  }

  async function receiveFiles(selected: File[]) {
    if (conversionActiveRef.current) return;
    const valid = selected.filter((file) => acceptsFile(mode, file));
    if (valid.length !== selected.length || valid.length === 0) {
      setMessage(copy.unsupported);
      return;
    }
    // Only an accepted choice takes the place of the one before, whose pages may still be counted.
    const selectionToken = ++selectionTokenRef.current;
    const nextFiles = mode === "imagePdf" || (mode === "pdf" && pdfOperation === "merge") ? valid : valid.slice(0, 1);
    setFiles(nextFiles);
    setMessage("");
    setPdfPageCount(null);
    setPdfPages("");
    clearResult();

    if (mode === "image") {
      setImageTarget(imageTargets(nextFiles[0].type)[0] ?? "image/png");
      clearPreviews();
      try {
        const decoded = await imageSource(nextFiles[0]);
        if (selectionTokenRef.current !== selectionToken) {
          decoded.close();
          return;
        }
        setImageDimensions({ width: decoded.width, height: decoded.height });
        decoded.close();
      } catch {
        if (selectionTokenRef.current !== selectionToken) return;
        setMessage(copy.unsupported);
      }
    } else if (mode === "media") {
      clearPreviews();
      const token = mediaPreviewTokenRef.current;
      const file = nextFiles[0];
      const previewUrl = URL.createObjectURL(file);
      mediaPreviewUrlRef.current = previewUrl;
      setMediaPreview(previewUrl);
      const isVideo = file.type.startsWith("video/") || /\.(avi|mkv|mov|mp4|mpeg|mpg|webm)$/i.test(file.name);
      setMediaPreviewKind(isVideo ? "video" : "audio");
      setMediaPreviewStatus("ready");
      setTrimStart("0");
      if (file.size <= 100 * 1024 ** 2) {
        void analyzeMediaWaveform(file).then(({ duration, peaks }) => {
          if (mediaPreviewTokenRef.current !== token) return;
          setMediaWaveform(peaks);
          setSoundLength({ seconds: duration, exact: !isVideo && duration > 0 });
        }).catch(() => {});
      }
    } else {
      clearPreviews();
    }

    if (mode === "pdf" && pdfOperation !== "merge") {
      try {
        const count = await getPdfPageCount(nextFiles[0]);
        if (selectionTokenRef.current !== selectionToken) return;
        setPdfPageCount(count);
        setPdfPages(`1-${count}`);
      } catch {
        if (selectionTokenRef.current !== selectionToken) return;
        setFiles([]);
        setMessage(copy.unsupported);
      }
    }
  }

  function removeFile(index: number) {
    if (conversionActiveRef.current) return;
    selectionTokenRef.current += 1;
    const willBeEmpty = files.length <= 1;
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
    if (willBeEmpty) {
      clearPreviews();
      setPdfPageCount(null);
      setPdfPages("");
    }
    setMessage("");
    clearResult();
  }

  function seekMedia(seconds: number) {
    const element = mediaElementRef.current;
    const nextTime = Math.max(0, Math.min(mediaDuration || 0, seconds));
    if (element) element.currentTime = nextTime;
    setMediaCurrentTime(nextTime);
  }

  function editTrimBoundary(boundary: "start" | "end", value: string) {
    if (boundary === "start") setTrimStart(value);
    else setTrimEnd(value);
    setMessage("");
    mediaElementRef.current?.pause();
    setMediaPlaying(false);
  }

  function dragTrimBoundary(boundary: "start" | "end", value: string) {
    const time = handleTime(boundary, Number(value), boundary === "start" ? trimEnd : trimStart, mediaDuration);
    editTrimBoundary(boundary, time);
    seekMedia(time === "" ? mediaDuration : Number(time));
  }

  function showTypedTime(value: string) {
    const time = typedSeconds(value);
    if (durationKnown && time !== null && !Number.isNaN(time)) seekMedia(time);
  }

  async function toggleSelectionPlayback() {
    const element = mediaElementRef.current;
    if (!element || !canPlay) return;
    if (!element.paused) {
      element.pause();
      setMediaPlaying(false);
      return;
    }
    if (element.currentTime < mediaSelectionStart || element.currentTime >= mediaSelectionEnd - 0.02) seekMedia(mediaSelectionStart);
    try {
      await element.play();
      setMediaPlaying(true);
    } catch {
      setMediaPlaying(false);
    }
  }

  async function prepareFallbackPreview() {
    if (!files[0] || mediaPreviewStatus !== "ready") return;
    // The engine does one job at a time, so no preview is made beside a running conversion.
    if (mediaPreviewFallbackRef.current || conversionActiveRef.current) {
      setMediaPreviewStatus("failed");
      return;
    }
    mediaPreviewFallbackRef.current = true;
    const token = mediaPreviewTokenRef.current;
    setMediaPreviewStatus("preparing");
    setMediaPreviewProgress(0);
    setMediaPlaying(false);
    try {
      const previewBlob = await createMediaPreview(files[0], setMediaPreviewProgress);
      if (mediaPreviewTokenRef.current !== token) return;
      if (mediaPreviewUrlRef.current) URL.revokeObjectURL(mediaPreviewUrlRef.current);
      const previewUrl = URL.createObjectURL(previewBlob);
      mediaPreviewUrlRef.current = previewUrl;
      setMediaPreview(previewUrl);
      setMediaPreviewKind("audio");
      setMediaPreviewStatus("ready");
      if (previewBlob.size <= 100 * 1024 ** 2) {
        void analyzeMediaWaveform(previewBlob).then(({ duration, peaks }) => {
          if (mediaPreviewTokenRef.current !== token) return;
          setSoundLength((measured) => measured.exact ? measured : { seconds: duration, exact: false });
          setMediaWaveform(peaks);
        }).catch(() => {});
      }
    } catch {
      if (mediaPreviewTokenRef.current !== token) return;
      setMediaPreviewStatus("failed");
    }
  }

  async function convert() {
    if (conversionActiveRef.current) return;
    if (files.length === 0) {
      setMessage(copy.chooseFirst);
      return;
    }
    if (countingPages) return;
    if (mode === "pdf" && pdfOperation === "merge" && files.length < 2) {
      setMessage(copy.pdfMergeMinimum);
      return;
    }
    const start = typedStart ?? 0;
    const end = typedEnd;
    if (mode === "media") {
      if (!timesReadable) {
        setMessage(copy.unreadableTime);
        return;
      }
      if (end !== null && end <= start) {
        setMessage(copy.invalidTrim);
        return;
      }
      if (soundLength.exact && start >= mediaDuration) {
        setMessage(copy.startPastEnd);
        return;
      }
    }
    let selectedPages: number[] = [];
    if (mode === "pdf" && pdfOperation !== "merge") {
      try {
        selectedPages = parsePageSelection(pdfPages, pdfPageCount ?? 0);
      } catch {
        setMessage(copy.invalidPages);
        return;
      }
    }
    const conversionToken = ++conversionTokenRef.current;
    conversionActiveRef.current = true;
    setMessage("");
    setStatus(mode === "media" ? "loading" : "working");
    setProgress(0);
    try {
      if (mode === "media") {
        const blob = await convertMedia(files[0], mediaTarget, mediaQuality, { start, end }, (value) => {
          if (conversionTokenRef.current !== conversionToken) return;
          setStatus("working");
          setProgress(value);
        });
        if (conversionTokenRef.current !== conversionToken) return;
        completeDownload(blob, outputName(files[0].name, mediaTarget));
      } else if (mode === "imagePdf") {
        const blob = await imagesToPdf(files);
        if (conversionTokenRef.current !== conversionToken) return;
        completeDownload(blob, copy.pdfOutput);
      } else if (mode === "pdf") {
        if (pdfOperation === "merge") {
          const blob = await mergePdfs(files);
          if (conversionTokenRef.current !== conversionToken) return;
          completeDownload(blob, copy.pdfMergeOutput);
        } else if (pdfOperation === "arrange") {
          const blob = await arrangePdf(files[0], selectedPages);
          if (conversionTokenRef.current !== conversionToken) return;
          completeDownload(blob, copy.pdfArrangeOutput);
        } else {
          const blob = await rotatePdf(files[0], selectedPages, pdfRotation);
          if (conversionTokenRef.current !== conversionToken) return;
          completeDownload(blob, copy.pdfRotateOutput);
        }
      } else {
        const canvas = await canvasFor(files[0], {
          crop: imageCrop,
          maxEdge: imageMaxEdge === "original" ? null : Number(imageMaxEdge),
          rotation: imageRotation,
        });
        const blob = await canvasBlob(canvas, imageTarget, imageQuality / 100);
        if (conversionTokenRef.current !== conversionToken) return;
        const extension = imageTarget === "image/jpeg" ? "jpg" : imageTarget.split("/")[1];
        completeDownload(blob, outputName(files[0].name, extension));
      }
      if (conversionTokenRef.current !== conversionToken) return;
      setProgress(1);
      setMessage("");
    } catch (error) {
      if (conversionTokenRef.current !== conversionToken) return;
      console.error("Local conversion failed", error);
      setMessage(error instanceof NothingEncodedError && start > 0 ? copy.startPastEnd : copy.failed);
    } finally {
      if (conversionTokenRef.current === conversionToken) {
        conversionActiveRef.current = false;
        setStatus("idle");
      }
    }
  }

  function cancel() {
    conversionTokenRef.current += 1;
    conversionActiveRef.current = false;
    terminateMediaEngine();
    setStatus("idle");
    setProgress(0);
    setMessage("");
  }

  const accept = mode === "media"
    ? ".aac,.avi,.flac,.m4a,.mkv,.mov,.mp3,.mp4,.mpeg,.mpg,.oga,.ogg,.opus,.wav,.webm,audio/*,video/mp4,video/mpeg,video/quicktime,video/webm,video/x-matroska,video/x-msvideo"
    : mode === "pdf"
      ? ".pdf,application/pdf"
    : ".bmp,.png,.jpg,.jpeg,.webp,image/bmp,image/png,image/jpeg,image/webp";

  const outputDimensions = imageDimensions
    ? imageOutputSize(
        imageDimensions.width,
        imageDimensions.height,
        imageCrop,
        imageMaxEdge === "original" ? null : Number(imageMaxEdge),
        imageRotation,
      )
    : null;
  const imageCropLabel = imageCrop === "square"
    ? copy.cropSquare
    : imageCrop === "4:3"
      ? copy.cropFourThree
      : imageCrop === "16:9"
        ? copy.cropSixteenNine
        : copy.cropOriginal;
  // Infinity stands for the end of a recording whose length is not known.
  const mediaEnd = durationKnown ? mediaDuration : Infinity;
  const mediaSelectionStart = Math.min(mediaEnd, typedStart || 0);
  const mediaSelectionEnd = typedEnd === null || Number.isNaN(typedEnd)
    ? mediaEnd
    : Math.max(mediaSelectionStart, Math.min(mediaEnd, typedEnd));
  // The words name what is saved: the times as typed, and an open end as the end of the file. How much sound that is
  // stands beside them where it was measured. The player's estimate, called "about", stands beside an open end only:
  // a typed end within an estimate can still lie beyond the sound.
  const mediaSelectionLength = mediaSelectionEnd - mediaSelectionStart;
  const typedClock = (time: number) => Number.isNaN(time) ? "?" : mediaClock(time);
  const statedClock = (seconds: number) => soundLength.exact ? mediaClock(seconds) : copy.aboutLength.replace("{length}", mediaClock(seconds));
  const lengthKnown = soundLength.exact || (durationKnown && typedEnd === null);
  const selectionLength = lengthKnown && timesReadable && mediaSelectionLength > 0 ? statedClock(mediaSelectionLength) : "";
  const canPlay = durationKnown && mediaPlayable && mediaPreviewStatus === "ready" && timesReadable && mediaSelectionLength > 0;
  const mediaTimelineStyle = {
    "--selection-start": `${durationKnown ? mediaSelectionStart / mediaDuration * 100 : 0}%`,
    "--selection-end": `${durationKnown ? mediaSelectionEnd / mediaDuration * 100 : 100}%`,
    "--playhead": `${durationKnown ? mediaCurrentTime / mediaDuration * 100 : 0}%`,
  } as CSSProperties;

  return (
    <div className="local-converter" data-converter-mode={mode}>
      <header className="converter-hero">
        <div>
          <p className="converter-eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <div className="converter-device-card">
          <span>{copy.deviceBadge}</span>
          <strong>{copy.privacyProof}</strong>
          <p>{copy.privacyDetail}</p>
        </div>
      </header>

      <section className="converter-workbench" aria-label={copy.title}>
        <div className="converter-tabs" role="tablist" aria-label={copy.output}>
          {converterModes.map((item, index) => (
            <button
              key={item}
              ref={(element) => { tabRefs.current[index] = element; }}
              id={`converter-tab-${item}`}
              type="button"
              role="tab"
              aria-selected={mode === item}
              aria-controls="converter-panel"
              tabIndex={mode === item ? 0 : -1}
              disabled={busy}
              onClick={() => selectMode(item)}
              onKeyDown={(event) => {
                const current = converterModes.indexOf(item);
                let target = current;
                if (event.key === "ArrowRight") target = (current + 1) % converterModes.length;
                else if (event.key === "ArrowLeft") target = (current - 1 + converterModes.length) % converterModes.length;
                else if (event.key === "Home") target = 0;
                else if (event.key === "End") target = converterModes.length - 1;
                else return;
                event.preventDefault();
                selectMode(converterModes[target]);
                tabRefs.current[target]?.focus();
              }}
            >
              {item === "media" ? copy.mediaTab : item === "imagePdf" ? copy.pdfTab : item === "pdf" ? copy.pdfToolsTab : copy.imageTab}
            </button>
          ))}
        </div>

        <div id="converter-panel" role="tabpanel" aria-labelledby={`converter-tab-${mode}`} tabIndex={0}>

        <div className="converter-task-heading">
          <p>0{mode === "media" ? "1" : mode === "imagePdf" ? "2" : mode === "pdf" ? "3" : "4"}</p>
          <div>
            <h2 id="converter-task-title">{modeCopy[mode][0]}</h2>
            <span>{modeCopy[mode][1]}</span>
          </div>
        </div>

        {mode === "pdf" && (
          <label className="converter-operation">
            <span>{copy.pdfOperation}</span>
            <select
              data-testid="pdf-operation"
              disabled={busy}
              value={pdfOperation}
              onChange={(event) => selectPdfOperation(event.target.value as PdfOperation)}
            >
              <option value="merge">{copy.pdfMerge}</option>
              <option value="arrange">{copy.pdfArrange}</option>
              <option value="rotate">{copy.pdfRotate}</option>
            </select>
          </label>
        )}

        <div
          className="converter-dropzone"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (conversionActiveRef.current) return;
            void receiveFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <input
            ref={inputRef}
            data-testid="converter-input"
            type="file"
            disabled={busy}
            accept={accept}
            multiple={mode === "imagePdf" || (mode === "pdf" && pdfOperation === "merge")}
            onChange={(event) => {
              const chosen = Array.from(event.target.files ?? []);
              // Emptied each time, or the browser says nothing when the same file is chosen again.
              event.target.value = "";
              void receiveFiles(chosen);
            }}
          />
          <div className="converter-drop-icon" aria-hidden="true">↘</div>
          <strong>{copy.drop}</strong>
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>{copy.browse}</button>
        </div>

        {files.length > 0 && (
          <div className="converter-files" aria-live="polite">
            {files.map((file, index) => (
              <div key={`${file.name}-${index}`}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <div><strong>{file.name}</strong><small>{formatBytes(file.size, locale)} · {copy.fileReady}</small></div>
                <button type="button" disabled={busy} onClick={() => removeFile(index)}>{copy.remove}</button>
              </div>
            ))}
          </div>
        )}

        {mode === "image" && files[0] && (
          <div className="converter-editor">
            <figure
              className="converter-image-preview"
              data-ready={imagePreviewReady}
              aria-label={`${copy.crop}: ${imageCropLabel}`}
              aria-busy={!imagePreviewReady}
            >
              <figcaption>{copy.crop} · {imageCropLabel}</figcaption>
              <canvas ref={imagePreviewCanvasRef} aria-hidden="true" />
            </figure>
            <div className="converter-option-grid">
              <label>
                <span>{copy.output}</span>
                <select data-testid="converter-target" disabled={busy} value={imageTarget} onChange={(event) => setImageTarget(event.target.value as ImageTarget)}>
                  {imageTargets(files[0].type).map((type) => (
                    <option key={type} value={type}>
                      {type === "image/jpeg" ? copy.jpeg : type === "image/png" ? copy.png : copy.webp}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{copy.maxEdge}</span>
                <select data-testid="image-max-edge" disabled={busy} value={imageMaxEdge} onChange={(event) => setImageMaxEdge(event.target.value)}>
                  <option value="original">{copy.originalResolution}</option>
                  {[2048, 1600, 1280, 1080, 800].map((size) => <option key={size} value={size}>{size} px</option>)}
                </select>
              </label>
              <label>
                <span>{copy.crop}</span>
                <select data-testid="image-crop" disabled={busy} value={imageCrop} onChange={(event) => setImageCrop(event.target.value as ImageCrop)}>
                  <option value="original">{copy.cropOriginal}</option>
                  <option value="square">{copy.cropSquare}</option>
                  <option value="4:3">{copy.cropFourThree}</option>
                  <option value="16:9">{copy.cropSixteenNine}</option>
                </select>
              </label>
              <label>
                <span>{copy.rotation}</span>
                <select data-testid="image-rotation" disabled={busy} value={imageRotation} onChange={(event) => setImageRotation(Number(event.target.value) as ImageRotation)}>
                  <option value={0}>{copy.noRotation}</option>
                  {[90, 180, 270].map((angle) => <option key={angle} value={angle}>{angle}° {copy.clockwise}</option>)}
                </select>
              </label>
            </div>
            {imageTarget !== "image/png" && (
              <label className="converter-quality">
                <span>{copy.quality}<strong>{imageQuality}%</strong></span>
                <input data-testid="image-quality" disabled={busy} type="range" min="35" max="95" value={imageQuality} onChange={(event) => setImageQuality(Number(event.target.value))} />
              </label>
            )}
            {outputDimensions && (
              <p className="converter-dimensions">
                {imageDimensions?.width} × {imageDimensions?.height} px → {outputDimensions.width} × {outputDimensions.height} px
              </p>
            )}
          </div>
        )}

        {mode === "media" && files[0] && (
          <div className="converter-editor">
            <section className="converter-media-editor" aria-label={copy.previewSelection}>
              {mediaPreview && mediaPreviewKind === "video" ? (
                <video
                  key={mediaPreview}
                  ref={(element) => { mediaElementRef.current = element; }}
                  className="converter-media-video"
                  src={mediaPreview}
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(event) => {
                    const duration = event.currentTarget.duration;
                    setMediaPlayable(true);
                    if (Number.isFinite(duration) && duration > 0) setStatedLength(duration);
                  }}
                  onDurationChange={(event) => {
                    if (Number.isFinite(event.currentTarget.duration) && event.currentTarget.duration > 0) setStatedLength(event.currentTarget.duration);
                  }}
                  onTimeUpdate={(event) => {
                    const end = typedEnd || event.currentTarget.duration;
                    if (event.currentTarget.currentTime >= end - 0.015) {
                      event.currentTarget.pause();
                      event.currentTarget.currentTime = end;
                      setMediaPlaying(false);
                    }
                    setMediaCurrentTime(event.currentTarget.currentTime);
                  }}
                  onPlay={() => setMediaPlaying(true)}
                  onPause={() => setMediaPlaying(false)}
                  onError={() => {
                    setMediaPlayable(false);
                    void prepareFallbackPreview();
                  }}
                />
              ) : mediaPreview ? (
                <audio
                  key={mediaPreview}
                  ref={(element) => { mediaElementRef.current = element; }}
                  src={mediaPreview}
                  preload="metadata"
                  onLoadedMetadata={(event) => {
                    const duration = event.currentTarget.duration;
                    setMediaPlayable(true);
                    if (Number.isFinite(duration) && duration > 0) setStatedLength(duration);
                  }}
                  onDurationChange={(event) => {
                    if (Number.isFinite(event.currentTarget.duration) && event.currentTarget.duration > 0) setStatedLength(event.currentTarget.duration);
                  }}
                  onTimeUpdate={(event) => {
                    const end = typedEnd || event.currentTarget.duration;
                    if (event.currentTarget.currentTime >= end - 0.015) {
                      event.currentTarget.pause();
                      event.currentTarget.currentTime = end;
                      setMediaPlaying(false);
                    }
                    setMediaCurrentTime(event.currentTarget.currentTime);
                  }}
                  onPlay={() => setMediaPlaying(true)}
                  onPause={() => setMediaPlaying(false)}
                  onError={() => {
                    setMediaPlayable(false);
                    void prepareFallbackPreview();
                  }}
                />
              ) : null}

              {mediaPreviewStatus === "preparing" ? (
                <div className="converter-preview-state" role="status">
                  <strong>{copy.preparingPreview}</strong>
                  <div><span style={{ width: `${Math.max(4, mediaPreviewProgress * 100)}%` }} /></div>
                  <small>{copy.preparingPreviewDetail}</small>
                </div>
              ) : mediaPreviewStatus === "failed" ? (
                <p className="converter-preview-error" role="status">{copy.previewUnavailable}</p>
              ) : null}

              <div className="converter-media-time" data-testid="media-duration" data-seconds={mediaDuration}>
                <span>{copy.selection}</span>
                <strong>{typedClock(typedStart ?? 0)} — {typedEnd === null ? copy.fileEnd : typedClock(typedEnd)}</strong>
                {selectionLength && <small>{selectionLength}</small>}
              </div>

              <div
                className="converter-media-timeline"
                data-testid="media-timeline"
                style={mediaTimelineStyle}
              >
                <div className={`converter-waveform ${mediaWaveform.length > 0 ? "has-waveform" : "is-ruler"}`} aria-hidden="true">
                  {mediaWaveform.map((peak, index) => (
                    <span key={index} style={{ height: `${Math.round(peak * 100)}%` }} />
                  ))}
                </div>
                <div className="converter-selection-window" aria-hidden="true" />
                <input
                  className="converter-media-scrubber"
                  type="range"
                  min="0"
                  max={mediaDuration || 1}
                  step="0.01"
                  value={mediaCurrentTime}
                  disabled={!durationKnown}
                  aria-label={copy.playhead}
                  onChange={(event) => seekMedia(Number(event.target.value))}
                />
                <input
                  className="converter-trim-handle converter-trim-start"
                  data-testid="trim-start-handle"
                  type="range"
                  min="0"
                  max={mediaDuration || 1}
                  step="0.01"
                  value={durationKnown ? mediaSelectionStart : 0}
                  disabled={busy || !durationKnown}
                  aria-label={copy.trimStart}
                  onChange={(event) => dragTrimBoundary("start", event.target.value)}
                />
                <input
                  className="converter-trim-handle converter-trim-end"
                  data-testid="trim-end-handle"
                  type="range"
                  min="0"
                  max={mediaDuration || 1}
                  step="0.01"
                  value={durationKnown ? mediaSelectionEnd : 1}
                  disabled={busy || !durationKnown}
                  aria-label={copy.trimEnd}
                  onChange={(event) => dragTrimBoundary("end", event.target.value)}
                />
              </div>

              <div className="converter-media-controls">
                <button
                  type="button"
                  data-testid="media-play-selection"
                  disabled={!canPlay}
                  onClick={() => void toggleSelectionPlayback()}
                >
                  <span aria-hidden="true">
                    {mediaPlaying ? (
                      <svg viewBox="0 0 16 16"><path d="M4 3.5h3v9H4zm5 0h3v9H9z" fill="currentColor" /></svg>
                    ) : (
                      <svg viewBox="0 0 16 16"><path d="m5.25 3 7 5-7 5z" fill="currentColor" /></svg>
                    )}
                  </span>
                  {mediaPlaying ? copy.pausePreview : copy.playSelection}
                </button>
                <output data-testid="media-current-time" data-seconds={mediaCurrentTime} aria-live="off">
                  {mediaClock(mediaCurrentTime)} / {durationKnown ? statedClock(mediaDuration) : "?"}
                </output>
              </div>

              <fieldset className="converter-trim">
                <legend>{copy.preciseTimes}</legend>
                <label><span>{copy.trimStart}</span><input data-testid="trim-start" disabled={busy} type="text" inputMode="decimal" autoComplete="off" value={trimStart} onChange={(event) => editTrimBoundary("start", event.target.value)} onBlur={(event) => showTypedTime(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
                <label><span>{copy.trimEnd}</span><input data-testid="trim-end" disabled={busy} type="text" inputMode="decimal" autoComplete="off" placeholder={copy.fileEnd} value={trimEnd} onChange={(event) => editTrimBoundary("end", event.target.value)} onBlur={(event) => showTypedTime(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
              </fieldset>
              {canPlay && <p className="converter-preview-note">{copy.previewHint}</p>}
            </section>
            <div className="converter-option-grid">
              <label>
                <span>{copy.output}</span>
                <select data-testid="converter-target" disabled={busy} value={mediaTarget} onChange={(event) => setMediaTarget(event.target.value as MediaTarget)}>
                  <option value="mp3">{copy.mp3}</option>
                  <option value="wav">{copy.wav}</option>
                  <option value="m4a">{copy.m4a}</option>
                </select>
              </label>
              <label>
                <span>{copy.quality}</span>
                {mediaTarget === "wav" ? (
                  <output>{copy.lossless}</output>
                ) : (
                  <select data-testid="media-quality" disabled={busy} value={mediaQuality} onChange={(event) => setMediaQuality(event.target.value as MediaQuality)}>
                    <option value="compact">{copy.compact} · 96 kbps</option>
                    <option value="balanced">{copy.balanced} · 160 kbps</option>
                    <option value="high">{copy.high} · 256 kbps</option>
                  </select>
                )}
              </label>
            </div>
          </div>
        )}

        {mode === "pdf" && files[0] && pdfOperation !== "merge" && (
          <div className="converter-editor">
            <p className="converter-page-count" role="status" data-testid="pdf-page-count" data-count={pdfPageCount ?? undefined}>
              {pdfPageCount === null ? copy.countingPages : copy.pageCount.replace("{count}", String(pdfPageCount))}
            </p>
            <div className="converter-option-grid">
              <label>
                <span>{copy.pageSelection}</span>
                <input data-testid="pdf-pages" disabled={busy || countingPages} value={pdfPages} onChange={(event) => { setPdfPages(event.target.value); setMessage(""); }} aria-describedby="page-selection-hint" />
                <small id="page-selection-hint">{pdfOperation === "rotate" ? copy.allPages : copy.pageSelectionHint}</small>
              </label>
              {pdfOperation === "rotate" && (
                <label>
                  <span>{copy.rotation}</span>
                  <select data-testid="pdf-rotation" disabled={busy} value={pdfRotation} onChange={(event) => setPdfRotation(Number(event.target.value) as 90 | 180 | 270)}>
                    {[90, 180, 270].map((angle) => <option key={angle} value={angle}>{angle}° {copy.clockwise}</option>)}
                  </select>
                </label>
              )}
            </div>
          </div>
        )}

        {advisory && <p className="converter-advisory" role="note">{advisory}</p>}

        {busy && (
          <div className="converter-progress" aria-live="polite">
            <div><span style={{ width: `${Math.max(4, progress * 100)}%` }} /></div>
            <p>{status === "loading" ? copy.engineLoading : `${copy.converting} · ${Math.round(progress * 100)}%`}</p>
          </div>
        )}

        <div className="converter-actions">
          <button data-testid="converter-submit" className="converter-primary" type="button" onClick={convert} disabled={busy || countingPages || (mode === "media" && mediaPreviewStatus !== "failed" && !mediaPlayable)}>
            {busy ? copy.converting : copy.convert}
          </button>
          {busy && <button data-testid="converter-cancel" type="button" onClick={cancel}>{copy.cancel}</button>}
          {(message || currentResult) && <p role="status">{message || copy.downloadReady}</p>}
        </div>

        {currentResult && (
          <div className="converter-result" role="status">
            <div><strong>{copy.resultReady}</strong><span>{currentResult.name} · {formatBytes(currentResult.size, locale)}</span></div>
            <a href={currentResult.url} download={currentResult.name}>{copy.saveFile}</a>
            <small>{copy.mobileSaveHint}</small>
          </div>
        )}
        </div>
      </section>

      <section className="converter-principles" aria-label={copy.privacyProof}>
        {[
          ["01", copy.noUpload, copy.noUploadBody],
          ["02", copy.noAds, copy.noAdsBody],
          ["03", copy.localCompute, copy.localComputeBody],
        ].map(([number, title, body]) => (
          <article key={number}><span>{number}</span><h2>{title}</h2><p>{body}</p></article>
        ))}
      </section>

      <aside className="converter-limits"><strong>{copy.limitsTitle}</strong><p>{copy.limitsBody}</p></aside>
      <div className="converter-footer-links">
        <a href={`https://alexshen.dev/${locale}/tools`}>← {copy.back}</a>
      </div>
    </div>
  );
}
