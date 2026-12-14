// Makes the three surface maps /museum-lite loads, from the scans the Godot scene uses
// (museum/assets/textures/, CC0, see museum/ASSETS.md): the marble floor's colour (1K) and roughness
// (512, it is only ever seen as the shape of a highlight) and the plaster wall's colour (1K), as WebP. Run from the repo root: node scripts/museum-lite-textures.mjs
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const OUT = "public/museum-lite";
await mkdir(OUT, { recursive: true });
const jobs = [
  ["museum/assets/textures/floor/albedo.jpg", "floor.webp", false, 1024],
  ["museum/assets/textures/floor/roughness.jpg", "floor-rough.webp", true, 512],
  ["museum/assets/textures/wall/albedo.jpg", "wall.webp", false, 1024],
];
for (const [src, name, grey, size] of jobs) {
  let img = sharp(src).resize(size, size);
  if (grey) img = img.greyscale();
  const info = await img.webp({ quality: grey ? 60 : 78 }).toFile(`${OUT}/${name}`);
  console.log(`${name}: ${info.size} bytes`);
}
