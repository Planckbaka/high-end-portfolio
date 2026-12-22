# CLAUDE.md

Cloudflare Workers cannot read the filesystem at runtime. After editing Markdown or lab includes, run `npm run generate:articles`. Do not hand-edit `src/lib/articles-index.json` or `src/lib/articles-content/`.

Use `npm run build:cf` for the Worker build.

Do not invent metrics, send real contact messages, or treat a Next.js production build as an edge-runtime deploy.
