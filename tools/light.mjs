// Measures the bounced light in the stadium and writes public/static/sets/light.gz.
// Start `bun dev` first. The script needs Playwright with Chromium.
// node tools/light.mjs [url]
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";

const browser = await chromium.launch({
  channel: "chromium",
  args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu"] : ["--enable-gpu"],
});
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on("console", (m) => m.type() === "info" && m.text().startsWith("bounce") && console.log(m.text()));
page.on("pageerror", (e) => console.error(e.message));
let text = "";
// The first request for the bake code can make the dev server reload the page. Try again.
for (let i = 0; i < 3 && !text; i++) {
  await page.goto((process.argv[2] ?? "http://localhost:3000") + "/play");
  await page.waitForSelector(".is-ready", { timeout: 60000 });
  await page.waitForTimeout(3000);
  text = await page.evaluate(async () => {
    const { bake, renderer } = window.__stage;
    const data = await bake();
    if (renderer.getContext().isContextLost()) return "";
    const bytes = new Uint8Array(data.buffer);
    let out = "";
    for (let i = 0; i < bytes.length; i += 8190)
      out += btoa(String.fromCharCode(...bytes.subarray(i, i + 8190)));
    return out;
  });
}
await browser.close();
if (!text) throw new Error("The page lost its WebGL context");
const file = new URL("../public/static/sets/light.gz", import.meta.url);
const packed = gzipSync(Buffer.from(text, "base64"), { level: 9 });
writeFileSync(file, packed);
console.log(`light.gz ${(packed.length / 1024).toFixed(0)} kB`);
