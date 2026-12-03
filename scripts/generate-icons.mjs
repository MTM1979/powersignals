import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "extension", "icons");

const SIZES = [16, 32, 48, 128];
const MINT = [94, 234, 212];
const GOLD = [251, 191, 36];
const INK = [7, 16, 31];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let k = 0; k < 8; k += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(size, pixels) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function insideRoundedRect(px, py, left, top, right, bottom, radius) {
  const cx = Math.min(Math.max(px, left + radius), right - radius);
  const cy = Math.min(Math.max(py, top + radius), bottom - radius);
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= radius * radius;
}

function insideBar(x, y, size) {
  const bars = [
    { x: 0.2, width: 0.14, height: 0.3 },
    { x: 0.43, width: 0.14, height: 0.44 },
    { x: 0.66, width: 0.14, height: 0.58 },
  ];
  const bottom = 0.76 * size;

  return bars.some((bar) => {
    const left = bar.x * size;
    const right = (bar.x + bar.width) * size;
    const top = bottom - bar.height * size;
    const radius = Math.min(size * 0.018, (right - left) / 2);
    return insideRoundedRect(x, y, left, top, right, bottom, radius);
  });
}

function draw(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = size * 0.23;
  const samples = 4; // 4x4 supersampling

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let coverage = 0;
      let red = 0;
      let green = 0;
      let blue = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;

          if (!insideRoundedRect(px, py, 0, 0, size, size, radius)) continue;

          coverage += 1;

          if (insideBar(px, py, size)) {
            red += INK[0];
            green += INK[1];
            blue += INK[2];
          } else {
            const mix = Math.min(1, Math.max(0, (px / size) * 0.65 + (py / size) * 0.35));
            red += MINT[0] + (GOLD[0] - MINT[0]) * mix;
            green += MINT[1] + (GOLD[1] - MINT[1]) * mix;
            blue += MINT[2] + (GOLD[2] - MINT[2]) * mix;
          }
        }
      }

      const total = samples * samples;
      const index = (y * size + x) * 4;
      const alpha = Math.round((coverage / total) * 255);

      if (alpha === 0) continue;

      pixels[index] = Math.round(red / coverage);
      pixels[index + 1] = Math.round(green / coverage);
      pixels[index + 2] = Math.round(blue / coverage);
      pixels[index + 3] = alpha;
    }
  }

  return pixels;
}

mkdirSync(output, { recursive: true });

for (const size of SIZES) {
  const file = join(output, `icon${size}.png`);
  writeFileSync(file, encodePng(size, draw(size)));
  console.log(`wrote ${file}`);
}
