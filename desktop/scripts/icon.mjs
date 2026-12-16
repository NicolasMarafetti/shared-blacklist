// Fabrique les icônes de l'application à partir de build/icon.svg :
// build/icon.ico (exécutable, installeur), build/icon.png (256 px), src/renderer/assets/tray.png.
// Les fichiers produits sont versionnés : le build n'a pas besoin de ce script.
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(path.join(root, "build", "icon.svg"));

const png = (size) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();

// ICO avec des images PNG (Windows Vista et plus récents).
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2);
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.data)]);
}

const sizes = [16, 24, 32, 48, 64, 128, 256];
writeFileSync(path.join(root, "build", "icon.ico"), ico(sizes.map((size) => ({ size, data: png(size) }))));
writeFileSync(path.join(root, "build", "icon.png"), png(256));
mkdirSync(path.join(root, "src", "renderer", "assets"), { recursive: true });
writeFileSync(path.join(root, "src", "renderer", "assets", "tray.png"), png(32));
writeFileSync(path.join(root, "src", "renderer", "assets", "emblem.png"), png(128));
console.log("icônes écrites");
