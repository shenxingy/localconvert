import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    // The ffmpeg core is copied in from node_modules at build time; it is
    // vendor output, not source, and linting 32 MB of it is pure cost.
    "public/ffmpeg/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
