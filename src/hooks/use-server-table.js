import { useSearchParams } from 'react-router';
import { useMemo, useState, useEffect, useCallback } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';

// ----------------------------------------------------------------------

/**
 * State for a server-side list, kept in the URL so it survives refresh and can be shared:
 *   ?page=2&size=25&sort=display_name:asc&q=mona&status=active
 *
 * const table = useServerTable({
 *   queryKey: staffKeys.list,                 // (params) => key
 *   fetcher: fetchStaffList,                  // (params) => { rows, total }
 *   defaultSort: { field: 'display_name', direction: 'asc' },
 *   filterKeys: ['status', 'role'],
 * });
 * <DataGrid {...table.gridProps} columns={columns} />
 */
export function useServerTable({
  queryKey,
  fetcher,
  defaultSort,
  defaultPageSize = 25,
  filterKeys = [],
  enabled = true,
}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const page = Math.max(0, Number(searchParams.get('page') ?? 1) - 1) || 0;
  const pageSize = Number(searchParams.get('size')) || defaultPageSize;
  const q = searchParams.get('q') ?? '';

  const sortParam = searchParams.get('sort');
  const sort = useMemo(() => {
    if (!sortParam) return defaultSort;
    const [field, direction] = sortParam.split(':');
    return { field, direction: direction === 'desc' ? 'desc' : 'asc' };
  }, [sortParam, defaultSort]);

  const filtersKey = filterKeys.map((k) => `${k}=${searchParams.get(k) ?? ''}`).join('&');
  const filters = useMemo(
    () =>
      Object.fromEntries(
        filterKeys.map((k) => [k, searchParams.get(k) ?? '']).filter(([, v]) => v !== '')
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtersKey]
  );

  const params = useMemo(
    () => ({ page, pageSize, sort, q, filters }),
    [page, pageSize, sort, q, filters]
  );

  const query = useQuery({
    queryKey: queryKey(params),
    queryFn: () => fetcher(params),
    placeholderData: keepPreviousData,
    enabled,
  });

  const update = useCallback(
    (changes, { resetPage = true } = {}) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(changes).forEach(([key, value]) => {
            if (value === '' || value == null) next.delete(key);
            else next.set(key, String(value));
          });
          if (resetPage) next.delete('page');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Search box: local state, pushed to the URL after a short pause.
  const [searchInput, setSearchInput] = useState(q);
  useEffect(() => setSearchInput(q), [q]);
  useEffect(() => {
    if (searchInput === q) return undefined;
    const timer = setTimeout(() => update({ q: searchInput.trim() }), 300);
    return () => clearTimeout(timer);
  }, [searchInput, q, update]);

  // Stable references: DataGrid compares these props by identity, and a "new" sortModel on
  // every render reads as a sort change, which sends the grid back to the first page.
  const paginationModel = useMemo(() => ({ page, pageSize }), [page, pageSize]);
  const sortModel = useMemo(
    () => (sort?.field ? [{ field: sort.field, sort: sort.direction }] : []),
    [sort]
  );

  const gridProps = {
    rows: query.data?.rows ?? [],
    rowCount: query.data?.total ?? 0,
    loading: query.isFetching,
    paginationMode: 'server',
    sortingMode: 'server',
    filterMode: 'server',
    disableColumnFilter: true,
    // the grid's own toolbar (quick search, export) only sees the current page: lists use
    // <ListFilters> and server-side export instead
    showToolbar: false,
    pageSizeOptions: [10, 25, 50, 100],
    paginationModel,
    onPaginationModelChange: (model) =>
      update(
        {
          page: model.page ? model.page + 1 : '',
          size: model.pageSize === defaultPageSize ? '' : model.pageSize,
        },
        { resetPage: false }
      ),
    sortModel,
    onSortModelChange: (model) =>
      update({ sort: model[0] ? `${model[0].field}:${model[0].sort}` : '' }),
  };

  return {
    params,
    filters,
    // everything the fetcher returned (e.g. report totals)
    data: query.data,
    rows: gridProps.rows,
    total: gridProps.rowCount,
    isPending: query.isPending,
    error: query.error,
    refetch: query.refetch,
    search: searchInput,
    setSearch: setSearchInput,
    setFilter: (key, value) => update({ [key]: value }),
    // several filters at once ({ key: value }; '' clears one)
    setFilters: (changes) => update(changes),
    resetFilters: () => update(Object.fromEntries([...filterKeys, 'q'].map((k) => [k, '']))),
    gridProps,
  };
}
