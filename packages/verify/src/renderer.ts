import { chromium, type Browser } from "playwright";

export type Viewport = { width: number; height: number };
export type CaptureSource = { html: string } | { url: string };
export type CaptureOptions = { viewport: Viewport; scale: 1 | 2 };

/** Run work inside one browser lifetime. The browser always closes. */
export async function withBrowser<T>(fn: (browser: Browser) => Promise<T>): Promise<T> {
  const browser = await chromium.launch();
  try {
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

/**
 * Capture the source at the exact spec viewport and scale.
 * Ready means usable: network idle plus document fonts settled.
 */
export async function capture(
  source: CaptureSource,
  options: CaptureOptions
): Promise<{ buffer: Buffer; width: number; height: number }> {
  return withBrowser(async (browser) => {
    const context = await browser.newContext({
      viewport: options.viewport,
      deviceScaleFactor: options.scale
    });
    const page = await context.newPage();
    try {
      if ("html" in source) {
        await page.setContent(source.html, { waitUntil: "networkidle" });
      } else {
        await page.goto(source.url, { waitUntil: "networkidle" });
      }
      await page.evaluate(() => document.fonts.ready);
      const buffer = await page.screenshot({ type: "png" });
      return { buffer, width: options.viewport.width, height: options.viewport.height };
    } finally {
      await context.close();
    }
  });
}
