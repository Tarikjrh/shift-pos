import { it, expect, describe } from 'vitest';

import {
  hasPermission,
  claimsFromToken,
  hasLocationAccess,
  filterNavByPermission,
} from './permissions';

const token = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

describe('claimsFromToken', () => {
  it('reads the claims the access token hook adds', () => {
    expect(
      claimsFromToken(
        token({
          app_role: 'manager',
          app_permissions: ['sales.refund'],
          staff_id: 's1',
          location_ids: ['l1'],
          app_language: 'ar',
          name: 'Zé Ñandú',
        })
      )
    ).toEqual({
      hookActive: true,
      role: 'manager',
      permissions: ['sales.refund'],
      staffId: 's1',
      locationIds: ['l1'],
      language: 'ar',
    });
  });

  it('is safe with no or broken tokens', () => {
    expect(claimsFromToken(null).permissions).toEqual([]);
    expect(claimsFromToken('garbage').permissions).toEqual([]);
  });

  it('tells when the access token hook is not enabled', () => {
    expect(claimsFromToken(token({ sub: 'u1', role: 'authenticated' })).hookActive).toBe(false);
    expect(claimsFromToken(token({ app_permissions: [] })).hookActive).toBe(true);
  });
});

describe('hasPermission', () => {
  it('checks keys and the * wildcard', () => {
    expect(hasPermission(['pos.sell'], 'pos.sell')).toBe(true);
    expect(hasPermission(['pos.sell'], 'sales.refund')).toBe(false);
    expect(hasPermission(['*'], 'anything')).toBe(true);
    expect(hasPermission([], undefined)).toBe(true);
  });

  it('checks locations', () => {
    expect(hasLocationAccess(['l1'], 'l1')).toBe(true);
    expect(hasLocationAccess(['l1'], 'l2')).toBe(false);
    expect(hasLocationAccess(['*'], 'l2')).toBe(true);
  });
});

describe('filterNavByPermission', () => {
  const nav = [
    {
      subheader: 'Sales',
      items: [
        { title: 'POS', permission: 'pos.sell' },
        {
          title: 'Settings',
          children: [
            { title: 'Business', permission: 'settings.manage' },
            { title: 'Rates', permission: ['rates.manage', 'settings.manage'] },
          ],
        },
        { title: 'Help' },
      ],
    },
    { subheader: 'Admin', items: [{ title: 'Roles', permission: 'roles.manage' }] },
  ];

  it('hides items, empty parents and empty sections', () => {
    const can = (k) => ['pos.sell'].includes(k);
    expect(filterNavByPermission(nav, can)).toEqual([
      { subheader: 'Sales', items: [{ title: 'POS', permission: 'pos.sell' }, { title: 'Help' }] },
    ]);
  });

  it('keeps parents with any allowed child', () => {
    const can = (k) => k === 'rates.manage';
    const [section] = filterNavByPermission(nav, can);
    expect(section.items.map((i) => i.title)).toEqual(['Settings', 'Help']);
    expect(section.items[0].children.map((i) => i.title)).toEqual(['Rates']);
  });
});
