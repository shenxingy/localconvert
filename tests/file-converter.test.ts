import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  acceptsFile,
  handleTime,
  imageOutputSize,
  imageTargets,
  mediaBitrates,
  outputName,
  parsePageSelection,
  recommendedLimitMb,
  settingsKey,
  typedSeconds,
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

test("a dragged handle stays inside the recording and never passes the other one", () => {
  assert.equal(handleTime("start", 4, "8", 10), "4");
  assert.equal(handleTime("start", 9, "8", 10), "7.99");
  assert.equal(handleTime("start", 10, "", 10), "9.99", "an empty end means the end of the recording");
  assert.equal(handleTime("start", 10, "30", 10), "9.99", "an end typed beyond the recording is no room for the start");
  assert.equal(handleTime("end", 9.5, "4", 10), "9.5");
  assert.equal(handleTime("end", 10, "4", 10), "", "at the very end nothing is cut off");
  assert.equal(handleTime("end", 3, "30", 10), "", "a start typed beyond the recording leaves no room for the end");
  assert.equal(handleTime("end", 3, "4", 10), "4.01");
  assert.equal(handleTime("start", 4, "1:30", 10), "4", "a text that is no time holds no handle back");
  assert.equal(handleTime("end", 3, "1:30", 10), "3");
});

test("a time field is read as seconds, as empty, or as no time at all", () => {
  for (const [text, seconds] of [["90.5", 90.5], [" 7 ", 7], ["0", 0], ["5.", 5], [".5", 0.5], ["0,15", 0.15], ["９０．５", 90.5]] as const) {
    assert.equal(typedSeconds(text), seconds, text);
  }
  assert.equal(typedSeconds(""), null);
  assert.equal(typedSeconds("  "), null);
  for (const text of ["1:30", "1e", "1e3", "-5", "1,000.5", "1.2.3", "Infinity", "NaN", "0x10", "five", "1".repeat(10), "9".repeat(400)]) {
    assert.ok(Number.isNaN(typedSeconds(text)), `${text} was read as ${typedSeconds(text)}`);
  }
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
  // An open end is not the same as an end nobody can read, or the file saved before would be offered again.
  for (const unreadable of [{ end: "1e" }, { start: "1:30" }]) {
    const open = { ...settings, media: { ...settings.media, start: "", end: "" } };
    assert.notEqual(settingsKey("media", { ...open, media: { ...open.media, ...unreadable } }), settingsKey("media", open), JSON.stringify(unreadable));
  }
  // The same moment written in another form is no change.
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
