import { it, expect, describe } from 'vitest';

import { isHexColor, contrastRatio, generatePalette } from './generate-palette';

describe('generatePalette', () => {
  it('builds the full scale around the brand color', () => {
    const p = generatePalette('#0e7c66');
    expect(p.main).toBe('#0E7C66');
    expect(Object.keys(p)).toEqual(['lighter', 'light', 'main', 'dark', 'darker', 'contrastText']);
    Object.values(p).forEach((c) => expect(isHexColor(c)).toBe(true));
  });

  it('orders shades from light to dark', () => {
    const p = generatePalette('#078DEE');
    const lum = (hex) => contrastRatio(hex, '#000000');
    expect(lum(p.lighter)).toBeGreaterThan(lum(p.light));
    expect(lum(p.light)).toBeGreaterThan(lum(p.main));
    expect(lum(p.main)).toBeGreaterThan(lum(p.dark));
    expect(lum(p.dark)).toBeGreaterThan(lum(p.darker));
  });

  it('picks readable text on the main color', () => {
    expect(generatePalette('#0C68E9').contrastText).toBe('#FFFFFF');
    expect(generatePalette('#FDA92D').contrastText).toBe('#1C252E');
    expect(generatePalette('#FFEB3B').contrastText).toBe('#1C252E');
  });

  it('rejects anything that is not #RRGGBB', () => {
    expect(() => generatePalette('red')).toThrow();
    expect(() => generatePalette('#FFF')).toThrow();
  });
});
