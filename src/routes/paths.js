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
    blank: `${ROOTS.DASHBOARD}/blank`,
    staff: `${ROOTS.DASHBOARD}/staff`,
    staffSignIns: `${ROOTS.DASHBOARD}/staff/sign-ins`,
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
    settings: {
      root: `${ROOTS.DASHBOARD}/settings`,
      business: `${ROOTS.DASHBOARD}/settings/business`,
      currencies: `${ROOTS.DASHBOARD}/settings/currencies`,
      locations: `${ROOTS.DASHBOARD}/settings/locations`,
      roles: `${ROOTS.DASHBOARD}/settings/roles`,
      tills: `${ROOTS.DASHBOARD}/settings/tills`,
      taxes: `${ROOTS.DASHBOARD}/settings/taxes`,
    },
  },
};
