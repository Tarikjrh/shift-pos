import { setFont, hexToRgbChannel, createPaletteChannel } from 'minimal-shared/utils';

import { primaryColorPresets } from './color-presets';
import { createShadowColor } from '../core/custom-shadows';
import { isHexColor, generatePalette } from '../branding/generate-palette';

// ----------------------------------------------------------------------

/**
 * Updates the core theme with the provided settings state.
 * @param theme - The base theme options to update.
 * @param settingsState - The settings state containing direction, fontFamily, contrast, and primaryColor.
 * @returns Updated theme options with applied settings.
 */

export function applySettingsToTheme(theme, settingsState) {
  const {
    direction,
    fontFamily,
    contrast = 'default',
    primaryColor = 'default',
    secondaryColor = 'default',
  } = settingsState ?? {};

  const isDefaultContrast = contrast === 'default';

  // A color is either a preset name or a brand hex color (#RRGGBB).
  const resolve = (value) =>
    isHexColor(value) ? generatePalette(value) : (primaryColorPresets[value] ?? null);

  const primaryPreset = primaryColor === 'default' ? null : resolve(primaryColor);
  const secondaryPreset = isHexColor(secondaryColor) ? generatePalette(secondaryColor) : null;

  const isDefaultPrimaryColor = !primaryPreset;

  const lightPalette = theme.colorSchemes?.light?.palette;

  const primaryColorPalette = primaryPreset ? createPaletteChannel(primaryPreset) : null;
  const secondaryColorPalette = secondaryPreset ? createPaletteChannel(secondaryPreset) : null;

  const updateColorScheme = (schemeName) => {
    const currentScheme = theme.colorSchemes?.[schemeName];

    const updatedPalette = {
      ...currentScheme?.palette,
      ...(!isDefaultPrimaryColor && { primary: primaryColorPalette }),
      ...(secondaryColorPalette && { secondary: secondaryColorPalette }),
      ...(schemeName === 'light' && {
        background: {
          ...lightPalette?.background,
          ...(!isDefaultContrast && {
            default: lightPalette.grey[200],
            defaultChannel: hexToRgbChannel(lightPalette.grey[200]),
          }),
        },
      }),
    };

    const updatedCustomShadows = {
      ...currentScheme?.customShadows,
      ...(!isDefaultPrimaryColor && {
        primary: createShadowColor(primaryColorPalette.mainChannel),
      }),
      ...(secondaryColorPalette && {
        secondary: createShadowColor(secondaryColorPalette.mainChannel),
      }),
    };

    return {
      ...currentScheme,
      palette: updatedPalette,
      customShadows: updatedCustomShadows,
    };
  };

  return {
    ...theme,
    direction,
    colorSchemes: {
      light: updateColorScheme('light'),
      dark: updateColorScheme('dark'),
    },
    typography: {
      ...theme.typography,
      fontFamily: setFont(fontFamily),
    },
  };
}
