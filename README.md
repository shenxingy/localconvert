# LocalConvert

Everyday file conversion that runs entirely in your browser tab.

Images, PDFs, and the sound of recordings and videos, converted on your own
device. There is no upload endpoint in this codebase, no account wall, and no
download button that turns out to be an advertisement. On a touch screen you
choose *Save file* when the result is ready; other browsers usually download it
by themselves. A copy you save stays on your device until you delete it.

**Live at [convert.alexshen.dev](https://convert.alexshen.dev)**

- [What it does](#what-it-does)
- [Why local](#why-local)
- [Development](#development)
- [Tests](#tests)
- [Licence](#licence)

## What it does

| Kind | Operations |
|---|---|
| Images | resize, rotate, crop, quality compression, format conversion |
| PDF | merge, arrange and delete pages, rotate selected pages, images to PDF |
| Audio and video | extract or trim the audio of a recording or video that FFmpeg can read (MP4, MOV, MKV, AVI, WebM, M4A, WAV, FLAC, OGG, AAC, MP3); saved as MP3, WAV or M4A |

Media work runs FFmpeg compiled to WebAssembly. PDFs go through `pdf-lib`.
Images use the browser's own canvas and need no library at all.

## Why local

The usual free converter uploads your file to somebody's server, keeps it for
an unstated period, and pays for itself with advertising placed where the
download button should be. For a scanned passport or a contract that is a bad
trade, and for a holiday video it is a slow one.

Doing the work in the tab removes the server from the picture. It costs some
speed on very large media, and it costs the ability to run on a phone with very
little memory. In exchange the file never leaves the device, which is the whole
point.

## Development

```bash
npm install
npm run dev        # http://localhost:3000, redirects to /en or /zh
npm run verify     # lint, types, unit tests, build, browser tests
```

`npm run prepare:ffmpeg` copies the pinned FFmpeg core out of `node_modules`
into the gitignored `public/ffmpeg/`. It runs automatically before a build.
That core is 32 MB, it is served with a one-year immutable cache header, and it
is loaded when a visitor converts audio or video, or chooses a file the browser
cannot play by itself and the page prepares a preview.

The interface is English and Chinese. Both come from
`src/features/file-converter/copy.ts`; there is no i18n framework, because one
routing rule and one copy table did not justify the dependency. `/` redirects
to the visitor's preferred locale through `src/middleware.ts`.

### A pinned linter

`package.json` holds `eslint-plugin-react-hooks` at 7.0.1 and says why. 7.1.x
enforces `set-state-in-effect`, which flags the image preview's invalidation.
The finding is real; the rewrite it asks for touches two invalidation paths and
belongs in a change about the preview rather than one about packaging.

## Tests

```bash
npm test              # pure conversion logic, no browser
npm run test:browser  # the real thing, in Chrome
```

The browser tests are the ones that matter. They drive a production build in
headless Chrome with a small set of made-up files, not every combination of
input and output, and check the results: a resized image is actually the
requested size, a merged PDF has the right pages in the right order, a trimmed
WAV is the requested length, and a file is offered only while the page shows the
settings it was made with. They also assert that the page sends no request other
than GET and HEAD while it converts, so no file is posted anywhere.

## Licence

Code is MIT — see [LICENSE](LICENSE). The FFmpeg core the site serves is
GPL-2.0-or-later and is not vendored here; see [NOTICE](NOTICE).
