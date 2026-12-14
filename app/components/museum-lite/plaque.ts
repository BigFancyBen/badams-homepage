/**
 * A brass plaque's text mask, drawn here from the exhibit's title: the title in Cinzel semibold, an
 * ornament rule and an inset double rule, white on black. The plate shader derives the engraving
 * from it. The same layout as museum/scripts/signage.gd `render_plaque_masks`, on a 2D canvas, so a
 * title changed on the homepage is on its plaque with nothing to bake.
 *
 * The face is /museum-lite/cinzel-600.woff: the 600 instance of museum/assets/fonts/Cinzel (OFL, see
 * Cinzel-OFL.txt there), Latin only. Made with fontTools:
 *   python -m fontTools varLib.instancer Cinzel-VariableFont_wght.ttf wght=600 -o cinzel-600.ttf
 *   python -m fontTools subset cinzel-600.ttf --unicodes="U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026" --layout-features="kern,liga" --flavor=woff
 */

/* signage.gd: MW, MH, TITLE_W, TITLE_H */
const MW = 1536;
const MH = 634;
const TITLE_W = 1200;
const TITLE_H = 340;
/** The mask is drawn at this width: the engraving is read through a soft threshold, so it holds up. */
const OUT_W = 1024;
const FAMILY = "Museum Cinzel";

let face: Promise<string> | null = null;

/** The plaques' font family once it has loaded, or a serif if it cannot. */
function family(): Promise<string> {
  face ??= (async () => {
    try {
      const f = new FontFace(FAMILY, "url(/museum-lite/cinzel-600.woff)", { weight: "600" });
      await f.load();
      document.fonts.add(f);
      return `"${FAMILY}"`;
    } catch {
      return "Georgia, serif";
    }
  })();
  return face;
}

export async function plaqueMask(title: string): Promise<HTMLCanvasElement> {
  const fam = await family();
  const canvas = document.createElement("canvas");
  canvas.width = OUT_W;
  canvas.height = Math.round((OUT_W * MH) / MW);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(OUT_W / MW, canvas.height / MH);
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
  const layout = (size: number) => {
    ctx.font = `600 ${size}px ${fam}`;
    ctx.letterSpacing = "3px";
    const m = ctx.measureText("Hg");
    const ascent = m.fontBoundingBoxAscent;
    const lineH = ascent + m.fontBoundingBoxDescent;
    const lines: string[] = [];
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
  const diamond = (cx: number, r: number) => {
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
  return canvas;
}
