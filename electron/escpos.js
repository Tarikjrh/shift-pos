// ----------------------------------------------------------------------

/**
 * ESC/POS byte building for thermal receipt printers. Pure (unit-tested in escpos.test.js).
 *
 * Receipts are printed as a raster image (GS v 0), rendered from the same HTML as the
 * driver path, so logos, Arabic text and layout stay identical whatever the printer's
 * code pages are.
 */

const ESC = 0x1b;
const GS = 0x1d;

/** Printable dots across the paper at 203 dpi (80 mm paper prints 72 mm, 58 mm prints 48 mm). */
export const PRINT_DOTS = { 80: 576, 58: 384 };

/** Printable width in mm, matching the receipt HTML (src/sections/pos/receipt-html.js). */
export const PRINT_MM = { 80: 72, 58: 48 };

/** Joins byte arrays: Uint8Arrays, arrays of numbers, or arrays of those. */
export function concatBytes(...parts) {
  const arrays = [];
  const add = (p) => {
    if (p instanceof Uint8Array) arrays.push(p);
    else if (Array.isArray(p) && p.every((b) => typeof b === 'number')) {
      arrays.push(Uint8Array.from(p));
    } else if (Array.isArray(p)) p.forEach(add);
  };
  parts.forEach(add);
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let offset = 0;
  arrays.forEach((a) => {
    out.set(a, offset);
    offset += a.length;
  });
  return out;
}

/** ESC @: reset the printer to its defaults. */
export const initialize = () => Uint8Array.of(ESC, 0x40);

/** ESC d n: feed n lines. */
export function feedLines(n = 4) {
  return Uint8Array.of(ESC, 0x64, Math.max(0, Math.min(255, Math.round(n))));
}

/** GS V 66 0: feed to the cutter and cut (partial cut leaves a hinge, full cut doesn't). */
export function cut({ partial = true } = {}) {
  return Uint8Array.of(GS, 0x56, partial ? 66 : 65, 0);
}

/**
 * ESC p m t1 t2: pulse the cash drawer connector.
 * pin 2 → m = 0, pin 5 → m = 1. Times are sent in 2 ms units (max 510 ms).
 */
export function drawerKick({ pin = 2, onMs = 50, offMs = 500 } = {}) {
  const units = (ms) => Math.max(1, Math.min(255, Math.round(ms / 2)));
  return Uint8Array.of(ESC, 0x70, pin === 5 ? 1 : 0, units(onMs), units(offMs));
}

/**
 * Turns an RGBA / BGRA bitmap into 1-bit rows (1 = black dot), packed 8 dots per byte,
 * most significant bit first. Transparent pixels are white.
 * Returns { data, widthBytes, height }.
 */
export function toMonochrome(pixels, width, height, { threshold = 160, order = 'bgra' } = {}) {
  const widthBytes = Math.ceil(width / 8);
  const data = new Uint8Array(widthBytes * height);
  const [ri, gi, bi] = order === 'rgba' ? [0, 1, 2] : [2, 1, 0];

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const alpha = pixels[i + 3] / 255;
      // blend over white, then perceived brightness
      const lum =
        (0.299 * pixels[i + ri] + 0.587 * pixels[i + gi] + 0.114 * pixels[i + bi]) * alpha +
        255 * (1 - alpha);
      if (lum < threshold) {
        // eslint-disable-next-line no-bitwise
        data[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return { data, widthBytes, height };
}

/** Drops blank rows at the bottom (the rendered page is often taller than the receipt). */
export function trimBlankRows({ data, widthBytes, height }) {
  let last = height;
  while (last > 0) {
    const row = data.subarray((last - 1) * widthBytes, last * widthBytes);
    if (row.some((b) => b !== 0)) break;
    last -= 1;
  }
  return { data: data.subarray(0, last * widthBytes), widthBytes, height: last };
}

/**
 * GS v 0: print a raster image, in bands so small printer buffers don't overflow.
 */
export function rasterImage({ data, widthBytes, height }, { bandHeight = 128 } = {}) {
  const parts = [];
  for (let top = 0; top < height; top += bandHeight) {
    const rows = Math.min(bandHeight, height - top);
    parts.push(
      Uint8Array.of(
        GS,
        0x76,
        0x30,
        0,
        // eslint-disable-next-line no-bitwise
        widthBytes & 0xff,
        // eslint-disable-next-line no-bitwise
        (widthBytes >> 8) & 0xff,
        // eslint-disable-next-line no-bitwise
        rows & 0xff,
        // eslint-disable-next-line no-bitwise
        (rows >> 8) & 0xff
      ),
      data.subarray(top * widthBytes, (top + rows) * widthBytes)
    );
  }
  return concatBytes(parts);
}

/** A whole receipt: reset, image, feed, cut, and the drawer pulse when asked. */
export function receiptJob(image, { drawer = null, cutPaper = true } = {}) {
  return concatBytes(
    initialize(),
    rasterImage(trimBlankRows(image)),
    feedLines(4),
    cutPaper ? cut() : [],
    drawer ? drawerKick(drawer) : []
  );
}

/** Just the drawer pulse (initialize first so a half-received job can't swallow it). */
export function drawerJob({ pin = 2 } = {}) {
  return concatBytes(initialize(), drawerKick({ pin }));
}
