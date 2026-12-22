# high-end-portfolio

Cloudflare Workers cannot read the filesystem at runtime. Article HTML is generated into `src/lib/articles-index.json` and `src/lib/articles-content/`. After editing Markdown or lab includes, run `npm run generate:articles`. Do not hand-edit those generated files.

Use `npm run build:cf` for the Worker build. `npm run build` is the Next.js build only.

Public article categories are Go, Python, LLM, Systems, and Interface. `excerpt` is required. Drafts stay out of the public graph.

Visual review, employment claims, and live email delivery are not covered by CI. Do not invent metrics, send real contact messages, or treat a Next.js production build as an edge-runtime deploy.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
