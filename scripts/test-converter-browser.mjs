import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { PDFDocument } from "pdf-lib";
import { startTestServer } from "./test-server.mjs";

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find(existsSync);
assert.ok(executablePath, "Chrome/Chromium is required for converter browser E2E");

const externalOrigin = process.env.CONVERTER_BROWSER_ORIGIN;
const server = externalOrigin ? null : await startTestServer();
const origin = externalOrigin || `http://127.0.0.1:${server.port}`;
const temporary = await mkdtemp(join(tmpdir(), "local-converter-"));
const downloads = join(temporary, "downloads");
await import("node:fs/promises").then(({ mkdir }) => mkdir(downloads));

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const pngOne = join(temporary, "one.png");
const pngTwo = join(temporary, "two.png");
await Promise.all([writeFile(pngOne, png), writeFile(pngTwo, png)]);

function bmpFixture() {
  const width = 1200;
  const height = 600;
  const rowStride = Math.ceil(width * 3 / 4) * 4;
  const buffer = Buffer.alloc(54 + rowStride * height);
  buffer.write("BM", 0);
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(54, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.writeUInt32LE(rowStride * height, 34);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = 54 + y * rowStride + x * 3;
      buffer[offset] = (x * 3 + y) % 256;
      buffer[offset + 1] = (x + y * 2) % 256;
      buffer[offset + 2] = (x * 2 + y * 3) % 256;
    }
  }
  return buffer;
}
const bmpPath = join(temporary, "scan.bmp");
await writeFile(bmpPath, bmpFixture());

function wavFixture() {
  const sampleRate = 8000;
  const samples = sampleRate / 4;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    buffer.writeInt16LE(Math.round(Math.sin(index / sampleRate * Math.PI * 2 * 440) * 9000), 44 + index * 2);
  }
  return buffer;
}
const wavPath = join(temporary, "tone.wav");
await writeFile(wavPath, wavFixture());
const flacPath = join(temporary, "tone.flac");
const mkvPath = join(temporary, "tone.mkv");
await Promise.all([
  writeFile(flacPath, Buffer.from("ZkxhQwAAACICQAJAAADpAADpAfQA8AAAAZCy9exxNKc2Tq8mNqiupA+jhAAALg0AAABMYXZmNjAuMTYuMTAwAQAAABUAAABlbmNvZGVyPUxhdmY2MC4xNi4xMDD/+HQIAAGPJE4BIgU/CkgNtg/BD8QODAqP5jFGjwxrP9/AEH+MYUE+rwigEg9Mna73aeiOqCKCCKEEqUCIGQOFkTTIqQlgmiemmFpCyKAnTELDCYSYEEkRy4TCUKKhGtaSyAMISkogUQpMDIZjLTVhGJQmIjLTWhYRhYoWWRhDJpZElCFYuWTUwRhQli4mJNcqFgjBMtJq4RgBhgYRAI2QQ8hQhiTE8jK4olEkuIYhNFYLLCyxetZMJhAgGGBGbKSYGQzGWmsQwIxKC0lZemgQIUKJAhRoMSFBhQ5E+xl9K5GOo9ApgF6E0w==", "base64")),
  writeFile(mkvPath, Buffer.from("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", "base64")),
]);

async function clearDownloads() {
  for (const name of await readdir(downloads)) await rm(join(downloads, name));
}

async function waitForDownload(timeout = 120_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const names = (await readdir(downloads)).filter((name) => !name.endsWith(".crdownload"));
    if (names.length > 0) return join(downloads, names[0]);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("converter download timed out");
}

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server"],
});

try {
  const page = await browser.newPage();
  const clientErrors = [];
  const uploadRequests = [];
  page.on("pageerror", (error) => clientErrors.push(error.message));
  page.on("request", (request) => {
    if (!["GET", "HEAD"].includes(request.method())) uploadRequests.push(`${request.method()} ${request.url()}`);
  });
  const session = await page.createCDPSession();
  await session.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
  await page.goto(`${origin}/en`, { waitUntil: "networkidle2", timeout: 30_000 });
  assert.equal(await page.title(), "LocalConvert");
  assert.match(await page.$eval(".converter-device-card", (element) => element.textContent || ""), /files stay in this browser tab/i);
  assert.match(await page.$eval(".converter-task-heading", (element) => element.textContent || ""), /MKV.*AVI.*FLAC.*OGG.*AAC/i);
  assert.doesNotMatch(await page.$eval(".local-converter", (element) => element.textContent || ""), /\bmom\b/i);
  assert.equal(
    await page.evaluate(() => {
      const converter = document.querySelector(".local-converter").getBoundingClientRect();
      const main = document.querySelector("main").getBoundingClientRect();
      return Math.abs(converter.left - main.left) <= 1 && Math.abs(converter.right - main.right) <= 1;
    }),
    true,
    "converter breaks out of the site's reading column",
  );
  const controlMetrics = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
    const selected = document.querySelector('[role="tab"][aria-selected="true"]');
    return {
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
      minimumTabHeight: Math.min(...tabs.map((tab) => tab.getBoundingClientRect().height)),
      selectedBackground: selected ? getComputedStyle(selected).backgroundColor : "transparent",
      submitHeight: document.querySelector('[data-testid="converter-submit"]').getBoundingClientRect().height,
      browseHeight: document.querySelector(".converter-dropzone button").getBoundingClientRect().height,
    };
  });
  assert.equal(controlMetrics.accent, "#855c3b");
  assert.ok(controlMetrics.minimumTabHeight >= 44, "converter tabs are too small");
  assert.ok(controlMetrics.submitHeight >= 44, "converter submit target is too small");
  assert.ok(controlMetrics.browseHeight >= 36, "converter file picker target is too small");
  assert.notEqual(controlMetrics.selectedBackground, "rgb(37, 99, 235)");

  await page.focus('[role="tab"]');
  await page.keyboard.press("End");
  assert.equal(await page.$eval('[role="tab"][aria-selected="true"]', (element) => element.id), "converter-tab-image");
  assert.equal(await page.$eval('[role="tabpanel"]', (element) => element.getAttribute("aria-labelledby")), "converter-tab-image");
  await page.keyboard.press("Home");
  assert.equal(await page.$eval('[role="tab"][aria-selected="true"]', (element) => element.id), "converter-tab-media");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.$eval('[role="tab"][aria-selected="true"]', (element) => element.id), "converter-tab-image");

  const tabs = await page.$$('[role="tab"]');
  await tabs[3].click();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pngOne);
  await page.select('[data-testid="converter-target"]', "image/jpeg");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const jpegPath = await waitForDownload();
  assert.deepEqual([...((await readFile(jpegPath)).subarray(0, 3))], [0xff, 0xd8, 0xff]);

  await (await page.$('[data-testid="converter-input"]')).uploadFile(bmpPath);
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pngOne);
  await page.waitForFunction(() => document.querySelector(".converter-dimensions")?.textContent?.startsWith("1 × 1"));
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.match(
    await page.$eval(".converter-dimensions", (element) => element.textContent || ""),
    /^1 × 1 px/,
    "an older image decode overwrote the latest file selection",
  );
  await (await page.$('[data-testid="converter-input"]')).uploadFile(bmpPath);
  await page.waitForSelector('.converter-image-preview[data-ready="true"] canvas');
  async function imagePreviewMetrics() {
    return page.$eval(".converter-image-preview", (preview) => {
      const canvas = preview.querySelector("canvas");
      const previewRect = preview.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      return {
        width: canvas.width,
        height: canvas.height,
        renderedRatio: canvasRect.width / canvasRect.height,
        fullyVisible:
          canvasRect.left >= previewRect.left - 0.5
          && canvasRect.top >= previewRect.top - 0.5
          && canvasRect.right <= previewRect.right + 0.5
          && canvasRect.bottom <= previewRect.bottom + 0.5,
      };
    });
  }
  const originalPreview = await imagePreviewMetrics();
  assert.deepEqual(
    { width: originalPreview.width, height: originalPreview.height, fullyVisible: originalPreview.fullyVisible },
    { width: 1200, height: 600, fullyVisible: true },
    "the original image is not fully represented by the real output renderer",
  );
  assert.ok(Math.abs(originalPreview.renderedRatio - 2) < 0.02);
  await page.select('[data-testid="image-crop"]', "square");
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".converter-image-preview canvas");
    return canvas?.width === 600 && canvas.height === 600;
  });
  assert.equal((await imagePreviewMetrics()).renderedRatio, 1);
  await page.select('[data-testid="image-crop"]', "4:3");
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".converter-image-preview canvas");
    return canvas?.width === 800 && canvas.height === 600;
  });
  assert.ok(Math.abs((await imagePreviewMetrics()).renderedRatio - 4 / 3) < 0.01);
  await page.select('[data-testid="image-crop"]', "16:9");
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".converter-image-preview canvas");
    return canvas?.width === 1067 && canvas.height === 600;
  });
  assert.ok(Math.abs((await imagePreviewMetrics()).renderedRatio - 16 / 9) < 0.01);
  await page.select('[data-testid="converter-target"]', "image/png");
  await page.select('[data-testid="image-max-edge"]', "800");
  await page.select('[data-testid="image-rotation"]', "90");
  await page.waitForFunction(() => {
    const canvas = document.querySelector(".converter-image-preview canvas");
    return canvas?.width === 450 && canvas.height === 800;
  });
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const convertedPngPath = await waitForDownload();
  const convertedPng = await readFile(convertedPngPath);
  assert.deepEqual([...(convertedPng.subarray(0, 8))], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(convertedPng.readUInt32BE(16), 450);
  assert.equal(convertedPng.readUInt32BE(20), 800);
  assert.ok(await page.$(".converter-result"), "converter provides no persistent mobile-safe download link");

  await page.select('[data-testid="image-rotation"]', "0");
  await page.select('[data-testid="converter-target"]', "image/jpeg");
  await page.focus('[data-testid="image-quality"]');
  await page.keyboard.press("Home");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const compactJpegSize = (await readFile(await waitForDownload())).length;
  await page.focus('[data-testid="image-quality"]');
  await page.keyboard.press("End");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const highQualityJpegSize = (await readFile(await waitForDownload())).length;
  assert.ok(compactJpegSize < highQualityJpegSize, "image quality control does not affect output size");
  console.log("PASS: image resize, rotation, quality compression, and persistent result");

  await (await page.$$('[role="tab"]'))[1].click();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pngOne, bmpPath);
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const pdfPath = await waitForDownload();
  const pdfBytes = await readFile(pdfPath);
  assert.equal(pdfBytes.subarray(0, 5).toString(), "%PDF-");
  assert.equal((await PDFDocument.load(pdfBytes)).getPageCount(), 2);

  const pdfFirstPath = join(temporary, "first.pdf");
  const pdfCopyPath = join(temporary, "second.pdf");
  await Promise.all([writeFile(pdfFirstPath, pdfBytes), writeFile(pdfCopyPath, pdfBytes)]);
  await (await page.$$('[role="tab"]'))[2].click();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath, pdfCopyPath);
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const mergedPdfPath = await waitForDownload();
  const mergedPdfBytes = await readFile(mergedPdfPath);
  assert.equal(mergedPdfBytes.subarray(0, 5).toString(), "%PDF-");
  assert.equal((await PDFDocument.load(mergedPdfBytes)).getPageCount(), 4);
  console.log("PASS: PDF merge");

  await page.select('[data-testid="pdf-operation"]', "arrange");
  await page.waitForSelector(".converter-result", { hidden: true });
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath);
  await page.waitForSelector(".converter-page-count");
  await page.click('[data-testid="pdf-pages"]');
  await page.keyboard.down("Control");
  await page.keyboard.press("A");
  await page.keyboard.up("Control");
  await page.keyboard.type("2");
  assert.equal(await page.$eval('[data-testid="pdf-pages"]', (element) => element.value), "2");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  await page.waitForSelector(".converter-result");
  const arrangedPdf = await PDFDocument.load(await readFile(await waitForDownload()));
  assert.equal(arrangedPdf.getPageCount(), 1);
  console.log("PASS: PDF arrange");

  await page.select('[data-testid="pdf-operation"]', "rotate");
  await page.waitForSelector(".converter-result", { hidden: true });
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath);
  await page.waitForSelector(".converter-page-count");
  await page.click('[data-testid="pdf-pages"]');
  await page.keyboard.down("Control");
  await page.keyboard.press("A");
  await page.keyboard.up("Control");
  await page.keyboard.type("1");
  assert.equal(await page.$eval('[data-testid="pdf-pages"]', (element) => element.value), "1");
  await page.select('[data-testid="pdf-rotation"]', "90");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  await page.waitForSelector(".converter-result");
  const rotatedPdf = await PDFDocument.load(await readFile(await waitForDownload()));
  assert.equal(rotatedPdf.getPage(0).getRotation().angle, 90);
  assert.equal(rotatedPdf.getPage(1).getRotation().angle, 0);
  console.log("PASS: image-to-PDF, merge, arrange, and selective rotation");

  await (await page.$$('[role="tab"]'))[0].click();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(wavPath);
  await page.waitForSelector('[data-testid="media-timeline"]');
  await page.waitForFunction(
    () => Number(document.querySelector('[data-testid="media-duration"]')?.getAttribute("data-seconds")) > 0.2,
    { timeout: 10_000 },
  );
  assert.ok(
    await page.$eval('[data-testid="media-duration"]', (element) => Number(element.getAttribute("data-seconds")) > 0.2),
    "the media editor did not load a playable duration",
  );
  await page.select('[data-testid="converter-target"]', "mp3");
  await page.click('[data-testid="converter-submit"]');
  await page.waitForSelector('[data-testid="converter-cancel"]');
  assert.equal(await page.$eval('[data-testid="converter-input"]', (element) => element.disabled), true);
  assert.equal(await page.$$eval('[role="tab"]', (elements) => elements.every((element) => element.disabled)), true);
  await page.click('[data-testid="converter-cancel"]');
  await page.waitForFunction(() => !document.querySelector('[data-testid="converter-submit"]')?.disabled);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(await page.$(".converter-result"), null, "a canceled conversion published a stale result");
  await page.$eval('[data-testid="trim-start"]', (element) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, "0.05");
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.$eval('[data-testid="trim-end"]', (element) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(element, "0.15");
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.click('[data-testid="media-play-selection"]');
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.ok(
    await page.$eval('[data-testid="media-current-time"]', (element) => {
      const seconds = Number(element.getAttribute("data-seconds"));
      return seconds >= 0.05 && seconds <= 0.15;
    }),
    "the selected media range cannot be previewed before conversion",
  );
  await page.select('[data-testid="converter-target"]', "wav");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const trimmedWav = await readFile(await waitForDownload());
  assert.equal(trimmedWav.subarray(0, 4).toString(), "RIFF");
  assert.ok(trimmedWav.length < (await readFile(wavPath)).length, "audio trim did not reduce duration");
  await page.click('[data-testid="trim-start"]');
  await page.keyboard.down("Control");
  await page.keyboard.press("A");
  await page.keyboard.up("Control");
  await page.keyboard.press("Backspace");
  await page.click('[data-testid="trim-end"]');
  await page.keyboard.down("Control");
  await page.keyboard.press("A");
  await page.keyboard.up("Control");
  await page.keyboard.press("Backspace");
  for (const [mediaPath, output, signature] of [
    [wavPath, "mp3", "mp3"],
    [wavPath, "m4a", "m4a"],
    [flacPath, "mp3", "mp3"],
    [mkvPath, "mp3", "mp3"],
  ]) {
    await (await page.$('[data-testid="converter-input"]')).uploadFile(mediaPath);
    await page.select('[data-testid="converter-target"]', output);
    if (output !== "wav") await page.select('[data-testid="media-quality"]', "compact");
    await clearDownloads();
    await page.click('[data-testid="converter-submit"]');
    const outputPath = await waitForDownload();
    const outputBytes = await readFile(outputPath);
    if (signature === "mp3") {
      assert.ok(outputBytes.subarray(0, 3).toString() === "ID3" || (outputBytes[0] === 0xff && (outputBytes[1] & 0xe0) === 0xe0));
    } else if (signature === "wav") {
      assert.equal(outputBytes.subarray(0, 4).toString(), "RIFF");
      assert.equal(outputBytes.subarray(8, 12).toString(), "WAVE");
    } else {
      assert.equal(outputBytes.subarray(4, 8).toString(), "ftyp");
    }
  }
  console.log("PASS: audio trim, bitrate profiles, and media formats");

  assert.deepEqual(uploadRequests, [], "converter made a non-read network request");
  assert.deepEqual(clientErrors, []);

  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(window, "createImageBitmap", { value: undefined, configurable: true });
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(`${origin}/zh`, { waitUntil: "networkidle2", timeout: 30_000 });
  assert.match(await page.$eval(".converter-device-card", (element) => element.textContent || ""), /文件始终留在这个浏览器标签页/);
  assert.doesNotMatch(await page.$eval(".local-converter", (element) => element.textContent || ""), /妈妈/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await (await page.$$('[role="tab"]'))[3].click();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pngOne);
  await page.select('[data-testid="converter-target"]', "image/jpeg");
  await page.click('[data-testid="converter-submit"]');
  await page.waitForSelector(".converter-result");
  const fallbackJpegHeader = await page.$eval(".converter-result a", async (element) => {
    const bytes = new Uint8Array(await (await fetch(element.href)).arrayBuffer());
    return Array.from(bytes.subarray(0, 3));
  });
  assert.deepEqual(fallbackJpegHeader, [0xff, 0xd8, 0xff]);
  assert.ok(
    await page.$eval(".converter-result a", (element) => element.getBoundingClientRect().height >= 44),
    "mobile save action is too small",
  );
  assert.deepEqual(clientErrors, []);
  await page.screenshot({ path: "/tmp/local-converter-e2e.png", fullPage: true });
  console.log("PASS: touch layout, Safari image fallback, and explicit mobile save action");

  console.log("OK: image edit/compression, PDF page tools, audio trim/compression, mobile fallback, no uploads");
} finally {
  await browser.close();
  if (server) await server.stop();
  await rm(temporary, { recursive: true, force: true });
}
