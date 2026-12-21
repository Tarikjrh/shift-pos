import { it, expect, describe } from 'vitest';

import {
  cut,
  drawerJob,
  feedLines,
  receiptJob,
  drawerKick,
  concatBytes,
  rasterImage,
  toMonochrome,
  trimBlankRows,
} from './escpos';

const hex = (bytes) => Buffer.from(bytes).toString('hex');

/** A BGRA bitmap from rows of '#' (black) and '.' (white). */
function bitmap(rows) {
  const width = rows[0].length;
  const pixels = new Uint8Array(width * rows.length * 4);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const v = ch === '#' ? 0 : 255;
      pixels.set([v, v, v, 255], (y * width + x) * 4);
    })
  );
  return { pixels, width, height: rows.length };
}

describe('drawer kick', () => {
  it('pulses pin 2 by default (ESC p 0 25 250)', () => {
    expect(hex(drawerKick())).toBe('1b700019fa');
  });

  it('uses m = 1 for pin 5 and clamps the times', () => {
    expect(hex(drawerKick({ pin: 5, onMs: 0, offMs: 5000 }))).toBe('1b700101ff');
  });

  it('a drawer job resets the printer first', () => {
    expect(hex(drawerJob({ pin: 2 }))).toBe('1b401b700019fa');
  });
});

describe('paper commands', () => {
  it('feeds and cuts', () => {
    expect(hex(feedLines(4))).toBe('1b6404');
    expect(hex(feedLines(999))).toBe('1b64ff');
    expect(hex(cut())).toBe('1d564200');
    expect(hex(cut({ partial: false }))).toBe('1d564100');
  });

  it('concatenates arrays and Uint8Arrays', () => {
    expect(hex(concatBytes([1, 2], Uint8Array.of(3), []))).toBe('010203');
  });
});

describe('raster images', () => {
  it('packs dots 8 per byte, most significant bit first', () => {
    const { pixels, width, height } = bitmap(['#........#', '..........']);
    const image = toMonochrome(pixels, width, height);
    expect(image.widthBytes).toBe(2);
    expect(hex(image.data)).toBe('80400000');
  });

  it('reads RGBA too, and treats transparent pixels as white', () => {
    const pixels = Uint8Array.from([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 255]);
    // red is dark enough at the default threshold? 0.299 * 255 = 76 → black
    const image = toMonochrome(pixels, 3, 1, { order: 'rgba' });
    expect(hex(image.data)).toBe('a0');
  });

  it('drops blank rows at the bottom', () => {
    const { pixels, width, height } = bitmap(['#.......', '........', '#.......', '........']);
    const trimmed = trimBlankRows(toMonochrome(pixels, width, height));
    expect(trimmed.height).toBe(3);
    expect(hex(trimmed.data)).toBe('800080');
  });

  it('writes GS v 0 headers per band', () => {
    const image = { data: Uint8Array.from([1, 2, 3, 4, 5, 6]), widthBytes: 2, height: 3 };
    expect(hex(rasterImage(image, { bandHeight: 2 }))).toBe(
      `${'1d7630000200' + '0200'}01020304${'1d7630000200' + '0100'}0506`
    );
  });

  it('builds a receipt job: reset, image, feed, cut, drawer', () => {
    const image = { data: Uint8Array.from([0xff, 0]), widthBytes: 1, height: 2 };
    expect(hex(receiptJob(image, { drawer: { pin: 2 } }))).toBe(
      `1b40${'1d76300001000100'}ff${'1b6404'}${'1d564200'}${'1b700019fa'}`
    );
    expect(hex(receiptJob(image, { cutPaper: false }))).toBe(`1b40${'1d76300001000100'}ff1b6404`);
  });
});
