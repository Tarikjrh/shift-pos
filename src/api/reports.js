import { rpc } from './client';

// ----------------------------------------------------------------------
// Reports & dashboard (see supabase/migrations/*_reports.sql). Every report runs on the
// server: run_report sorts, pages and totals; report_csv builds the CSV of the whole
// filtered result. The report catalogue (titles, columns, charts) is in
// src/sections/report/report-defs.js.
// ----------------------------------------------------------------------

export const reportKeys = {
  all: ['reports'],
  available: ['reports', 'available'],
  run: (key, params) => ['reports', 'run', key, params],
  chart: (key, params) => ['reports', 'chart', key, params],
  dashboard: (locationId) => ['reports', 'dashboard', locationId ?? 'all'],
};

/** Report keys the signed-in person may run. */
export async function fetchAvailableReports() {
  return (await rpc('available_reports')) ?? [];
}

/**
 * One page of a report.
 * params: { filters, sort, desc, offset, limit, totals: [keys] }
 * Returns { rows, total, totals }.
 */
export async function fetchReport(key, params = {}) {
  const data = await rpc('run_report', { p_report: key, p_params: params });
  return { rows: data?.rows ?? [], total: data?.total ?? 0, totals: data?.totals ?? {} };
}

/** The whole filtered result as CSV text. params: { filters, sort, desc, columns: [{ key, label, type }] } */
export async function fetchReportCsv(key, params) {
  return rpc('report_csv', { p_report: key, p_params: params });
}

/** Dashboard widgets (the parts the person may see). locationId null = every location they work at. */
export async function fetchDashboard(locationId) {
  return rpc('dashboard', { p_location_id: locationId ?? null });
}
