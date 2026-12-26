import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  acceptsFile,
  imageOutputSize,
  imageTargets,
  mediaBitrates,
  outputName,
  parsePageSelection,
  recommendedLimitMb,
  settingsKey,
  settledTrim,
} from "../src/features/file-converter/core";

test("converter exposes only meaningful tested targets", () => {
  assert.deepEqual(imageTargets("image/png"), ["image/jpeg", "image/webp"]);
  assert.deepEqual(imageTargets("image/jpeg"), ["image/png", "image/webp"]);
  assert.deepEqual(imageTargets("image/bmp"), ["image/png", "image/jpeg", "image/webp"]);
  assert.equal(acceptsFile("media", { name: "clip.mp4", type: "video/mp4" }), true);
  assert.equal(acceptsFile("media", { name: "archive.mkv", type: "video/x-matroska" }), true);
  assert.equal(acceptsFile("media", { name: "recording.flac", type: "audio/flac" }), true);
  assert.equal(acceptsFile("imagePdf", { name: "photo.webp", type: "image/webp" }), true);
  assert.equal(acceptsFile("pdf", { name: "one.pdf", type: "application/pdf" }), true);
  assert.equal(acceptsFile("pdf", { name: "renamed.pdf", type: "" }), true);
  assert.equal(acceptsFile("pdf", { name: "photo.png", type: "image/png" }), false);
  assert.equal(acceptsFile("image", { name: "scan.bmp", type: "image/bmp" }), true);
  assert.equal(acceptsFile("image", { name: "photo.heic", type: "image/heic" }), false);
  assert.equal(acceptsFile("image", { name: "document.pdf", type: "application/pdf" }), false);
  assert.equal(outputName("Vacation video (final).MOV", "mp3"), "Vacation-video-final.mp3");
  assert.equal(mediaBitrates.mp3.compact, "96k");
  assert.equal(mediaBitrates.m4a.high, "256k");
});

test("PDF page selections and image edits are deterministic", () => {
  assert.deepEqual(parsePageSelection("1-3, 5", 5), [0, 1, 2, 4]);
  assert.deepEqual(parsePageSelection("3-1", 3), [2, 1, 0]);
  assert.throws(() => parsePageSelection("1, 1", 3), /duplicate/);
  assert.throws(() => parsePageSelection("4", 3), /range/);

  assert.deepEqual(imageOutputSize(4000, 3000, "original", 1600, 0), { width: 1600, height: 1200 });
  assert.deepEqual(imageOutputSize(4000, 3000, "square", 800, 90), { width: 800, height: 800 });
  assert.deepEqual(imageOutputSize(4000, 3000, "16:9", 1280, 90), { width: 720, height: 1280 });
});

test("a time field keeps what was typed while the length of the recording is unknown", () => {
  // The start alone, with no end yet: this became 0, and the audio before it was kept.
  assert.equal(settledTrim("start", "12.5", "", 0), "12.5");
  assert.equal(settledTrim("end", "20", "12.5", 0), "20");
  assert.equal(settledTrim("end", "", "12.5", 0), "", "an empty end means the end of the recording");
  assert.equal(settledTrim("start", "", "", 0), "0");
  assert.equal(settledTrim("start", "-3", "", 0), "0");
  // An impossible pair stays visible, and the conversion refuses it.
  assert.equal(settledTrim("end", "5", "12.5", 0), "5");
});

test("a time field stays inside a recording of known length", () => {
  assert.equal(settledTrim("start", "12.5", "", 10), "9.99");
  assert.equal(settledTrim("start", "4", "8", 10), "4");
  assert.equal(settledTrim("start", "9", "8", 10), "7.99");
  assert.equal(settledTrim("end", "30", "4", 10), "10");
  assert.equal(settledTrim("end", "3", "4", 10), "4.01");
  assert.equal(settledTrim("end", "", "4", 10), "10");
});

test("a saved file belongs to exactly the settings it was made with", () => {
  const settings = {
    image: { target: "image/jpeg", crop: "original", maxEdge: "original", rotation: 0, quality: 82 },
    media: { target: "mp3", quality: "balanced", start: "0", end: "10" },
    pdf: { operation: "arrange", pages: "1-3", rotation: 90 },
  } as const;
  const changes = [
    ["image", { target: "image/webp" }], ["image", { crop: "square" }], ["image", { maxEdge: "800" }],
    ["image", { rotation: 90 }], ["image", { quality: 60 }],
    ["media", { target: "wav" }], ["media", { quality: "high" }], ["media", { start: "1" }],
    ["media", { end: "9" }], ["media", { end: "" }],
    ["pdf", { operation: "rotate" }], ["pdf", { pages: "1-2" }], ["pdf", { rotation: 180 }],
  ] as const;
  for (const [mode, change] of changes) {
    const changed = { ...settings, [mode]: { ...settings[mode], ...change } };
    assert.notEqual(settingsKey(mode, changed), settingsKey(mode, settings), JSON.stringify(change));
  }
  // Leaving a time field writes the same moment in another form; that is no change.
  const sameMoment = { ...settings, media: { ...settings.media, start: "", end: "10.0" } };
  assert.equal(settingsKey("media", sameMoment), settingsKey("media", settings));
});

test("the size advice follows the kind of file and the screen", () => {
  assert.deepEqual(
    (["media", "pdf", "imagePdf", "image"] as const).map((mode) => [recommendedLimitMb(mode, true), recommendedLimitMb(mode, false)]),
    [[250, 1024], [100, 500], [100, 500], [30, 100]],
  );
});

test("converter implementation has no file upload path", async () => {
  const source = (await Promise.all([
    readFile("src/features/file-converter/file-converter.tsx", "utf8"),
    readFile("src/features/file-converter/operations.ts", "utf8"),
  ])).join("\n");
  assert.doesNotMatch(source, /fetch\s*\(/);
  assert.doesNotMatch(source, /XMLHttpRequest|FormData|\/api\//);
  assert.match(source, /createImageBitmap/);
  assert.match(source, /ffmpeg-core\.wasm/);
});
