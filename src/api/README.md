# `src/api`: data access

All Supabase calls live here, one file per domain (`products.js`, `sales.js`, …).
Components never call `supabase` directly; they use TanStack Query hooks that call these functions.

## Conventions

```js
// src/api/products.js
import { unwrap, unwrapList, supabase } from './client';
import { activeOnly } from './records';

export const productKeys = {
  all: ['products'],
  list: (params) => ['products', 'list', params],
  detail: (id) => ['products', 'detail', id],
};

export async function fetchProducts({ page, pageSize, sort, search }) {
  let query = activeOnly(supabase.from('products').select('*', { count: 'exact' }));
  // filters, search, sort, range… (see useServerTable in phase 2)
  return unwrapList(await query);
}
```

```jsx
// in a component
const { data, isPending, error } = useQuery({
  queryKey: productKeys.list(params),
  queryFn: () => fetchProducts(params),
  placeholderData: keepPreviousData,
});

const mutation = useMutation({
  mutationFn: (id) => softDelete('products', id),
  onSuccess: () => queryClient.invalidateQueries({ queryKey: productKeys.all }),
});
```

- `unwrap` / `unwrapList` throw an `ApiError`; `getErrorMessage(error)` gives the user-facing text.
- Failed mutations toast automatically (see `src/lib/query-client.js`); pass `meta: { silent: true }` to opt out.
- Money and stock never change through table writes: call the RPC (`rpc('complete_sale', {...})`).
- Lists are always paginated on the server and filter out soft-deleted rows with `activeOnly`.
