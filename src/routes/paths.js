// ----------------------------------------------------------------------

const ROOTS = {
  AUTH: '/auth',
  DASHBOARD: '/dashboard',
};

// ----------------------------------------------------------------------

export const paths = {
  page403: '/error/403',
  page404: '/error/404',
  page500: '/error/500',
  setup: '/setup',
  till: '/till',
  pos: '/pos',
  // AUTH
  auth: {
    signIn: `${ROOTS.AUTH}/sign-in`,
    signUp: `${ROOTS.AUTH}/sign-up`,
    verify: `${ROOTS.AUTH}/verify`,
    resetPassword: `${ROOTS.AUTH}/reset-password`,
    updatePassword: `${ROOTS.AUTH}/update-password`,
  },
  // DASHBOARD
  dashboard: {
    root: ROOTS.DASHBOARD,
    staff: `${ROOTS.DASHBOARD}/staff`,
    staffSignIns: `${ROOTS.DASHBOARD}/staff/sign-ins`,
    staffTime: `${ROOTS.DASHBOARD}/staff/time`,
    staffCommissions: `${ROOTS.DASHBOARD}/staff/commissions`,
    staffCommissionRules: `${ROOTS.DASHBOARD}/staff/commissions/rules`,
    staffPayroll: `${ROOTS.DASHBOARD}/staff/payroll`,
    staffPayrollRun: (id) => `${ROOTS.DASHBOARD}/staff/payroll/runs/${id}`,
    staffPayAdjustments: `${ROOTS.DASHBOARD}/staff/payroll/adjustments`,
    products: {
      root: `${ROOTS.DASHBOARD}/products`,
      new: `${ROOTS.DASHBOARD}/products/new`,
      edit: (id) => `${ROOTS.DASHBOARD}/products/${id}`,
      categories: `${ROOTS.DASHBOARD}/products/categories`,
      brands: `${ROOTS.DASHBOARD}/products/brands`,
    },
    inventory: {
      root: `${ROOTS.DASHBOARD}/inventory`,
      movements: `${ROOTS.DASHBOARD}/inventory/movements`,
      adjustments: `${ROOTS.DASHBOARD}/inventory/adjustments`,
      newAdjustment: `${ROOTS.DASHBOARD}/inventory/adjustments/new`,
      transfers: `${ROOTS.DASHBOARD}/inventory/transfers`,
      newTransfer: `${ROOTS.DASHBOARD}/inventory/transfers/new`,
      transfer: (id) => `${ROOTS.DASHBOARD}/inventory/transfers/${id}`,
      editTransfer: (id) => `${ROOTS.DASHBOARD}/inventory/transfers/${id}/edit`,
      counts: `${ROOTS.DASHBOARD}/inventory/counts`,
      count: (id) => `${ROOTS.DASHBOARD}/inventory/counts/${id}`,
    },
    expenses: {
      root: `${ROOTS.DASHBOARD}/expenses`,
      recurring: `${ROOTS.DASHBOARD}/expenses/recurring`,
      categories: `${ROOTS.DASHBOARD}/expenses/categories`,
    },
    reports: {
      root: `${ROOTS.DASHBOARD}/reports`,
      report: (key) => `${ROOTS.DASHBOARD}/reports/${key}`,
    },
    sales: {
      root: `${ROOTS.DASHBOARD}/sales`,
      detail: (id) => `${ROOTS.DASHBOARD}/sales/${id}`,
    },
    clients: {
      root: `${ROOTS.DASHBOARD}/clients`,
      detail: (id) => `${ROOTS.DASHBOARD}/clients/${id}`,
    },
    purchasing: {
      root: `${ROOTS.DASHBOARD}/purchasing`,
      newOrder: `${ROOTS.DASHBOARD}/purchasing/orders/new`,
      order: (id) => `${ROOTS.DASHBOARD}/purchasing/orders/${id}`,
      editOrder: (id) => `${ROOTS.DASHBOARD}/purchasing/orders/${id}/edit`,
      suppliers: `${ROOTS.DASHBOARD}/purchasing/suppliers`,
      supplier: (id) => `${ROOTS.DASHBOARD}/purchasing/suppliers/${id}`,
      reorder: `${ROOTS.DASHBOARD}/purchasing/reorder`,
      returns: `${ROOTS.DASHBOARD}/purchasing/returns`,
      newReturn: `${ROOTS.DASHBOARD}/purchasing/returns/new`,
    },
    settings: {
      root: `${ROOTS.DASHBOARD}/settings`,
      business: `${ROOTS.DASHBOARD}/settings/business`,
      currencies: `${ROOTS.DASHBOARD}/settings/currencies`,
      locations: `${ROOTS.DASHBOARD}/settings/locations`,
      roles: `${ROOTS.DASHBOARD}/settings/roles`,
      tills: `${ROOTS.DASHBOARD}/settings/tills`,
      hardware: `${ROOTS.DASHBOARD}/settings/hardware`,
      taxes: `${ROOTS.DASHBOARD}/settings/taxes`,
      errors: `${ROOTS.DASHBOARD}/settings/errors`,
    },
  },
};
