/**
 * Site configuration
 * Centralized site metadata and URLs
 */

export const siteConfig = {
  name: "Akiwayne — Engineering Notes",
  title: "Akiwayne | Backend & AI Engineering",
  description:
    "Notes on Go backends, Python engineering, and model inference. Implementations, reproducible experiments, and the decisions behind them.",
  // Public canonical origin (Cloudflare Workers). No trailing slash.
  // Keep in sync with scripts/generate-articles-data.mjs.
  // NEXT_PUBLIC_SITE_URL overrides this. Vercel deploys should leave it unset
  // so metadata stays on this origin.
  url: (
    process.env.NEXT_PUBLIC_SITE_URL || "https://high-end-portfolio.1229773363.workers.dev"
  ).replace(
    /\/+$/,
    ""
  ),
  author: {
    name: "Akiwayne",
    email: "akiwayne24@gmail.com",
    github: "https://github.com/Planckbaka",
    linkedin: "https://www.linkedin.com/in/zhang-weihuang-78753b382/",
    twitter: "@akiwayne",
  },
  ogImage: "/og-image.png",
  links: {
    github: "https://github.com/Planckbaka",
    linkedin: "https://www.linkedin.com/in/zhang-weihuang-78753b382/",
  },
} as const;

export type SiteConfig = typeof siteConfig;
