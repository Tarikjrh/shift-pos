import { useRef, useState } from 'react';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { useTranslate } from 'src/locales';
import { getErrorMessage, productImageUrl, uploadProductImage } from 'src/api';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Pictures of a product. The first one is the main picture. Saved with the product. */
export function ProductImages({ images, onChange, disabled }) {
  const { t } = useTranslate('catalog');
  const input = useRef(null);
  const [uploading, setUploading] = useState(0);

  const upload = async (files) => {
    const ok = [...files].filter((f) => {
      if (!TYPES.includes(f.type)) {
        toast.error(t('{{file}}: use a PNG, JPEG or WebP picture', { file: f.name }));
        return false;
      }
      if (f.size > MAX_BYTES) {
        toast.error(t('{{file}}: pictures can be 5 MB at most', { file: f.name }));
        return false;
      }
      return true;
    });
    setUploading((n) => n + ok.length);
    const paths = [];
    await Promise.all(
      ok.map(async (file) => {
        try {
          paths.push(await uploadProductImage(file));
        } catch (error) {
          toast.error(`${file.name}: ${getErrorMessage(error)}`);
        } finally {
          setUploading((n) => n - 1);
        }
      })
    );
    if (paths.length) onChange((current) => [...current, ...paths.map((path) => ({ path }))]);
  };

  return (
    <Box>
      <Box sx={{ gap: 1.5, display: 'flex', flexWrap: 'wrap' }}>
        {images.map((image, index) => (
          <Box
            key={image.path}
            sx={{
              width: 96,
              height: 96,
              borderRadius: 1.5,
              overflow: 'hidden',
              position: 'relative',
              border: (theme) => `1px solid ${theme.vars.palette.divider}`,
              '&:hover .actions': { opacity: 1 },
            }}
          >
            <Box
              component="img"
              alt=""
              src={productImageUrl(image.path)}
              sx={{ width: 1, height: 1, objectFit: 'cover' }}
            />
            {index === 0 && (
              <Typography
                variant="caption"
                sx={{
                  left: 4,
                  top: 4,
                  px: 0.75,
                  borderRadius: 0.75,
                  position: 'absolute',
                  bgcolor: 'grey.800',
                  color: 'common.white',
                }}
              >
                {t('Main')}
              </Typography>
            )}
            {!disabled && (
              <Box
                className="actions"
                sx={{
                  right: 2,
                  bottom: 2,
                  opacity: 0,
                  display: 'flex',
                  position: 'absolute',
                  transition: 'opacity 0.2s',
                }}
              >
                {index > 0 && (
                  <Tooltip title={t('Make main picture')}>
                    <IconButton
                      size="small"
                      sx={{ bgcolor: 'background.paper' }}
                      onClick={() =>
                        onChange((current) => [
                          image,
                          ...current.filter((i) => i.path !== image.path),
                        ])
                      }
                    >
                      <Iconify icon="eva:star-fill" width={16} />
                    </IconButton>
                  </Tooltip>
                )}
                <Tooltip title={t('Remove')}>
                  <IconButton
                    size="small"
                    color="error"
                    sx={{ bgcolor: 'background.paper' }}
                    onClick={() =>
                      onChange((current) => current.filter((i) => i.path !== image.path))
                    }
                  >
                    <Iconify icon="solar:trash-bin-trash-bold" width={16} />
                  </IconButton>
                </Tooltip>
              </Box>
            )}
          </Box>
        ))}

        {!disabled && (
          <Button
            variant="outlined"
            color="inherit"
            loading={uploading > 0}
            onClick={() => input.current?.click()}
            sx={{ width: 96, height: 96, flexDirection: 'column', gap: 0.5, borderStyle: 'dashed' }}
          >
            <Iconify icon="solar:gallery-add-bold" />
            <Typography variant="caption">{t('Add')}</Typography>
          </Button>
        )}
      </Box>
      <input
        ref={input}
        hidden
        multiple
        type="file"
        accept={TYPES.join(',')}
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = '';
        }}
      />
    </Box>
  );
}
