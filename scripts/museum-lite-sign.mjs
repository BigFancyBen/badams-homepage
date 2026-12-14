#!/usr/bin/env node
/**
 * Bakes the neon script /museum-lite's signs are drawn from, into public/museum-lite/:
 *
 *   sign-sdf.webp   the script's signed-distance texture, from museum/textures/sign_text_sdf.png at half size.
 *   sign-id.png     which letter each column of the script belongs to (copied).
 *
 * The exhibits' plaques are not baked: the browser draws each from its title (museum-lite/plaque.ts).
 * Run it after the Godot project's sign textures change:
 *   node scripts/museum-lite-sign.mjs
 */
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "public", "museum-lite");
await mkdir(out, { recursive: true });

const sdf = path.join(out, "sign-sdf.webp");
await sharp(path.join(root, "museum", "textures", "sign_text_sdf.png")).resize({ width: 1024, kernel: "lanczos3" }).greyscale().webp({ quality: 98, effort: 6 }).toFile(sdf);
await copyFile(path.join(root, "museum", "textures", "sign_text_id.png"), path.join(out, "sign-id.png"));
console.log(`sign-sdf.webp: ${(await stat(sdf)).size} bytes, sign-id.png: ${(await stat(path.join(out, "sign-id.png"))).size} bytes`);
