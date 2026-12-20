// ----------------------------------------------------------------------

/**
 * Builds the MUI color scale the theme expects from ONE brand color, so a
 * business only has to pick its color:
 *   generatePalette('#0E7C66') -> { lighter, light, main, dark, darker, contrastText }
 *
 * Tints/shades are mixes with white/black (the same idea as the template's
 * hand-made presets). contrastText is whichever of white / dark grey reads
 * better on `main` (WCAG contrast).
 */

const WHITE = '#FFFFFF';
const DARK_TEXT = '#1C252E';

export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function hexToRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function rgbToHex(rgb) {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function mix(hex, withHex, amount) {
  const a = hexToRgb(hex);
  const b = hexToRgb(withHex);
  return rgbToHex(a.map((c, i) => c + (b[i] - c) * amount));
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA, hexB) {
  const [hi, lo] = [luminance(hexA), luminance(hexB)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function generatePalette(hex) {
  if (!isHexColor(hex)) throw new Error(`generatePalette: expected #RRGGBB, got ${hex}`);

  const main = hex.toUpperCase();

  return {
    lighter: mix(main, WHITE, 0.78),
    light: mix(main, WHITE, 0.4),
    main,
    dark: mix(main, '#000000', 0.28),
    darker: mix(main, '#000000', 0.55),
    contrastText: contrastRatio(main, WHITE) >= contrastRatio(main, DARK_TEXT) ? WHITE : DARK_TEXT,
  };
}
