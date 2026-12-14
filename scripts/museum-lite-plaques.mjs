#!/usr/bin/env node
/**
 * Bakes what /museum-lite's signs are drawn from, into public/museum-lite/:
 *
 *   plaques/<exhibit id>.webp  each brass plaque's text mask (the title in Cinzel semibold, an
 *                              ornament rule and an inset double rule), white on black. The same
 *                              layout as museum/scripts/signage.gd `render_plaque_masks`, drawn
 *                              here on a 2D canvas in a headless browser (Playwright) instead of
 *                              in Godot. The plate shader derives the engraving from it.
 *   sign-sdf.webp              the neon script's signed-distance texture, from
 *                              museum/textures/sign_text_sdf.png at half size.
 *   sign-id.png                which letter each column of the script belongs to (copied).
 *
 * Run it after changing an exhibit's title in museum/exhibits.json:
 *   node scripts/museum-lite-plaques.mjs
 */
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public", "museum-lite");
const exhibits = JSON.parse(await readFile(path.join(root, "museum", "exhibits.json"), "utf8"));
const font = await readFile(path.join(root, "museum", "assets", "fonts", "Cinzel-VariableFont_wght.ttf"));

/* signage.gd: MW, MH, TITLE_W, TITLE_H */
const MW = 1536;
const MH = 634;
/** The masks ship at this width: the engraving is read through a soft threshold, so it holds up. */
const OUT_W = 1024;

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<canvas></canvas>");
const pngs = await page.evaluate(
  async ({ fontB64, titles, MW, MH }) => {
    const bytes = Uint8Array.from(atob(fontB64), (c) => c.charCodeAt(0));
    const face = new FontFace("Cinzel", bytes.buffer, { weight: "400 900" });
    await face.load();
    document.fonts.add(face);
    const TITLE_W = 1200;
    const TITLE_H = 340;
    const canvas = document.querySelector("canvas");
    canvas.width = MW;
    canvas.height = MH;
    const ctx = canvas.getContext("2d");
    const results = [];
    for (const title of titles) {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, MW, MH);
      ctx.fillStyle = "#fff";
      /* inset double rule */
      for (const inset of [30, 44]) {
        const th = inset < 40 ? 5 : 2.5;
        ctx.fillRect(inset, inset, MW - 2 * inset, th);
        ctx.fillRect(inset, MH - inset - th, MW - 2 * inset, th);
        ctx.fillRect(inset, inset, th, MH - 2 * inset);
        ctx.fillRect(MW - inset - th, inset, th, MH - 2 * inset);
      }
      /* the title, one or two lines, as large as fits */
      const layout = (size) => {
        ctx.font = `600 ${size}px Cinzel`;
        ctx.letterSpacing = "3px";
        const m = ctx.measureText("Hg");
        const ascent = m.fontBoundingBoxAscent;
        const lineH = ascent + m.fontBoundingBoxDescent;
        const lines = [];
        let line = "";
        for (const word of title.split(/\s+/)) {
          const next = line ? `${line} ${word}` : word;
          if (line && ctx.measureText(next).width > TITLE_W) {
            lines.push(line);
            line = word;
          } else {
            line = next;
          }
        }
        if (line) lines.push(line);
        const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
        return { lines, width, height: lines.length * lineH, ascent, lineH };
      };
      let fit = layout(52);
      for (let s = 176; s >= 52; s -= 4) {
        const l = layout(s);
        if (l.height <= TITLE_H && l.width <= TITLE_W + 1) {
          fit = l;
          break;
        }
      }
      const gap = 64;
      const top = (MH - (fit.height + gap + 4)) / 2;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      /* letter-spacing trails each glyph, so the visual centre sits 1.5 px left of the box's */
      fit.lines.forEach((l, k) => ctx.fillText(l, MW / 2 + 1.5, top + k * fit.lineH + fit.ascent));
      /* the ornament rule beneath */
      const ry = top + fit.height + gap;
      ctx.fillRect(300, ry - 2, MW - 600, 4);
      const diamond = (cx, r) => {
        const h = (r * 1.4) / Math.SQRT2;
        ctx.beginPath();
        ctx.moveTo(cx, ry - h);
        ctx.lineTo(cx + h, ry);
        ctx.lineTo(cx, ry + h);
        ctx.lineTo(cx - h, ry);
        ctx.closePath();
        ctx.fill();
      };
      for (const dx of [-455, 455]) diamond(MW / 2 + dx, 8);
      for (const dx of [-380, 380]) diamond(MW / 2 + dx, 5);
      diamond(MW / 2, 20);
      results.push(canvas.toDataURL("image/png").split(",")[1]);
    }
    return results;
  },
  { fontB64: font.toString("base64"), titles: exhibits.map((x) => String(x.title ?? "")), MW, MH },
);
await browser.close();

await mkdir(path.join(out, "plaques"), { recursive: true });
let total = 0;
for (let i = 0; i < exhibits.length; i++) {
  const file = path.join(out, "plaques", `${exhibits[i].id}.webp`);
  await sharp(Buffer.from(pngs[i], "base64"))
    .resize({ width: OUT_W, kernel: "lanczos3" })
    .greyscale()
    .webp({ quality: 82, effort: 6, smartSubsample: true })
    .toFile(file);
  total += (await stat(file)).size;
}
console.log(`plaques: ${exhibits.length} masks, ${total} bytes`);

const sdf = path.join(out, "sign-sdf.webp");
await sharp(path.join(root, "museum", "textures", "sign_text_sdf.png")).resize({ width: 1024, kernel: "lanczos3" }).greyscale().webp({ quality: 98, effort: 6 }).toFile(sdf);
await copyFile(path.join(root, "museum", "textures", "sign_text_id.png"), path.join(out, "sign-id.png"));
console.log(`sign-sdf.webp: ${(await stat(sdf)).size} bytes, sign-id.png: ${(await stat(path.join(out, "sign-id.png"))).size} bytes`);
