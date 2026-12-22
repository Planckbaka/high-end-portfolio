import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    ignores: ["src/**/__tests__/**", "src/**/*.test.{js,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "framer-motion", message: "Motion is CSS-only in this repo." },
            { name: "lenis", message: "Scrolling is native in this repo." },
            { name: "@studio-freight/lenis", message: "Scrolling is native in this repo." },
            { name: "@studio-freight/react-lenis", message: "Scrolling is native in this repo." },
            { name: "locomotive-scroll", message: "Scrolling is native in this repo." },
            { name: "fs", message: "The Workers runtime cannot read the filesystem." },
            { name: "node:fs", message: "The Workers runtime cannot read the filesystem." },
            { name: "fs/promises", message: "The Workers runtime cannot read the filesystem." },
            { name: "node:fs/promises", message: "The Workers runtime cannot read the filesystem." },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Build artifacts
    ".open-next/**",
    ".wrangler/**",
    "coverage/**",
    "labs/.venv/**",
    ".omc/**",
  ]),
]);

export default eslintConfig;
