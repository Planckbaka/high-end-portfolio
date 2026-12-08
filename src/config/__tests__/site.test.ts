describe("siteConfig url", () => {
  const ORIGINAL = process.env.NEXT_PUBLIC_SITE_URL;

  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = ORIGINAL;
    jest.resetModules();
  });

  async function loadUrl(): Promise<string> {
    jest.resetModules();
    const { siteConfig } = await import("../site");
    return siteConfig.url;
  }

  it("defaults to the Vercel production origin with no trailing slash", async () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    await expect(loadUrl()).resolves.toBe("https://high-end-portfolio.1229773363.workers.dev");
  });

  it("strips a trailing slash from NEXT_PUBLIC_SITE_URL", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://high-end-portfolio.1229773363.workers.dev/";
    await expect(loadUrl()).resolves.toBe("https://high-end-portfolio.1229773363.workers.dev");
  });
});
