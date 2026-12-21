import { mergeClasses } from 'minimal-shared/utils';

import { styled } from '@mui/material/styles';

import { flagIconClasses } from './classes';

// ----------------------------------------------------------------------

// Flags ship with the app (one small file each, fetched only when shown): no third-party
// requests, allowed by the Content-Security-Policy, and they work on tills offline.
const FLAGS = Object.fromEntries(
  Object.entries(
    import.meta.glob('/node_modules/country-flag-icons/3x2/*.svg', {
      query: '?no-inline',
      import: 'default',
      eager: true,
    })
  ).map(([file, url]) => [file.slice(file.lastIndexOf('/') + 1, -4), url])
);

export function FlagIcon({ code, className, sx, ...other }) {
  const src = code ? FLAGS[code.toUpperCase()] : null;
  if (!src) {
    return null;
  }

  return (
    <FlagRoot className={mergeClasses([flagIconClasses.root, className])} sx={sx} {...other}>
      <FlagImg loading="lazy" alt={code} src={src} className={flagIconClasses.img} />
    </FlagRoot>
  );
}

// ----------------------------------------------------------------------

const FlagRoot = styled('span')(({ theme }) => ({
  width: 26,
  height: 20,
  flexShrink: 0,
  overflow: 'hidden',
  borderRadius: '5px',
  alignItems: 'center',
  display: 'inline-flex',
  justifyContent: 'center',
  backgroundColor: theme.vars.palette.background.neutral,
}));

const FlagImg = styled('img')(() => ({
  width: '100%',
  height: '100%',
  maxWidth: 'unset',
  objectFit: 'cover',
}));
