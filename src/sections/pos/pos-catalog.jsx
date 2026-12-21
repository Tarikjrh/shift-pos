import { useState, useEffect } from 'react';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';

import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Card from '@mui/material/Card';
import Dialog from '@mui/material/Dialog';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ButtonBase from '@mui/material/ButtonBase';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import InputAdornment from '@mui/material/InputAdornment';
import CircularProgress from '@mui/material/CircularProgress';

import { useCurrencies } from 'src/hooks';
import { useTranslate } from 'src/locales';
import {
  posKeys,
  categoryKeys,
  lookupPosCode,
  productImageUrl,
  fetchPosProducts,
  fetchPosVariants,
  fetchCategoryTree,
} from 'src/api';

import { Label } from 'src/components/label';
import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

function StockLabel({ onHand }) {
  const { t } = useTranslate('till');
  if (onHand === null || onHand === undefined) return null;
  const n = Number(onHand);
  return (
    <Label variant="soft" color={n <= 0 ? 'error' : n < 5 ? 'warning' : 'default'}>
      {n <= 0 ? t('Out') : t('{{count}} left', { count: n })}
    </Label>
  );
}

function VariantPickerDialog({ product, onPick, onClose }) {
  const { format, base } = useCurrencies();
  const variants = useQuery({
    queryKey: posKeys.variants(product.product_id),
    queryFn: () => fetchPosVariants(product.product_id),
  });

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>{product.name}</DialogTitle>
      <DialogContent sx={{ pb: 3 }}>
        {variants.isPending && <CircularProgress />}
        <Box
          sx={{
            gap: 1.5,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
          }}
        >
          {(variants.data ?? []).map((v) => (
            <Card key={v.variant_id} variant="outlined">
              <ButtonBase
                onClick={() => onPick(v)}
                sx={{
                  p: 2,
                  width: 1,
                  height: 1,
                  gap: 0.5,
                  alignItems: 'flex-start',
                  flexDirection: 'column',
                }}
              >
                <Typography variant="subtitle2">{v.title || product.name}</Typography>
                <Typography variant="body2">{format(v.price, base?.code)}</Typography>
                <StockLabel onHand={v.on_hand} />
              </ButtonBase>
            </Card>
          ))}
        </Box>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Search (name, SKU, barcode), categories and product tiles. A product with several
 * variants opens a picker. Typing a full code and pressing Enter adds that item, like a scan.
 * scanTick: changes after each hardware scan (the box is cleared).
 */
export function PosCatalog({ onAdd, scanTick }) {
  const { t } = useTranslate('till');
  const queryClient = useQueryClient();
  const { format, base } = useCurrencies();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState(null);
  const [picking, setPicking] = useState(null);

  // a scanner types into the focused search box before its scan is handled: clear it
  useEffect(() => {
    if (scanTick) setSearch('');
  }, [scanTick]);

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const categories = useQuery({ queryKey: categoryKeys.tree, queryFn: fetchCategoryTree });
  const products = useQuery({
    queryKey: posKeys.products({ q, categoryId }),
    queryFn: () => fetchPosProducts({ q, categoryId }),
    placeholderData: keepPreviousData,
  });

  const topCategories = (categories.data ?? []).filter((c) => c.depth === 0 && c.is_active);

  const addProduct = async (product) => {
    if (product.variant_count > 1) {
      setPicking(product);
      return;
    }
    try {
      const variants = await queryClient.fetchQuery({
        queryKey: posKeys.variants(product.product_id),
        queryFn: () => fetchPosVariants(product.product_id),
        staleTime: 30_000,
      });
      if (variants?.[0]) onAdd(variants[0]);
    } catch {
      // toasted by the query client
    }
  };

  const submitSearch = async () => {
    const code = search.trim();
    if (!code) return;
    const variant = await lookupPosCode(code).catch(() => null);
    if (variant) {
      onAdd(variant);
      setSearch('');
    } else if (products.data?.length === 1) {
      addProduct(products.data[0]);
      setSearch('');
    } else if (!products.data?.length) {
      toast.warning(t('Nothing matches “{{text}}”', { text: code }));
    }
  };

  return (
    <Box sx={{ minHeight: 0, display: 'flex', flexDirection: 'column', height: 1 }}>
      <Box sx={{ p: 2, pb: 1 }}>
        <TextField
          fullWidth
          autoFocus
          placeholder={t('Search or scan…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submitSearch();
            }
          }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <Iconify icon="eva:search-fill" sx={{ color: 'text.disabled' }} />
                </InputAdornment>
              ),
              endAdornment: products.isFetching ? <CircularProgress size={18} /> : null,
            },
          }}
        />
        {topCategories.length > 0 && (
          <Box sx={{ mt: 1.5, gap: 1, display: 'flex', overflowX: 'auto', pb: 0.5 }}>
            <Chip
              label={t('All')}
              color={categoryId ? 'default' : 'primary'}
              variant={categoryId ? 'outlined' : 'filled'}
              onClick={() => setCategoryId(null)}
            />
            {topCategories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                color={categoryId === c.id ? 'primary' : 'default'}
                variant={categoryId === c.id ? 'filled' : 'outlined'}
                onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
                sx={c.color && categoryId !== c.id ? { borderColor: c.color } : undefined}
              />
            ))}
          </Box>
        )}
      </Box>

      <Box sx={{ p: 2, pt: 1, flex: 1, overflowY: 'auto' }}>
        {products.data && !products.data.length && (
          <Typography sx={{ color: 'text.secondary', textAlign: 'center', py: 6 }}>
            {q ? t('Nothing matches “{{text}}”', { text: q }) : t('No products to sell yet')}
          </Typography>
        )}
        <Box
          sx={{
            gap: 1.5,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
          }}
        >
          {(products.data ?? []).map((p) => (
            <Card key={p.product_id} variant="outlined">
              <ButtonBase
                onClick={() => addProduct(p)}
                sx={{
                  width: 1,
                  height: 1,
                  alignItems: 'stretch',
                  flexDirection: 'column',
                  textAlign: 'left',
                }}
              >
                <Box
                  sx={{
                    height: 84,
                    bgcolor: 'background.neutral',
                    backgroundImage: p.image_path
                      ? `url(${productImageUrl(p.image_path)})`
                      : 'none',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {!p.image_path && (
                    <Typography variant="h4" sx={{ color: 'text.disabled' }}>
                      {p.name.slice(0, 1).toUpperCase()}
                    </Typography>
                  )}
                </Box>
                <Box sx={{ p: 1.25, flex: 1, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                  <Typography variant="subtitle2" sx={{ lineHeight: 1.3 }}>
                    {p.name}
                  </Typography>
                  <Box
                    sx={{
                      mt: 'auto',
                      gap: 0.5,
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                    }}
                  >
                    <Typography variant="body2" sx={{ fontWeight: 600, mr: 'auto' }}>
                      <bdi>
                        {format(p.min_price, base?.code)}
                        {Number(p.max_price) !== Number(p.min_price) && '+'}
                      </bdi>
                    </Typography>
                    {p.variant_count > 1 ? (
                      <Label variant="soft">
                        {t('{{count}} options', { count: p.variant_count })}
                      </Label>
                    ) : (
                      <StockLabel onHand={p.on_hand} />
                    )}
                  </Box>
                </Box>
              </ButtonBase>
            </Card>
          ))}
        </Box>
      </Box>

      {picking && (
        <VariantPickerDialog
          product={picking}
          onClose={() => setPicking(null)}
          onPick={(v) => {
            onAdd(v);
            setPicking(null);
          }}
        />
      )}
    </Box>
  );
}
