// Makes the surface maps /museum-lite loads, from the scans the Godot scene uses
// (museum/assets/textures/, CC0, see museum/ASSETS.md), as WebP in public/museum-lite/. Colour maps
// keep their size where the surface fills the view (floor, walls) and shrink where it is trim.
// Roughness is only ever seen as the shape of a highlight, so it is small and grey; sets whose
// roughness or normal map is nearly flat (wall, wood, deck roughness; wood normal) get a constant in
// materials.ts instead. Normal maps load on the desktop tier only. Run from the repo root: node scripts/museum-lite-textures.mjs
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const OUT = "public/museum-lite";
const SRC = "museum/assets/textures";
await mkdir(OUT, { recursive: true });
// [set, map, output name, size]
const jobs = [
  ["floor", "albedo", "floor", 1024],
  ["floor", "roughness", "floor-rough", 512],
  ["floor", "normal", "floor-normal", 512],
  ["wall", "albedo", "wall", 1024],
  ["wall", "normal", "wall-normal", 512],
  ["wood_dark", "albedo", "wood", 512],
  ["brass", "albedo", "brass", 256],
  ["brass", "roughness", "brass-rough", 256],
  ["velvet", "albedo", "velvet", 256],
  ["steel_black", "albedo", "steel", 256],
  ["steel_black", "roughness", "steel-rough", 256],
  ["stage_deck", "albedo", "deck", 512],
  ["stage_deck", "normal", "deck-normal", 512],
];
let total = 0;
for (const [set, map, name, size] of jobs) {
  let img = sharp(`${SRC}/${set}/${map}.jpg`).resize(size, size);
  const grey = map === "roughness";
  if (grey) img = img.greyscale();
  const info = await img.webp({ quality: grey ? 60 : map === "normal" ? 72 : 78, smartSubsample: map === "normal" }).toFile(`${OUT}/${name}.webp`);
  total += info.size;
  console.log(`${name}.webp: ${info.size} bytes`);
}
console.log(`total: ${total} bytes`);
