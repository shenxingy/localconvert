import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, truncate, writeFile } from "node:fs/promises";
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
// Like a browser's own recording, this file does not say how long it is (FFmpeg: -c:a libopus -live 1).
const endlessPath = join(temporary, "recording.webm");
await Promise.all([
  writeFile(endlessPath, Buffer.from("GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIG7TbuMU6uEElTDZ1OsggEl7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmlSrXsYMPQkBNgIRMYXZmV0GETGF2ZhZUrmvlrgEAAAAAAABc14EBc8WIAAAAAAAAAAGcgQAitZyDdW5kiIEAhoZBX09QVVNWqoNjLqBWu4QExLQAg4EC4ZGfgQG1iEDncAAAAAAAYmSBEGOik09wdXNIZWFkAQE4AYC7AAAAAAASVMNnrXNzqmPAi2PFiAAAAAAAAAABZ8iZRaOHRU5DT0RFUkSHjExhdmMgbGlib3B1cx9DtnVC7ueBAKPJgQAAgHiCAbdsRyTqAkZv+rYDjIE01uheAesbsV7vyXgY8gqzIUHM0aaf4Yqbhp1rgeoEnutAiitHUCgJ0EZTAHRNtp96w/QA+aO/gQAVgHijP/esmIUDXCYKV5+K8o09bIVMwBPqQbZh53f7dxTMWHWvNRLH9wshBXhb4UZ4svXifY+1ePppKdPLo7aBACmAeJujElFFAKzjUZtzIbzvkYf9xoYkZjRJyLfYYOyuGQ16hsiSDl+FlUmChd1GPvaUKYuju4EAPYB4m6MRtBy/UiiBezmWuWR9rnAX1N7fcFaVORBbFQ/O0UoSEsPPQg+XUCym9WlXzffTW861RJUCo7aBAFGAeJujX3Wc/Ekzv3Gtj3Z82Pq8kwmZjM2lWPfbnOSnVPmLENDRbD6vqb1whI1O6meMI0ujtoEAZYB4m6MSU6pIepxkBcAZWxDEZunhjVEMwCfRUUPmZxEArmEnBwLjy+ZXRKf2k1fJSINSo6OzgQB5gHibo191nPxF716VElxffwytIzcZwY6mzukzsvtm/vOpedow/dAE/ntZBPrZKc4Lo7aBAI2AeJujElFFAKzioGeYMhY20JhA2q2Yi8K6PEev33V+5e1ja7Ez8i2oQAozc2Ohok40sAGjtIEAoYB4m6MSVs4f6hEeLVwsEak3raJych2zKoVb1kS5ElFv+vW5C24SW4CKiBNaT9ZFtF2jrYEAtYBImysfdZz8STOyU3nE0rzGfspP+zQH1ChYyoZcEqC+igyFwapBU3ywoqOxgQDJgEibKtJRRP3BE+FTYbX3zNaaMjYoiABxTlNZsDVxHKT5iFx7wU7bTTQ6ciO3fqOygQDdgEibKx91nPxJSi+6efHPbIjKT2qJgjRG9pCgXHiQ8ygoVy/8U1D0SDlPUk8io0Cgv6G3gQDxAEibu5AHdQsf9Z6BuE+YHGWd9JcqwVpEWEHH4lCvq2vtboJAvP3bhv8nQWbfzLJ/W7fSgHWigzVn4A==", "base64")),
  writeFile(flacPath, Buffer.from("ZkxhQwAAACICQAJAAADpAADpAfQA8AAAAZCy9exxNKc2Tq8mNqiupA+jhAAALg0AAABMYXZmNjAuMTYuMTAwAQAAABUAAABlbmNvZGVyPUxhdmY2MC4xNi4xMDD/+HQIAAGPJE4BIgU/CkgNtg/BD8QODAqP5jFGjwxrP9/AEH+MYUE+rwigEg9Mna73aeiOqCKCCKEEqUCIGQOFkTTIqQlgmiemmFpCyKAnTELDCYSYEEkRy4TCUKKhGtaSyAMISkogUQpMDIZjLTVhGJQmIjLTWhYRhYoWWRhDJpZElCFYuWTUwRhQli4mJNcqFgjBMtJq4RgBhgYRAI2QQ8hQhiTE8jK4olEkuIYhNFYLLCyxetZMJhAgGGBGbKSYGQzGWmsQwIxKC0lZemgQIUKJAhRoMSFBhQ5E+xl9K5GOo9ApgF6E0w==", "base64")),
  writeFile(mkvPath, Buffer.from("GkXfo6NChoEBQveBAULygQRC84EIQoKIbWF0cm9za2FCh4EEQoWBAhhTgGcBAAAAAAAFvBFNm3TAv4SjsxesTbuLU6uEFUmpZlOsgaFNu4tTq4QWVK5rU6yB8U27jFOrhBJUw2dTrIIBUE27jFOrhBxTu2tTrIIFoOwBAAAAAAAAUwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFUmpZsu/hCFNqCIq17GDD0JATYCNTGF2ZjYwLjE2LjEwMFdBjUxhdmY2MC4xNi4xMDBzpJDnfdXEfsU0n97/K015ggK5RImIQGZAAAAAAAAWVK5r2r+EgALlMq4BAAAAAAAAS9eBAXPFiF61epaXxlJknIEAIrWcg3VuZIiBAIaFQV9BQUNWqoQHoSAAg4EC4ZGfgQG1iEC/QAAAAAAAYmSBIFXugQBjooUViFblABJUw2dAf7+EJNj7yHNzoGPAgGfImkWjh0VOQ09ERVJEh41MYXZmNjAuMTYuMTAwc3PTY8CLY8WIXrV6lpfGUmRnyJ5Fo4dFTkNPREVSRIeRTGF2YzYwLjMxLjEwMiBhYWNnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjAwLjE3ODAwMDAwMAAfQ7Z1Q8W/hGL3c83ngQCjQkyBAACA3gIATGF2YzYwLjMxLjEwMgACPGhcIOySPYU5uk3e+Jz1dV3xO+OucnVRvrmkif/0DSmOYtmXd/v9bXjz10BmbML65DtrljKPNKZtjLDc3+/vKG3FmzI2E0lpXd9w5i95/2/kylzDzn/91FPO6uAf9uXfDqhLM6pRSSWCgXVtKIYJ5O7kiUmBKkKuj0JG/vZNFK5+OilofVPu0qC6K6h01Rt7wmHX6SuAUtiub9K7vjGntofmdAyFhum8i5uj2jrwhUgx/JNJ0cbQeLoNVOfDfClEgefk16MaJgrEptfhryWqzA8cJazmUQokuGOEoiCIKjn4a+9KzMHFHt2FNLfKzzlOLSnUhTkgnKYwU4NKelK+q3ZLT0vqnt2FNLfKzz2zi3S+WLeoqJb9JjPbOLSnKjzlOpymMFAIpqAQUAanLBdRUSnmA5RODZrd2Ve13d2D2ukqF3d2D2uk7BcUiGXSSC66RAuxkHtdJILsZBTdJ8xtuktZcnyG26S0bUyC+5PzG0SGv2p8hexJlkPyy/t5IfrT+s5DzP8DifjD8wpP9WX5OSf5Ev1ME/zs+9yHqft5D5D/n4IfsF/J6Q/Ch+X4h+NvKk/qt8zCf1Q/QaT/Yd+RYn9X/wOEvs96cIfh/+9pD7V/nLIfrJ/FkQ+F3yKI/Gf42E/yb/i6J/dP8pBP9In4Nyfb+mEvD3z+Ifm5/KeQ+6P4lCH5mftkT7N6nJ9d+o5P8735myf23+6BP8bn03Ie0PnsQ+Dn2FIfnn/OUQ+zf0AIff35KcCjQWqBAICAARg0KLZqMziSAAAJJvjfGcNyISwmxW1WIuu5zlL6ms21WKXI5ztNZEs21ZVDPPHeq40xkurYtDm7n3YuKqlhcbd1YVjeYfuPeMe7q/1Y+B6VcedSkVMItRWiyVK2SoiItmkZsKsS+TEhDJCB6U7+3f/3+jacN6t8FtxvI9V4y+psVtVicvOJsKl1JT0cUlkZ1SAybNihWLVScM2VFFh5MBpxxmKvDAWxxmSvDBzpxmR8MHNsZkKvBwbHFirwkFscWKvCQWxxYHdxNmYHfBzpxmR8MHBmZCd3BmZirwkFqcWJ8JBNmYHdxNmZHwwc6cZkfDBwbGZCrwcWxxYq8JBb4b99GT4d9y+G8/u/8Qe8Pxmz+7/wb30ZPh33m+G/fQ/8J9y+M2f3f+IPeHJmd95vhv30ZPhPuXw3n0P/CfeH4zO+5/g3vDkzO+83w376H/hPuXw3n0P/EHvDkzO+83w3n0P/CfeHJxxTu2uXv4RY4hopu4+zgQC3iveBAfGCAdXwgQk=", "base64")),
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

// Each page of a fixture has its own width, so a test can say which pages a file holds and in which order.
async function pdfFixture(name, widths) {
  const document = await PDFDocument.create();
  for (const width of widths) document.addPage([width, 200]);
  const path = join(temporary, name);
  await writeFile(path, await document.save());
  return path;
}
async function pageWidths(path) {
  return (await PDFDocument.load(await readFile(path))).getPages().map((page) => page.getWidth());
}

// Sun audio under a video's name: FFmpeg reads it, no browser plays it.
function auFixture(seconds) {
  const samples = 8000 * seconds;
  const buffer = Buffer.alloc(24 + samples * 2);
  buffer.write(".snd", 0);
  [24, samples * 2, 3, 8000, 1].forEach((value, index) => buffer.writeUInt32BE(value, 4 + index * 4));
  for (let index = 0; index < samples; index += 1) {
    buffer.writeInt16BE(Math.round(Math.sin(index / 8000 * Math.PI * 2 * 440) * 9000), 24 + index * 2);
  }
  return buffer;
}
const auPath = join(temporary, "tone.avi");
await writeFile(auPath, auFixture(0.25));    // as long as the WAV
const longAuPath = join(temporary, "long.avi");
await writeFile(longAuPath, auFixture(1200));

function wavSeconds(bytes) {
  const data = bytes.indexOf("data", 12, "latin1");
  return bytes.readUInt32LE(data + 4) / bytes.readUInt32LE(28);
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
  assert.match(await page.$eval(".converter-device-card", (element) => element.textContent || ""), /files are not uploaded.*choose Save file.*a copy you save stays on your device until you delete it/is);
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

  assert.equal(await page.$eval(".converter-footer-links a", (link) => link.href), "https://alexshen.dev/en/tools");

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
  assert.equal(await page.$(".converter-result"), null, "the page offers a rotated image while no rotation is chosen");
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

  const pdfFirstPath = await pdfFixture("first.pdf", [101, 102]);
  const pdfSecondPath = await pdfFixture("second.pdf", [201, 202, 203]);
  await (await page.$$('[role="tab"]'))[2].click();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath, pdfSecondPath);
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const mergedPdfPath = await waitForDownload();
  const mergedPdfBytes = await readFile(mergedPdfPath);
  assert.equal(mergedPdfBytes.subarray(0, 5).toString(), "%PDF-");
  assert.deepEqual(await pageWidths(mergedPdfPath), [101, 102, 201, 202, 203]);
  console.log("PASS: PDF merge");

  await page.select('[data-testid="pdf-operation"]', "arrange");
  await page.waitForSelector(".converter-result", { hidden: true });
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath);
  await page.waitForSelector('[data-testid="pdf-page-count"][data-count]');
  await page.click('[data-testid="pdf-pages"]');
  await page.keyboard.down("Control");
  await page.keyboard.press("A");
  await page.keyboard.up("Control");
  await page.keyboard.type("2");
  assert.equal(await page.$eval('[data-testid="pdf-pages"]', (element) => element.value), "2");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  await page.waitForSelector(".converter-result");
  assert.deepEqual(await pageWidths(await waitForDownload()), [102]);
  console.log("PASS: PDF arrange");

  async function typeInto(testId, value) {
    await page.click(`[data-testid="${testId}"]`);
    await page.keyboard.down("Control");
    await page.keyboard.press("A");
    await page.keyboard.up("Control");
    await page.keyboard.press("Backspace");
    if (value) await page.keyboard.type(value);
    await page.keyboard.press("Tab");
  }
  const offered = () => page.$eval(".converter-actions", (actions) => /ready/i.test(actions.textContent || ""))
    .then(async (message) => ({ link: Boolean(await page.$(".converter-result")), message }));

  assert.deepEqual(await offered(), { link: true, message: true });
  await typeInto("pdf-pages", "1");
  assert.deepEqual(await offered(), { link: false, message: false }, "the page offers a file made with other pages");
  await typeInto("pdf-pages", "2");
  assert.deepEqual(await offered(), { link: true, message: true }, "the file for these pages is not offered any more");

  // Reading a file waits until the test lets it go on: what the page shows meanwhile is not a matter of speed.
  async function holdReading() {
    await page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      let release;
      const released = new Promise((resolve) => { release = resolve; });
      Blob.prototype.arrayBuffer = async function arrayBuffer() { await released; return read.call(this); };
      window.releaseReading = () => { Blob.prototype.arrayBuffer = read; release(); };
    });
    return () => page.evaluate(() => window.releaseReading());
  }
  const settingsLocked = () => page.$$eval(
    ".converter-editor select, .converter-editor input:not(.converter-media-scrubber), [data-testid='pdf-operation']",
    (elements) => ({ count: elements.length, open: elements.filter((element) => !element.disabled).map((element) => element.dataset.testid) }),
  );

  await typeInto("pdf-pages", "9");
  await page.click('[data-testid="converter-submit"]');
  await page.waitForFunction(() => /valid pages/.test(document.querySelector(".converter-actions").textContent));
  await typeInto("pdf-pages", "2");
  assert.deepEqual(await offered(), { link: true, message: true }, "the page still says the pages are wrong after they were corrected");

  let release = await holdReading();
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  await page.waitForSelector('[data-testid="converter-cancel"]');
  assert.deepEqual(await settingsLocked(), { count: 2, open: [] }, "a setting can be changed while the file is being made");
  await release();
  assert.deepEqual(await pageWidths(await waitForDownload()), [102]);
  assert.deepEqual((await settingsLocked()).open, ["pdf-operation", "pdf-pages"]);

  // A longer file takes the place of a shorter one: nothing of the shorter one may be used.
  release = await holdReading();
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfSecondPath);
  await page.waitForFunction(() => document.querySelector(".converter-files")?.textContent?.includes("second.pdf"));
  const whileCounting = await page.evaluate(() => ({
    pages: document.querySelector('[data-testid="pdf-pages"]').value,
    count: document.querySelector(".converter-page-count")?.textContent?.match(/\d+/)?.[0] ?? null,
    submit: !document.querySelector('[data-testid="converter-submit"]').disabled,
  }));
  assert.deepEqual(whileCounting, { pages: "", count: null, submit: false }, "the new file can be converted with the old page count");
  await page.evaluate(() => {
    const dropped = new DataTransfer();
    dropped.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }));
    document.querySelector(".converter-dropzone").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dropped }));
  });
  await page.waitForFunction(() => /not supported/.test(document.querySelector(".converter-actions").textContent));
  assert.match(await page.$eval(".converter-files", (element) => element.textContent), /second\.pdf/);
  await release();
  await page.waitForFunction(() => document.querySelector('[data-testid="pdf-pages"]').value === "1-3", { timeout: 10_000 })
    .catch(() => assert.fail("a file that was not accepted stopped the page count of the one before it"));
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  assert.deepEqual(await pageWidths(await waitForDownload()), [201, 202, 203]);
  const repairedPath = join(temporary, "repaired.pdf");
  await writeFile(repairedPath, "not a PDF yet");
  await (await page.$('[data-testid="converter-input"]')).uploadFile(repairedPath);
  await page.waitForFunction(() => /not supported/.test(document.querySelector(".converter-actions").textContent));
  await writeFile(repairedPath, await readFile(pdfFirstPath));
  await (await page.$('[data-testid="converter-input"]')).uploadFile(repairedPath);
  await page.waitForFunction(() => document.querySelector('[data-testid="pdf-pages"]')?.value === "1-2", { timeout: 10_000 })
    .catch(() => assert.fail("the same file cannot be chosen again after it was repaired"));
  console.log("PASS: a saved PDF belongs to the file and the pages on the page");

  await page.select('[data-testid="pdf-operation"]', "rotate");
  await page.waitForSelector(".converter-result", { hidden: true });
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath);
  await page.waitForSelector('[data-testid="pdf-page-count"][data-count]');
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
  assert.deepEqual(await settingsLocked(), { count: 6, open: [] }, "a media setting can be changed while the file is being made");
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
  assert.ok(Math.abs(wavSeconds(trimmedWav) - 0.1) < 0.002, `the trimmed audio lasts ${wavSeconds(trimmedWav)} s, not 0.1 s`);
  assert.ok(await page.$(".converter-result"));
  await page.select('[data-testid="converter-target"]', "mp3");
  assert.equal(await page.$(".converter-result"), null, "the page offers a WAV while MP3 is chosen");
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
  await (await page.$('[data-testid="converter-input"]')).uploadFile(endlessPath);
  await page.waitForSelector('[data-testid="converter-submit"]:not([disabled])', { timeout: 10_000 })
    .catch(() => assert.fail("a recording that does not say how long it is cannot be converted"));
  await page.select('[data-testid="converter-target"]', "wav");
  await clearDownloads();
  await page.click('[data-testid="converter-submit"]');
  const recorded = wavSeconds(await readFile(await waitForDownload()));
  assert.ok(Math.abs(recorded - 0.25) < 0.03, `the recording lasts 0.25 s, the saved file ${recorded} s`);
  console.log("PASS: audio trim, bitrate profiles, and media formats");

  async function freshPage(...prepare) {
    const other = await browser.newPage();
    const otherSession = await other.createCDPSession();
    await otherSession.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    for (const step of prepare) await other.evaluateOnNewDocument(step);
    await other.goto(`${origin}/en`, { waitUntil: "networkidle2", timeout: 30_000 });
    return other;
  }
  const choose = async (target, path) => (await target.$('[data-testid="converter-input"]')).uploadFile(path);
  const convertible = (target, problem) => target.waitForSelector('[data-testid="converter-submit"]:not([disabled])', { timeout: 60_000 })
    .catch(() => assert.fail(problem));
  async function savedSeconds(target) {
    await target.select('[data-testid="converter-target"]', "wav");
    await clearDownloads();
    await target.click('[data-testid="converter-submit"]');
    return wavSeconds(await readFile(await waitForDownload()));
  }
  async function refused(target, words, problem) {
    await clearDownloads();
    await target.click('[data-testid="converter-submit"]');
    await target.waitForFunction((reason) => document.querySelector(".converter-actions").textContent.includes(reason), { timeout: 20_000 }, words)
      .catch(() => assert.fail(problem));
    assert.equal(await target.$(".converter-result"), null, problem);
  }

  // Counts the engines and their jobs. With window.holding set, a job waits until the test lets it go.
  const watchEngine = () => {
    const Engine = Worker, send = Worker.prototype.postMessage;
    Object.assign(window, { engines: 0, jobs: 0, holding: false, held: [] });
    window.Worker = class extends Engine {
      constructor(...given) { super(...given); window.engines += 1; }
      terminate() { window.engines -= 1; super.terminate(); }
    };
    Engine.prototype.postMessage = function (message, ...rest) {
      if (message?.type !== "EXEC") return send.call(this, message, ...rest);
      window.jobs += 1;
      if (window.holding) window.held.push(() => send.call(this, message, ...rest));
      else send.call(this, message, ...rest);
    };
    window.letGo = () => { window.holding = false; window.held.splice(0).forEach((start) => start()); };
  };
  const jobs = (target, count) => target.waitForFunction((least) => window.jobs >= least, { timeout: 60_000 }, count);
  async function typeTime(target, testId, value) {
    await target.$eval(`[data-testid="${testId}"]`, (element) => element.select());
    await target.keyboard.press("Backspace");
    await target.keyboard.type(value);
    await target.keyboard.press("Tab");
  }
  const shown = (target) => target.evaluate(() => ({
    section: document.querySelector('[data-testid="media-duration"] strong').textContent,
    length: document.querySelector('[data-testid="media-duration"] small')?.textContent ?? "",
    player: document.querySelector('[data-testid="media-current-time"]').textContent.split(" / ")[1],
    play: !document.querySelector('[data-testid="media-play-selection"]').disabled,
    invited: /play the selection/.test(document.querySelector(".local-converter").textContent),
  }));

  // The player may only estimate the length at first, as it does for sound without a header that states it.
  const estimateLength = () => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "duration");
    Object.defineProperty(HTMLMediaElement.prototype, "duration", { get() { return Math.min(0.1, real.get.call(this)); } });
  };
  const estimated = await freshPage(watchEngine, estimateLength);
  await choose(estimated, wavPath);
  await convertible(estimated, "the sound file cannot be converted");
  const whole = await savedSeconds(estimated);
  assert.ok(Math.abs(whole - 0.25) < 0.002, `nobody typed an end, and the file was cut at an estimated length: ${whole} of 0.25 s`);
  assert.deepEqual(await shown(estimated), { section: "0:00.00 — end of the file", length: "0:00.25", player: "0:00.25", play: true, invited: true }, "the page does not show the length it measured");
  // The file was saved with an open end. A text that is no number is not an open end.
  await estimated.waitForSelector(".converter-result");
  await typeTime(estimated, "trim-end", "1e");
  assert.equal(await estimated.$(".converter-result"), null, "a time that is no number brought the save link back");
  assert.deepEqual(await shown(estimated), { section: "0:00.00 — ?", length: "", player: "0:00.25", play: false, invited: false }, "an end that is no number is shown as an end");
  await refused(estimated, "in seconds", "a time that is no number was taken for the end of the file");
  await typeTime(estimated, "trim-end", "");
  assert.doesNotMatch(await estimated.$eval(".converter-actions", (element) => element.textContent), /in seconds/, "the page still says the time is wrong after it was taken out");
  assert.ok(await estimated.$(".converter-result"), "the file for exactly these settings is not offered again");
  // Here the length was measured, so a start beyond it needs no engine to be refused.
  const before = await estimated.evaluate(() => window.jobs);
  await typeTime(estimated, "trim-start", "5");
  assert.equal((await shown(estimated)).play, false, "a selection with nothing in it can be played");
  await refused(estimated, "before the end of the file", "a start beyond the end of the file was sent to the conversion");
  assert.equal(await estimated.evaluate(() => window.jobs), before, "a start beyond the measured end was sent to the engine");
  await estimated.close();

  // When the sound cannot be measured, the player's word is all there is. It is called an estimate and holds nothing back.
  const notMeasured = () => { BaseAudioContext.prototype.decodeAudioData = () => Promise.reject(new Error("not measured")); };
  const guessed = await freshPage(estimateLength, notMeasured);
  await choose(guessed, wavPath);
  await convertible(guessed, "the sound file cannot be converted");
  const guess = { length: "about 0:00.10", player: "about 0:00.10", play: true, invited: true };
  assert.deepEqual(await shown(guessed), { section: "0:00.00 — end of the file", ...guess }, "an estimated length is shown as if it were known");
  assert.ok(Math.abs(await savedSeconds(guessed) - 0.25) < 0.002, "the file was cut at an estimated length");
  await typeTime(guessed, "trim-end", "0.2");
  assert.deepEqual(await shown(guessed), { section: "0:00.00 — 0:00.20", ...guess, length: "" }, "the page shows another end than the one that was typed");
  assert.ok(Math.abs(await savedSeconds(guessed) - 0.2) < 0.002, "a typed end was held back at an estimated length");
  await typeTime(guessed, "trim-end", "");
  await typeTime(guessed, "trim-start", "0.15");
  assert.ok(Math.abs(await savedSeconds(guessed).catch(() => 0) - 0.1) < 0.002, "a start after an estimated length was not taken");
  await guessed.close();
  // The other way round: the player promises a second of sound where there is a quarter. The times are what was asked for, no length is claimed.
  const promised = await freshPage(notMeasured, () => {
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "duration");
    Object.defineProperty(HTMLMediaElement.prototype, "duration", { get() { return Math.max(1, real.get.call(this)); } });
  });
  await choose(promised, wavPath);
  await convertible(promised, "the sound file cannot be converted");
  await typeTime(promised, "trim-end", "0.8");
  assert.deepEqual(await shown(promised), { section: "0:00.00 — 0:00.80", length: "", player: "about 0:01.00", play: true, invited: true }, "a length is claimed that the file may not have");
  assert.ok(Math.abs(await savedSeconds(promised) - 0.25) < 0.002, "an end beyond the sound changed how much was saved");
  await promised.close();

  // The preview of a long file is still being made when another file takes its place.
  const replaced = await freshPage();
  await choose(replaced, longAuPath);
  await replaced.waitForFunction(() => parseFloat(document.querySelector(".converter-preview-state span")?.style.width) > 4, { timeout: 60_000 });
  await choose(replaced, auPath);
  await convertible(replaced, "the file that took the place of another cannot be converted");
  assert.equal(await replaced.$(".converter-preview-error"), null, "the preview of the file before spoiled the preview of this one");
  const second = await savedSeconds(replaced);
  assert.ok(Math.abs(second - 0.25) < 0.002, `the second file lasts 0.25 s, the saved file ${second} s`);
  await replaced.close();

  // A preview was made and does not play here either: there is nothing left to wait for.
  const silent = await freshPage(() => {
    const make = URL.createObjectURL;
    URL.createObjectURL = (blob) => make.call(URL, blob.type === "audio/mpeg" ? new Blob(["no sound"], { type: blob.type }) : blob);
  });
  await choose(silent, auPath);
  await silent.waitForSelector(".converter-preview-error", { timeout: 60_000 })
    .catch(() => assert.fail("a preview that does not play leaves the page waiting for good"));
  await convertible(silent, "a preview that does not play keeps the conversion shut");
  await silent.waitForFunction(() => Number(document.querySelector('[data-testid="media-duration"]').dataset.seconds) > 0.2, { timeout: 20_000 });
  assert.deepEqual({ ...await shown(silent), length: "", player: "" }, { section: "0:00.00 — end of the file", length: "", player: "", play: false, invited: false }, "the page invites people to play what does not play");
  await silent.close();

  // Cancelled before the engine's own script has arrived: nothing may go on out of sight.
  const canceled = await freshPage(() => {
    const Engine = Worker;
    window.engines = 0;
    window.Worker = class extends Engine { constructor(...given) { super(...given); window.engines += 1; } };
  });
  await choose(canceled, wavPath);
  await convertible(canceled, "the sound file cannot be converted");
  const held = [];
  const hold = (request) => { if (request.resourceType() === "script") held.push(request); else void request.continue(); };
  await canceled.setRequestInterception(true);
  canceled.on("request", hold);
  await canceled.click('[data-testid="converter-submit"]');
  await canceled.waitForSelector('[data-testid="converter-cancel"]');
  for (let tries = 0; held.length === 0 && tries < 100; tries += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(held.length > 0, "the engine's script was not asked for");
  await new Promise((resolve) => setTimeout(resolve, 300));
  await canceled.click('[data-testid="converter-cancel"]');
  canceled.off("request", hold);
  await Promise.all(held.map((request) => request.continue()));
  await canceled.setRequestInterception(false);
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(await canceled.evaluate(() => window.engines), 0, "a canceled conversion goes on out of sight");
  assert.ok(Math.abs(await savedSeconds(canceled) - 0.25) < 0.002);
  assert.equal(await canceled.evaluate(() => window.engines), 1, "the count of engines does not work, so the check before it says nothing");
  await canceled.close();

  // The player gives up while the file is being converted: the engine has one job at a time.
  const beside = await freshPage(watchEngine);
  await choose(beside, wavPath);
  await convertible(beside, "the sound file cannot be converted");
  await beside.select('[data-testid="converter-target"]', "wav");
  await clearDownloads();
  await beside.evaluate(() => { window.holding = true; });
  await beside.click('[data-testid="converter-submit"]');
  await jobs(beside, 1);
  await beside.$eval(".converter-media-editor audio", (element) => element.dispatchEvent(new Event("error")));
  await beside.waitForSelector(".converter-preview-error", { timeout: 5_000 }).catch(() => assert.fail("a preview was started beside a running conversion"));
  await beside.evaluate(() => window.letGo());
  assert.ok(Math.abs(wavSeconds(await readFile(await waitForDownload())) - 0.25) < 0.002, "the conversion was spoiled by an error of the player");
  assert.equal(await beside.evaluate(() => window.jobs), 1, "a preview was started beside a running conversion");
  await beside.close();

  // Leaving by a link of the site keeps the document, so a job of the page that was left could run on.
  // This site's own links load a new document; the router is what a later link would use.
  const leave = (target) => target.evaluate(() => window.next.router.push("/zh"));
  // The Chinese page has this tool too, so it is marked as well: a file chosen there would go with that page.
  const comeBack = (target) => target.evaluate(() => {
    document.querySelector(".local-converter").dataset.left = "yes";
    window.next.router.push("/en");
  });
  async function leavePage(target) {
    await target.$eval(".local-converter", (element) => { element.dataset.left = "yes"; window.sameDocument = true; });
    await leave(target);
    await target.waitForFunction(() => !document.querySelector('.local-converter[data-left]'), { timeout: 30_000 });
    assert.equal(await target.evaluate(() => window.sameDocument), true, "a new document was loaded, so this check says nothing");
  }
  const left = await freshPage(watchEngine);
  await left.evaluate(() => { window.holding = true; });
  await choose(left, longAuPath);
  await jobs(left, 1);
  await leavePage(left);
  assert.equal(await left.evaluate(() => window.engines), 0, "the preview goes on after its page was left");
  await comeBack(left);
  await left.waitForSelector('.local-converter:not([data-left]) [data-testid="converter-input"]');
  await left.evaluate(() => window.letGo());
  await choose(left, auPath);
  await convertible(left, "a file cannot be converted after coming back to the page");
  assert.ok(Math.abs(await savedSeconds(left) - 0.25) < 0.002, "the job of the visit before is in this file");
  await left.evaluate(() => { window.holding = true; });
  const done = await left.evaluate(() => window.jobs);
  await clearDownloads();
  await left.click('[data-testid="converter-submit"]');
  await jobs(left, done + 1);
  await leavePage(left);
  assert.equal(await left.evaluate(() => window.engines), 0, "the conversion goes on after its page was left");
  await left.evaluate(() => window.letGo());
  await left.close();
  // A PDF needs no engine; here the reading of the files is held.
  const leftPdf = await freshPage(() => {
    const read = Blob.prototype.arrayBuffer;
    const open = new Promise((resolve) => { window.letGo = resolve; });
    Blob.prototype.arrayBuffer = async function () { window.reading = true; await open; return read.call(this); };
  });
  await (await leftPdf.$$('[role="tab"]'))[2].click();
  await (await leftPdf.$('[data-testid="converter-input"]')).uploadFile(pdfFirstPath, pdfSecondPath);
  await clearDownloads();
  await leftPdf.click('[data-testid="converter-submit"]');
  await leftPdf.waitForFunction(() => window.reading);
  await leavePage(leftPdf);
  await leftPdf.evaluate(() => window.letGo());
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.deepEqual(await readdir(downloads), [], "a file was saved by a page that was left");
  await leftPdf.close();
  console.log("PASS: a saved recording is whole and belongs to the file on the page");

  // The browser cannot play the file. The page's first message to the engine waits for the test, so the times are typed
  // before any length is known; sent on with a file that is not there, it leaves the length unknown for good. (Held as a
  // network request instead, the engine's file sometimes never arrived after it was let go.)
  async function unplayable(answer) {
    const other = await freshPage(() => {
      const send = Worker.prototype.postMessage;
      let first = true;
      Worker.prototype.postMessage = function (message, ...rest) {
        if (!first || message?.type !== "LOAD") return send.call(this, message, ...rest);
        first = false;
        window.startEngine = (changes) => send.call(this, { ...message, data: { ...message.data, ...changes } }, ...rest);
      };
    });
    await choose(other, auPath);
    await other.waitForFunction(() => Boolean(window.startEngine));
    const changes = answer === "engine" ? {} : { wasmURL: "/ffmpeg/not-there.wasm" };
    return { other, answer: () => other.evaluate((given) => window.startEngine(given), changes) };
  }
  const times = (target) => target.evaluate(() => ({
    start: document.querySelector('[data-testid="trim-start"]').value,
    end: document.querySelector('[data-testid="trim-end"]').value,
    shown: document.querySelector('[data-testid="media-duration"] strong').textContent,
    length: document.querySelector('[data-testid="media-duration"] small')?.textContent ?? "",
  }));

  const late = await unplayable("engine");
  await typeTime(late.other, "trim-start", "5");
  await typeTime(late.other, "trim-end", "9");
  const early = await times(late.other);
  assert.deepEqual([early.start, early.end], ["5", "9"], "a typed time was measured against a length that is not known yet");
  assert.equal(early.length, "", "a length is claimed before anything about the sound is known");
  await late.answer();
  await late.other.waitForFunction(
    () => Number(document.querySelector('[data-testid="media-duration"]').dataset.seconds) > 0.2,
    { timeout: 60_000 },
  );
  await convertible(late.other, "the file cannot be converted");
  const typed = await times(late.other);
  assert.deepEqual([typed.start, typed.end], ["5", "9"], "the preview that came later replaced a typed time");
  await refused(late.other, "before the end of the file", "a start beyond the end of the file was sent to the conversion");
  await typeTime(late.other, "trim-start", "7");
  assert.equal((await times(late.other)).start, "7", "a typed time was changed without a word");
  await refused(late.other, "before the end of the file", "a start beyond the known end was sent to the conversion");
  await typeTime(late.other, "trim-start", "0.05");
  assert.doesNotMatch(await late.other.$eval(".converter-actions", (element) => element.textContent), /before the end/, "the page still says the time is wrong after it was corrected");
  await typeTime(late.other, "trim-end", "1e");
  await refused(late.other, "in seconds", "a time that is no number was taken for the end of the file");
  await typeTime(late.other, "trim-end", "9");
  const corrected = await savedSeconds(late.other);
  assert.ok(Math.abs(corrected - 0.2) < 0.002, `asked for everything after 0.05 s, got ${corrected} of 0.25 s`);
  await late.other.close();

  const { other: unknown, answer } = await unplayable("error");
  await answer();
  await unknown.waitForSelector(".converter-preview-error");
  await typeTime(unknown, "trim-start", "0.05");
  await typeTime(unknown, "trim-end", "");
  assert.deepEqual(await times(unknown), { start: "0.05", end: "", shown: "0:00.05 — end of the file", length: "" });
  assert.equal(await unknown.$$eval(".converter-media-timeline input", (handles) => handles.every((handle) => handle.disabled)), true);
  assert.doesNotMatch(await unknown.$eval(".local-converter", (element) => element.textContent), /Drag either handle/, "the page tells people to drag handles that are switched off");
  const fromTypedStart = await savedSeconds(unknown);
  assert.ok(Math.abs(fromTypedStart - 0.2) < 0.002, `asked for everything after 0.05 s, got ${fromTypedStart} of 0.25 s`);
  await typeTime(unknown, "trim-end", "0.15");
  assert.deepEqual(await times(unknown), { start: "0.05", end: "0.15", shown: "0:00.05 — 0:00.15", length: "" });
  const typedRange = await savedSeconds(unknown);
  assert.ok(Math.abs(typedRange - 0.1) < 0.002, `asked for 0.1 s, got ${typedRange} s`);
  await typeTime(unknown, "trim-start", "5");
  await typeTime(unknown, "trim-end", "");
  for (const format of ["wav", "mp3", "m4a"]) {
    await unknown.select('[data-testid="converter-target"]', format);
    await refused(unknown, "before the end of the file", `a start beyond the end gave an empty ${format.toUpperCase()} file`);
    await typeTime(unknown, "trim-start", "5");
  }
  await unknown.close();
  console.log("PASS: typed times hold without a playable preview");

  // The advice is about what is still selected. The large file has no contents on disk and is never read.
  await (await page.$$('[role="tab"]'))[1].click();
  const largePath = join(temporary, "large.png");
  await writeFile(largePath, "");
  await truncate(largePath, 501 * 1024 ** 2);
  await (await page.$('[data-testid="converter-input"]')).uploadFile(pngOne, largePath);
  assert.match(await page.$eval(".converter-advisory", (element) => element.textContent || ""), /500 MB/);
  await (await page.$$(".converter-files button"))[1].click();
  await page.waitForFunction(() => document.querySelectorAll(".converter-files button").length === 1);
  assert.equal(await page.$(".converter-advisory"), null, "the page warns about a file that is not selected any more");
  await (await page.$$('[role="tab"]'))[3].click();
  const damagedPath = join(temporary, "damaged.png");
  await writeFile(damagedPath, "not a picture");
  await (await page.$('[data-testid="converter-input"]')).uploadFile(damagedPath);
  await page.waitForFunction(() => /not supported/.test(document.querySelector(".converter-actions").textContent));
  await page.click(".converter-files button");
  await page.waitForFunction(() => !document.querySelector(".converter-files"));
  assert.doesNotMatch(await page.$eval(".converter-actions", (element) => element.textContent), /not supported/, "the page still complains about a file that was removed");
  console.log("PASS: advice and complaints follow the selection");

  assert.deepEqual(uploadRequests, [], "converter made a non-read network request");
  assert.deepEqual(clientErrors, []);

  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(window, "createImageBitmap", { value: undefined, configurable: true });
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(`${origin}/zh`, { waitUntil: "networkidle2", timeout: 30_000 });
  assert.match(await page.$eval(".converter-device-card", (element) => element.textContent || ""), /文件不会上传/);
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
