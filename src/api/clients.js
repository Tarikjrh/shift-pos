import { normalizePhone, clientSearchTerm } from 'src/utils/phone';

// i18n-namespace: clients
import { tKey } from 'src/locales/t-key';

import { applyListParams } from './list';
import { applyClientFilters } from './client-filters';
import { unwrap, supabase, unwrapList } from './client';
import { activeOnly, softDelete, restoreRecord } from './records';

// ----------------------------------------------------------------------
// Clients (see supabase/migrations/*_clients.sql).
// Clients, tags and notes are table writes; the database normalizes phones, stamps
// consent (who/when) and keeps the stats cache, which the app can't write.
// ----------------------------------------------------------------------

export const clientKeys = {
  all: ['clients'],
  list: (params) => ['clients', 'list', params],
  detail: (id) => ['clients', 'detail', id],
  byPhone: (phone) => ['clients', 'by-phone', phone],
  search: (q) => ['clients', 'search', q],
  tags: ['clients', 'tags'],
  notes: (clientId) => ['clients', 'notes', clientId],
};

/** Language names: translate where shown with t(name). */
export const CLIENT_LANGUAGES = {
  en: tKey('English'),
  ar: tKey('Arabic'),
  fr: tKey('French'),
};

export const TAG_COLORS = [
  'default',
  'primary',
  'secondary',
  'info',
  'success',
  'warning',
  'error',
];

const CLIENT_FIELDS = [
  'id, first_name, last_name, full_name, phone, email, birth_day, birth_month, birth_year',
  'language, notes, tag_ids',
  'sms_consent, sms_consent_at, sms_consent_by, whatsapp_consent, whatsapp_consent_at, whatsapp_consent_by',
  'email_consent, email_consent_at, email_consent_by',
  'total_spent, total_refunded, visit_count, avg_ticket, first_visit_at, last_visit_at',
  'created_at, deleted_at',
].join(', ');

const LIST_FIELDS =
  'id, full_name, phone, email, tag_ids, sms_consent, whatsapp_consent, email_consent, birth_day, birth_month, total_spent, visit_count, avg_ticket, last_visit_at, created_at, deleted_at';

/** params.filters: see src/api/client-filters.js */
export async function fetchClients(params) {
  const query = applyClientFilters(
    supabase.from('clients').select(LIST_FIELDS, { count: 'exact' }),
    params.filters
  );

  return unwrapList(
    await applyListParams(query, {
      params: { ...params, q: clientSearchTerm(params.q) },
      searchColumns: ['search'],
      sortable: [
        'full_name',
        'total_spent',
        'visit_count',
        'avg_ticket',
        'last_visit_at',
        'created_at',
      ],
      defaultSort: { field: 'full_name', direction: 'asc' },
    })
  );
}

export async function fetchClient(id) {
  return unwrap(await supabase.from('clients').select(CLIENT_FIELDS).eq('id', id).maybeSingle());
}

/** The live client with this phone number (any format), or null. */
export async function findClientByPhone(phone) {
  const e164 = normalizePhone(phone);
  if (!e164) return null;
  return unwrap(
    await activeOnly(supabase.from('clients').select('id, full_name, phone, visit_count'))
      .eq('phone', e164)
      .maybeSingle()
  );
}

/** Quick lookup for pickers (the till): best matches by name, phone or email. */
export async function searchClients(q, limit = 10) {
  const term = clientSearchTerm(q);
  if (!term) return [];
  return unwrap(
    await applyListParams(
      activeOnly(
        supabase
          .from('clients')
          .select('id, full_name, phone, email, visit_count, total_spent, last_visit_at')
      ),
      {
        params: { q: term, page: 0, pageSize: limit },
        searchColumns: ['search'],
        defaultSort: { field: 'last_visit_at', direction: 'desc' },
      }
    )
  );
}

const clientRow = (v) => ({
  first_name: v.first_name,
  last_name: v.last_name || null,
  phone: v.phone || null,
  email: v.email || null,
  birth_day: v.birth_day || null,
  birth_month: v.birth_month || null,
  birth_year: (v.birth_day && v.birth_year) || null,
  language: v.language || null,
  notes: v.notes || null,
  tag_ids: v.tag_ids ?? [],
  sms_consent: !!v.sms_consent,
  whatsapp_consent: !!v.whatsapp_consent,
  email_consent: !!v.email_consent,
});

const SAVED_FIELDS = 'id, full_name, phone, visit_count';

/** Creates a client. Fields left out of `values` take their defaults. Returns { id, full_name, phone }. */
export async function addClient(values) {
  return unwrap(
    await supabase.from('clients').insert(clientRow(values)).select(SAVED_FIELDS).single()
  );
}

export async function updateClient({ id, ...values }) {
  return unwrap(
    await supabase
      .from('clients')
      .update(clientRow(values))
      .eq('id', id)
      .select(SAVED_FIELDS)
      .single()
  );
}

export async function setClientTags(id, tagIds) {
  return unwrap(
    await supabase.from('clients').update({ tag_ids: tagIds }).eq('id', id).select('id').single()
  );
}

export const deleteClient = (id) => softDelete('clients', id);
export const restoreClient = (id) => restoreRecord('clients', id);

// ----------------------------------------------------------------------
// Tags
// ----------------------------------------------------------------------

/** Every tag, deleted ones too (clients keep their ids; history needs the names). */
export async function fetchClientTags() {
  return unwrap(
    await supabase
      .from('client_tags')
      .select('id, name, color, deleted_at')
      .order('name')
      .limit(1000)
  );
}

export async function createClientTag({ name, color }) {
  return unwrap(
    await supabase.from('client_tags').insert({ name, color }).select('id, name, color').single()
  );
}

export async function updateClientTag({ id, name, color }) {
  return unwrap(
    await supabase
      .from('client_tags')
      .update({ name, color })
      .eq('id', id)
      .select('id, name, color')
      .single()
  );
}

export const deleteClientTag = (id) => softDelete('client_tags', id);
export const restoreClientTag = (id) => restoreRecord('client_tags', id);

// ----------------------------------------------------------------------
// Notes
// ----------------------------------------------------------------------

/** A client's notes, pinned first then newest first, with the author's name. */
export async function fetchClientNotes(clientId) {
  return unwrap(
    await activeOnly(
      supabase
        .from('client_note_list')
        .select('id, client_id, body, is_pinned, staff_name, is_mine, created_at, updated_at')
    )
      .eq('client_id', clientId)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200)
  );
}

export async function addClientNote({ clientId, body }) {
  return unwrap(
    await supabase.from('client_notes').insert({ client_id: clientId, body }).select('id').single()
  );
}

export async function updateClientNote({ id, ...changes }) {
  return unwrap(
    await supabase.from('client_notes').update(changes).eq('id', id).select('id').single()
  );
}

export const deleteClientNote = (id) => softDelete('client_notes', id);
