// ----------------------------------------------------------------------

/**
 * Installers for the desktop app (electron-builder). See docs/ELECTRON.md.
 *
 *   yarn electron:build:mac   → release/Shift POS-<version>-<arch>.dmg (+ .zip for auto-update)
 *   yarn electron:build:win   → release/Shift POS Setup <version>.exe (NSIS)
 *   yarn electron:pack        → unpacked app in release/ for a quick local check
 *
 * Nothing secret lives here: signing and notarization read the environment
 * (CSC_LINK / CSC_KEY_PASSWORD, WIN_CSC_LINK / WIN_CSC_KEY_PASSWORD, APPLE_ID /
 * APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID). Without them the build is unsigned.
 * SHIFTPOS_UPDATE_URL (a folder served over https holding the release files) turns on
 * auto-update.
 */

const updateUrl = process.env.SHIFTPOS_UPDATE_URL || '';
const notarize = Boolean(
  process.env.APPLE_TEAM_ID &&
    ((process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD) ||
      (process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER))
);

module.exports = {
  appId: 'app.shiftpos.desktop',
  productName: 'Shift POS',
  copyright: `Copyright © ${new Date().getFullYear()} Shift`,
  directories: { output: 'release', buildResources: 'electron/resources' },

  // the main process (electron/), the two pure helpers it shares with the app, and the bundled
  // app (vite build --mode electron). Runtime node_modules: electron-updater and serialport only
  // (everything the React app uses is bundled and kept in devDependencies).
  files: [
    'electron/**/*',
    '!electron/**/*.test.js',
    '!electron/resources/**',
    'src/hardware/settings.js',
    'src/tenant/tenant-address.js',
    'dist-electron/app/**/*',
    'package.json',
    '!node_modules/@serialport/bindings-cpp/build/**',
  ],
  asar: true,
  // serialport ships N-API prebuilds for every target (darwin x64+arm64, win32 x64/ia32/arm64),
  // which work in Electron as is. A source rebuild isn't needed and can't cross-compile, and a
  // leftover local build/ would shadow the right prebuild, so it is kept out of the package.
  npmRebuild: false,

  mac: {
    category: 'public.app-category.business',
    target: [
      { target: 'dmg', arch: ['arm64', 'x64'] },
      { target: 'zip', arch: ['arm64', 'x64'] }, // electron-updater updates Macs from the zip
    ],
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'electron/resources/entitlements.mac.plist',
    entitlementsInherit: 'electron/resources/entitlements.mac.plist',
    notarize,
  },
  dmg: {
    artifactName: '${productName}-${version}-${arch}.${ext}',
  },

  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    // the certificate's subject name, checked by electron-updater before installing an update
    ...(process.env.WIN_PUBLISHER_NAME
      ? { signtoolOptions: { publisherName: [process.env.WIN_PUBLISHER_NAME] } }
      : {}),
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'Shift POS',
    artifactName: '${productName} Setup ${version}.${ext}',
  },

  publish: updateUrl ? [{ provider: 'generic', url: updateUrl }] : null,
};
