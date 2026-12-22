import { unwrap, supabase } from './client';

// ----------------------------------------------------------------------

export const businessKeys = {
  all: ['business'],
  detail: ['business', 'detail'],
};

export const BUSINESS_FIELDS = [
  'id',
  'name',
  'legal_name',
  'phone',
  'email',
  'address',
  'tax_number',
  'logo_path',
  'branding',
  'base_currency',
  'default_language',
  'receipt_language',
  'timezone',
  'tax_enabled',
  'prices_include_tax',
  'allow_negative_stock',
  'allow_sale_edit_after_close',
  'require_discount_reason',
  'overtime_period',
  'overtime_after_hours',
  'overtime_multiplier',
  'expense_till_limit',
  'updated_at',
].join(', ');

export async function fetchBusiness() {
  return unwrap(await supabase.from('business').select(BUSINESS_FIELDS).single());
}

export async function updateBusiness({ id, ...patch }) {
  return unwrap(
    await supabase.from('business').update(patch).eq('id', id).select(BUSINESS_FIELDS).single()
  );
}

/** Public URL of a file in the branding bucket (null-safe). */
export function brandingFileUrl(path) {
  if (!path) return null;
  return supabase.storage.from('branding').getPublicUrl(path).data.publicUrl;
}

/** Uploads a new logo file and returns its storage path. Old logos are kept. */
export async function uploadLogo(file) {
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const path = `logos/${Date.now()}.${ext}`;

  unwrap(
    await supabase.storage
      .from('branding')
      .upload(path, file, { cacheControl: '31536000', upsert: false, contentType: file.type })
  );

  return path;
}
