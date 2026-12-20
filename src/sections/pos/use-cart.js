import { useMemo, useState, useEffect, useCallback } from 'react';

import { priceCart } from 'src/pos/cart';

// ----------------------------------------------------------------------

const STORAGE_KEY = 'shiftpos.pos-cart';

const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });

export const emptyCart = () => ({
  id: newId(),
  items: [],
  client: null,
  cartDiscount: null,
  discountReason: '',
  note: '',
  // set when the cart came from a held sale
  heldAt: null,
});

function readStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const cart = raw ? JSON.parse(raw) : null;
    return cart?.id && Array.isArray(cart.items) ? cart : emptyCart();
  } catch {
    return emptyCart();
  }
}

/** A variant row from pos_variants / pos_products -> a cart line. */
export function lineFromVariant(v) {
  return {
    key: newId(),
    variantId: v.variant_id,
    productId: v.product_id,
    name: v.product_name ?? v.name,
    title: v.title ?? '',
    sku: v.sku ?? null,
    quantity: 1,
    listPrice: Number(v.price),
    unitPrice: null,
    discountType: 'percent',
    discountValue: 0,
    taxRate: v.tax_rate === null || v.tax_rate === undefined ? null : Number(v.tax_rate),
    trackStock: !!v.track_stock,
    onHand: v.on_hand === null || v.on_hand === undefined ? null : Number(v.on_hand),
    staffId: null,
    note: '',
  };
}

/**
 * The sale being rung up. Kept in localStorage, so a refresh or a crash doesn't lose it;
 * its id is the sale id complete_sale uses (a retry can't make a second sale).
 *
 * const cart = useCart(context.business);
 * cart.add(variant) / cart.updateLine(key, changes) / cart.remove(key) / cart.setClient(c)
 * cart.setCartDiscount({ type, value }) / cart.load(heldCart) / cart.reset()
 * cart.priced: priceCart() of the current lines
 */
export function useCart(business) {
  const [cart, setCart] = useState(readStored);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // storage full / private mode: the cart still works in memory
    }
  }, [cart]);

  const add = useCallback((variant, quantity = 1) => {
    setCart((c) => {
      // the same item with no changes: one more of it
      const existing = c.items.find(
        (i) =>
          i.variantId === variant.variant_id &&
          i.unitPrice === null &&
          !Number(i.discountValue) &&
          !i.note &&
          !i.staffId
      );
      if (existing) {
        return {
          ...c,
          items: c.items.map((i) =>
            i.key === existing.key ? { ...i, quantity: Number(i.quantity) + quantity } : i
          ),
        };
      }
      return { ...c, items: [...c.items, { ...lineFromVariant(variant), quantity }] };
    });
  }, []);

  const updateLine = useCallback((key, changes) => {
    setCart((c) => ({
      ...c,
      items: c.items.map((i) => (i.key === key ? { ...i, ...changes } : i)),
    }));
  }, []);

  const remove = useCallback((key) => {
    setCart((c) => ({ ...c, items: c.items.filter((i) => i.key !== key) }));
  }, []);

  const set = useCallback((changes) => setCart((c) => ({ ...c, ...changes })), []);

  const reset = useCallback(() => setCart(emptyCart()), []);

  /** A held sale (held_sales row) back into the cart, under its own id. */
  const load = useCallback((held, variantsById) => {
    const saved = held.cart ?? {};
    setCart({
      ...emptyCart(),
      id: held.id,
      heldAt: held.held_at,
      client: held.client_id ? { id: held.client_id, full_name: held.client_name } : null,
      cartDiscount: saved.cart_discount ?? null,
      discountReason: saved.discount_reason ?? '',
      note: saved.note ?? '',
      items: (saved.items ?? []).map((item) => {
        const v = variantsById[item.variant_id] ?? {};
        return {
          ...lineFromVariant({ ...v, variant_id: item.variant_id }),
          quantity: Number(item.quantity),
          unitPrice: item.unit_price ?? null,
          discountType: item.discount_type ?? 'percent',
          discountValue: item.discount_value ?? 0,
          staffId: item.staff_id ?? null,
          note: item.note ?? '',
        };
      }),
    });
  }, []);

  const priced = useMemo(
    () =>
      priceCart({
        items: cart.items,
        cartDiscount: cart.cartDiscount,
        taxEnabled: !!business?.tax_enabled,
        pricesIncludeTax: business?.prices_include_tax ?? true,
        decimals: business?.base_decimals ?? 2,
      }),
    [cart.items, cart.cartDiscount, business]
  );

  return { cart, priced, add, updateLine, remove, set, reset, load };
}
