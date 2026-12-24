import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    ignoreIssue: [
      {
        // Next.js 16.5 stops the build on @ffmpeg/ffmpeg's optional classWorkerURL, which this site never passes.
        // Remove with @ffmpeg/ffmpeg 0.13 (ffmpegwasm/ffmpeg.wasm#994) or once vercel/next.js#98489 is released.
        path: "**/node_modules/@ffmpeg/ffmpeg/dist/esm/classes.js",
        title: /^Module not found: Can't resolve \(<dynamic> \| 'undefined'\)$/,
      },
    ],
  },
  async headers() {
    return [
      {
        // The ffmpeg core is a 32 MB wasm blob with the version in its
        // contents, not its name, and `prepare:ffmpeg` copies a pinned one in
        // at build time. It never changes for a given deployment, so the only
        // sensible cache policy is the longest one; the site this came from
        // served it with max-age=0 and paid for the whole download on every
        // visit.
        source: "/ffmpeg/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
