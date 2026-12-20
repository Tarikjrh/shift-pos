# Shift POS

All-in-one, multi-tenant point of sale: web + Electron, backed by Supabase.

See [docs/PLAN.md](docs/PLAN.md) for the product spec and build phases.

## Setup

Requires Node >= 22.12 and yarn.

```sh
cp .env.example .env.local   # fill in Supabase URL + anon key
yarn install
yarn dev                     # http://localhost:3030
```

## Scripts

| Command | |
|---|---|
| `yarn dev` | Dev server |
| `yarn build` | Production build to `dist/` |
| `yarn lint` / `yarn lint:fix` | ESLint |
| `yarn fm:fix` | Prettier |
