import { usePopover } from 'minimal-shared/hooks';
import { useQueryClient } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import MenuList from '@mui/material/MenuList';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';

import { useWorkingLocation } from 'src/hooks';
import { tKey, useTranslate } from 'src/locales';

import { Label } from 'src/components/label';
import { Iconify } from 'src/components/iconify';
import { Scrollbar } from 'src/components/scrollbar';
import { CustomPopover } from 'src/components/custom-popover';

// ----------------------------------------------------------------------

const TYPE_LABELS = { store: tKey('Store'), warehouse: tKey('Warehouse') };

/**
 * Header location switcher (based on the template's workspaces popover).
 * Sets the device's working location: screens default to it and every request
 * carries it (x-location-id) for the audit log. Fixed on a registered till.
 */
export function LocationPopover({ sx, ...other }) {
  const { t } = useTranslate('nav');
  const mediaQuery = 'sm';
  const queryClient = useQueryClient();

  const { open, anchorEl, onClose, onOpen } = usePopover();

  const { location, locations, setLocationId, locked } = useWorkingLocation();

  if (!location) return null;

  const canSwitch = !locked && locations.length > 1;

  const handleChange = (id) => {
    onClose();
    if (id === location.id) return;
    setLocationId(id);
    // stock screens follow the working location
    queryClient.invalidateQueries({ queryKey: ['stock'] });
  };

  const buttonBg = {
    height: 1,
    zIndex: -1,
    opacity: 0,
    content: "''",
    borderRadius: 1,
    position: 'absolute',
    visibility: 'hidden',
    bgcolor: 'action.hover',
    width: 'calc(100% + 8px)',
    transition: (theme) =>
      theme.transitions.create(['opacity', 'visibility'], {
        easing: theme.transitions.easing.sharp,
        duration: theme.transitions.duration.shorter,
      }),
    ...(open && { opacity: 1, visibility: 'visible' }),
  };

  const button = (
    <ButtonBase
      disableRipple
      disabled={!canSwitch}
      onClick={onOpen}
      aria-label={t('Working location: {{name}}', { name: location.name })}
      sx={[
        {
          py: 0.5,
          gap: { xs: 0.5, [mediaQuery]: 1 },
          '&::before': buttonBg,
          '&.Mui-disabled': { color: 'inherit' },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
      {...other}
    >
      <Iconify width={22} icon="solar:map-point-bold-duotone" sx={{ color: 'primary.main' }} />

      <Box
        component="span"
        sx={{
          typography: 'subtitle2',
          maxWidth: { xs: 120, [mediaQuery]: 220 },
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        }}
      >
        {location.name}
      </Box>

      <Label
        color={location.type === 'warehouse' ? 'warning' : 'info'}
        sx={{ height: 22, cursor: 'inherit', display: { xs: 'none', [mediaQuery]: 'inline-flex' } }}
      >
        {TYPE_LABELS[location.type] ? t(TYPE_LABELS[location.type]) : location.type}
      </Label>

      {canSwitch && (
        <Iconify width={16} icon="carbon:chevron-sort" sx={{ color: 'text.disabled' }} />
      )}
      {locked && (
        <Iconify width={14} icon="solar:lock-keyhole-bold" sx={{ color: 'text.disabled' }} />
      )}
    </ButtonBase>
  );

  return (
    <>
      {locked ? (
        <Tooltip title={t('This till works at this location')}>
          <span>{button}</span>
        </Tooltip>
      ) : (
        button
      )}

      <CustomPopover
        open={open}
        anchorEl={anchorEl}
        onClose={onClose}
        slotProps={{
          arrow: { placement: 'top-left' },
          paper: { sx: { mt: 0.5, ml: -1.55, width: 260 } },
        }}
      >
        <Typography variant="overline" sx={{ px: 1, pt: 0.5, color: 'text.secondary' }}>
          {t('Working at')}
        </Typography>
        <Scrollbar sx={{ maxHeight: 320 }}>
          <MenuList>
            {locations.map((option) => (
              <MenuItem
                key={option.id}
                selected={option.id === location.id}
                onClick={() => handleChange(option.id)}
                sx={{ height: 48, gap: 1.5 }}
              >
                <Iconify
                  icon={
                    option.type === 'warehouse'
                      ? 'solar:box-minimalistic-bold'
                      : 'solar:shop-2-bold-duotone'
                  }
                  sx={{ color: 'text.secondary', flexShrink: 0 }}
                />
                <Typography
                  noWrap
                  component="span"
                  variant="body2"
                  sx={{ flexGrow: 1, fontWeight: 'fontWeightMedium' }}
                >
                  {option.name}
                </Typography>
                <Label color="default">{option.code}</Label>
              </MenuItem>
            ))}
          </MenuList>
        </Scrollbar>
      </CustomPopover>
    </>
  );
}
