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
