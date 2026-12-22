import { it, expect, describe } from 'vitest';

import { humanizeField, describeAuditEntry, formatHistoryValue } from './utils';

describe('describeAuditEntry', () => {
  it('lists changed fields with before and after, skipping stamps', () => {
    const entry = {
      action: 'update',
      changed_fields: ['price', 'updated_at', 'is_active'],
      old_data: { price: 10, is_active: true },
      new_data: { price: 12, is_active: false },
    };
    expect(describeAuditEntry(entry, { fieldLabels: { price: 'Price' } })).toEqual({
      action: 'update',
      label: 'Changed',
      changes: [
        { field: 'price', label: 'Price', from: '10', to: '12' },
        { field: 'is_active', label: 'Is active', from: 'Yes', to: 'No' },
      ],
    });
  });

  it('shows the values a new record was created with', () => {
    const entry = {
      action: 'insert',
      new_data: {
        id: 'x',
        name: 'Shampoo',
        description: null,
        option_value_ids: [],
        created_at: 't',
      },
    };
    expect(describeAuditEntry(entry).changes).toEqual([
      { field: 'name', label: 'Name', from: null, to: 'Shampoo' },
    ]);
  });

  it('formats a value with a lookup function', () => {
    const files = (list) => (Array.isArray(list) ? list.map((f) => f.name).join(', ') : undefined);
    expect(formatHistoryValue([{ name: 'a.jpg' }, { name: 'b.pdf' }], files)).toBe('a.jpg, b.pdf');
    expect(formatHistoryValue([], files)).toBe('—');
    expect(formatHistoryValue('x', files)).toBe('x');
  });

  it('hides fields the viewer may not see (e.g. cost)', () => {
    const entry = {
      action: 'update',
      changed_fields: ['cost'],
      old_data: { cost: 1 },
      new_data: { cost: 2 },
    };
    expect(describeAuditEntry(entry, { hiddenFields: ['cost'] }).changes).toEqual([]);
  });

  it('resolves ids through lookups', () => {
    const entry = {
      action: 'update',
      changed_fields: ['category_id'],
      old_data: { category_id: null },
      new_data: { category_id: 'c1' },
    };
    expect(
      describeAuditEntry(entry, { lookups: { category_id: { c1: 'Hair' } } }).changes[0]
    ).toEqual({ field: 'category_id', label: 'Category', from: '—', to: 'Hair' });
  });

  it('labels deletes and restores', () => {
    expect(describeAuditEntry({ action: 'soft_delete', changed_fields: ['deleted_at'] })).toEqual({
      action: 'soft_delete',
      label: 'Deleted',
      changes: [],
    });
  });
});

describe('formatHistoryValue', () => {
  it('formats empties, lists and booleans', () => {
    expect(formatHistoryValue(null)).toBe('—');
    expect(formatHistoryValue(['a', 'b'])).toBe('a, b');
    expect(formatHistoryValue(false)).toBe('No');
  });
});

describe('humanizeField', () => {
  it('drops _id and underscores', () => {
    expect(humanizeField('tax_class_id')).toBe('Tax class');
  });
});
