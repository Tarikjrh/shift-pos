-- =============================================================================
-- Shift POS: phase 8 fix — payroll runs no longer get a $0 line for hourly staff
-- with nothing in the period. A run takes everyone on a salary (active), and
-- anyone with closed shifts, commissions or adjustments in it (as before).
-- =============================================================================

create or replace function private.calculate_payroll_run(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_dec integer := private.base_decimals();
  v_rates jsonb := private.rates_snapshot();
  v_rule jsonb;
  v_fraction numeric;
  v_end timestamptz;
  v_person record;
  v_pay public.staff_pay;
  v_days jsonb;
  v_split jsonb;
  v_line public.payroll_lines;
  v_calc jsonb;
  v_amounts jsonb;
  v_comm numeric;
  v_bonus numeric;
  v_ded numeric;
  v_adv numeric;
  v_kept uuid[] := '{}';
begin
  select * into v_run from public.payroll_runs where id = p_run_id and deleted_at is null for update;
  if v_run.id is null then
    raise exception using errcode = 'P0002', message = 'That payroll run doesn''t exist.';
  end if;
  if v_run.status <> 'draft' then
    raise exception using errcode = '22023', message = 'Only a draft payroll run can be recalculated.';
  end if;

  select jsonb_build_object('period', overtime_period, 'after_hours', overtime_after_hours,
                            'multiplier', overtime_multiplier)
    into v_rule from public.business where singleton;
  v_fraction := private.month_fraction(v_run.period_start, v_run.period_end);
  v_end := private.local_start(v_run.period_end + 1);

  -- claims: nothing paid twice, nothing left behind
  perform set_config('shiftpos.payroll', 'on', true);
  update public.commission_entries set payroll_run_id = null
   where payroll_run_id = p_run_id and earned_at >= v_end;
  update public.commission_entries set payroll_run_id = p_run_id
   where payroll_run_id is null and earned_at < v_end;
  perform set_config('shiftpos.payroll', 'off', true);

  update public.pay_adjustments set payroll_run_id = null
   where payroll_run_id = p_run_id and deleted_at is null and effective_on > v_run.period_end;
  update public.pay_adjustments set payroll_run_id = p_run_id
   where payroll_run_id is null and deleted_at is null and effective_on <= v_run.period_end;

  for v_person in
    select s.id, s.display_name
      from public.staff s
     where s.deleted_at is null
       and ((s.status = 'active' and exists (select 1 from public.staff_pay sp
                                              where sp.staff_id = s.id and sp.deleted_at is null
                                                and sp.pay_type = 'salary'))
            or exists (select 1 from public.commission_entries c where c.payroll_run_id = p_run_id and c.staff_id = s.id)
            or exists (select 1 from public.pay_adjustments a
                        where a.payroll_run_id = p_run_id and a.staff_id = s.id and a.deleted_at is null)
            or exists (select 1 from public.time_entries t
                        where t.staff_id = s.id and t.deleted_at is null and t.clock_out is not null
                          and t.clock_in >= private.local_start(v_run.period_start) and t.clock_in < v_end))
     order by s.display_name
  loop
    v_pay := null;
    select * into v_pay from public.staff_pay where staff_id = v_person.id and deleted_at is null;

    select coalesce(jsonb_agg(jsonb_build_object('date', day, 'minutes', minutes) order by day), '[]'::jsonb)
      into v_days
      from (select private.local_date(t.clock_in) as day,
                   sum(private.worked_minutes(t.clock_in, t.clock_out, t.breaks)) as minutes
              from public.time_entries t
             where t.staff_id = v_person.id and t.deleted_at is null and t.clock_out is not null
               and t.clock_in >= private.local_start(v_run.period_start) and t.clock_in < v_end
             group by 1) d;
    v_split := private.split_overtime(v_days, v_rule ->> 'period', (v_rule ->> 'after_hours')::numeric);

    select coalesce(sum(amount), 0) into v_comm
      from public.commission_entries where payroll_run_id = p_run_id and staff_id = v_person.id;
    select coalesce(sum(amount_base) filter (where kind = 'bonus'), 0),
           coalesce(sum(amount_base) filter (where kind = 'deduction'), 0),
           coalesce(sum(amount_base) filter (where kind = 'advance'), 0)
      into v_bonus, v_ded, v_adv
      from public.pay_adjustments
     where payroll_run_id = p_run_id and staff_id = v_person.id and deleted_at is null;

    v_line := null;
    select * into v_line from public.payroll_lines
     where run_id = p_run_id and staff_id = v_person.id and deleted_at is null;

    v_calc := private.pay_line(jsonb_build_object(
      'pay_type', coalesce(v_pay.pay_type, 'none'), 'salary', v_pay.salary, 'hourly_rate', v_pay.hourly_rate,
      'overtime_rate', v_pay.overtime_rate, 'multiplier', v_rule -> 'multiplier', 'month_fraction', v_fraction,
      'regular_minutes', v_split -> 'regular', 'overtime_minutes', v_split -> 'overtime',
      'base_pay_manual', v_line.base_pay_manual, 'commissions', v_comm, 'bonuses', v_bonus,
      'deductions', v_ded, 'advances', v_adv, 'decimals', v_dec));
    v_amounts := private.split_pay((v_calc ->> 'net')::numeric, coalesce(v_pay.pay_split, '[]'::jsonb), v_rates, v_dec);

    if v_line.id is null then
      insert into public.payroll_lines (run_id, staff_id) values (p_run_id, v_person.id)
      returning * into v_line;
    end if;
    update public.payroll_lines
       set pay_type = coalesce(v_pay.pay_type, 'none'), salary = v_pay.salary, hourly_rate = v_pay.hourly_rate,
           overtime_rate = (v_calc ->> 'overtime_rate')::numeric, pay_split = coalesce(v_pay.pay_split, '[]'::jsonb),
           month_fraction = v_fraction,
           regular_minutes = (v_split ->> 'regular')::numeric, overtime_minutes = (v_split ->> 'overtime')::numeric,
           base_pay = (v_calc ->> 'base_pay')::numeric, hours_pay = (v_calc ->> 'hours_pay')::numeric,
           overtime_pay = (v_calc ->> 'overtime_pay')::numeric, commissions = (v_calc ->> 'commissions')::numeric,
           bonuses = (v_calc ->> 'bonuses')::numeric, deductions = (v_calc ->> 'deductions')::numeric,
           advances = (v_calc ->> 'advances')::numeric, gross = (v_calc ->> 'gross')::numeric,
           net = (v_calc ->> 'net')::numeric, amounts = v_amounts
     where id = v_line.id;
    v_kept := v_kept || v_line.id;
  end loop;

  -- people no longer in the run
  if exists (select 1 from public.payroll_lines
              where run_id = p_run_id and deleted_at is null and not (id = any (v_kept))) then
    perform private.begin_system_action();
    update public.payroll_lines set deleted_at = now()
     where run_id = p_run_id and deleted_at is null and not (id = any (v_kept));
    perform private.end_system_action();
  end if;

  update public.payroll_runs r
     set rates = v_rates, overtime_rule = v_rule, currency = private.base_currency(), calculated_at = now(),
         staff_count = (select count(*) from public.payroll_lines l where l.run_id = r.id and l.deleted_at is null),
         gross_total = (select coalesce(sum(gross), 0) from public.payroll_lines l
                         where l.run_id = r.id and l.deleted_at is null),
         net_total = (select coalesce(sum(net), 0) from public.payroll_lines l
                       where l.run_id = r.id and l.deleted_at is null),
         totals = (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount', amount)
                                            order by currency), '[]'::jsonb)
                     from (select a ->> 'currency' as currency, sum((a ->> 'amount')::numeric) as amount
                             from public.payroll_lines l, jsonb_array_elements(l.amounts) a
                            where l.run_id = r.id and l.deleted_at is null
                            group by 1) t)
   where r.id = p_run_id;
end;
$$;

revoke all on function private.calculate_payroll_run(uuid) from public, anon, authenticated;
