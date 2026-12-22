import { it, expect, describe } from 'vitest';

import { DB_MESSAGES } from './db-messages';
import { dbMessage, translateDbMessage } from './db-message';
import { collectDbMessages } from '../../scripts/i18n/db-messages.mjs';

describe('database messages', () => {
  it('db-messages.js matches the migrations (run yarn i18n:db)', () => {
    expect(DB_MESSAGES).toEqual(collectDbMessages());
  });

  it('recognizes fixed and filled-in messages', () => {
    expect(dbMessage('Wrong PIN.')).toBe('Wrong PIN.');
    expect(dbMessage('Not enough stock of Argan Oil · 50ml at Hamra: 1 on hand, 2 needed.')).toBe(
      'Not enough stock of Argan Oil · 50ml at Hamra: 1 on hand, 2 needed.'
    );
    expect(dbMessage('Missing permission: pos.sell')).toBe('Missing permission: pos.sell');
  });

  it('leaves other messages alone', () => {
    expect(dbMessage('duplicate key value violates unique constraint "x"')).toBeNull();
    expect(translateDbMessage('Something else entirely')).toBe('Something else entirely');
    expect(dbMessage(null)).toBeNull();
  });
});
