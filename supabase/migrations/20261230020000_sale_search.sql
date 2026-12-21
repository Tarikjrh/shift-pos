-- Phase 10: the sales list search through an index.
-- sale_list built its search text (number, client, staff, note) for every sale and matched it
-- with ilike '%…%': 0.5 s for 30,000 sales, growing with every sale. The text now lives in
-- private.sale_search (like private.product_search), kept by triggers on sales, clients and staff,
-- with a trigram index, so a search reads only the sales that match.

create table private.sale_search (
  sale_id uuid primary key references public.sales (id),
  search text not null default ''
);

create index sale_search_trgm on private.sale_search using gin (search extensions.gin_trgm_ops);

comment on table private.sale_search is
  'Search text of each sale (number, client name / phone / email, staff, note), kept by triggers. '
  'Read through public.sale_list.search.';

-- the search text of the given sales, from their client and staff as they are now
create or replace function private.refresh_sale_search(p_sale_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.sale_search (sale_id, search)
  select s.id, lower(concat_ws(' ', s.number, c.full_name, c.search, st.display_name, s.note))
    from public.sales s
    left join public.clients c on c.id = s.client_id
    left join public.staff st on st.id = s.staff_id
   where s.id = any (p_sale_ids)
  on conflict (sale_id) do update set search = excluded.search;
$$;

create or replace function private.tg_refresh_sale_search()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'sales' then
    perform private.refresh_sale_search(array[new.id]);
  elsif tg_table_name = 'clients' then
    perform private.refresh_sale_search(array(select s.id from public.sales s where s.client_id = new.id));
  elsif tg_table_name = 'staff' then
    perform private.refresh_sale_search(array(select s.id from public.sales s where s.staff_id = new.id));
  end if;
  return null;
end;
$$;

revoke all on function private.refresh_sale_search(uuid[]) from public, anon, authenticated;
revoke all on function private.tg_refresh_sale_search() from public, anon, authenticated;

create trigger tg_30_search after insert on public.sales
  for each row execute function private.tg_refresh_sale_search();
create trigger tg_30_search_update after update on public.sales
  for each row
  when (old.number is distinct from new.number or old.note is distinct from new.note
        or old.client_id is distinct from new.client_id or old.staff_id is distinct from new.staff_id)
  execute function private.tg_refresh_sale_search();
-- a client's search text changes with their name, email or phone (not with their stats)
create trigger tg_30_sale_search after update on public.clients
  for each row
  when (old.search is distinct from new.search or old.full_name is distinct from new.full_name)
  execute function private.tg_refresh_sale_search();
create trigger tg_30_sale_search after update on public.staff
  for each row
  when (old.display_name is distinct from new.display_name)
  execute function private.tg_refresh_sale_search();

-- every sale so far
insert into private.sale_search (sale_id, search)
select s.id, lower(concat_ws(' ', s.number, c.full_name, c.search, st.display_name, s.note))
  from public.sales s
  left join public.clients c on c.id = s.client_id
  left join public.staff st on st.id = s.staff_id;

create or replace view public.sale_list as
select s.id,
       s.number,
       s.status,
       s.location_id,
       l.name as location_name,
       s.register_id,
       r.name as register_name,
       s.session_id,
       rs.number as session_number,
       s.staff_id,
       st.display_name as staff_name,
       s.client_id,
       c.full_name as client_name,
       c.phone as client_phone,
       s.currency,
       s.item_count,
       s.subtotal,
       s.discount_total,
       s.tax_total,
       s.total,
       s.refunded_total,
       case when s.status = 'voided' then 0 else s.total - s.refunded_total end as net_total,
       s.paid_total,
       s.change_total,
       s.rounding,
       s.revision_count,
       s.completed_at,
       s.voided_at,
       s.note,
       coalesce((select array_agg(distinct i.staff_id) from public.sale_items i
                  where i.sale_id = s.id and i.staff_id is not null), '{}'::uuid[]) as seller_ids,
       coalesce((select array_agg(distinct p.method) from public.sale_payments p
                  where p.sale_id = s.id), '{}'::text[]) as payment_methods,
       coalesce((select array_agg(distinct p.currency) from public.sale_payments p
                  where p.sale_id = s.id), '{}'::text[]) as payment_currencies,
       ss.search
  from public.sales s
  join public.locations l on l.id = s.location_id
  left join public.registers r on r.id = s.register_id
  left join public.register_sessions rs on rs.id = s.session_id
  left join public.staff st on st.id = s.staff_id
  left join public.clients c on c.id = s.client_id
  left join private.sale_search ss on ss.sale_id = s.id
 where s.status not in ('held', 'cancelled')
   and private.can_see_sale(s.location_id, s.staff_id, s.status, (select private.caller()));
