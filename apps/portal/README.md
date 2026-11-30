# @pharmaplex/portal

React storefront for customers and B2B buyers, served at
`pharmaplex.afroshineglobal.com` (implementation architecture, section 3).

| Path            | Holds                                                                  |
| --------------- | ---------------------------------------------------------------------- |
| `src/app/`      | router (real paths, not hash), QueryClient, API client                 |
| `src/layout/`   | `SiteShell` (header, mobile nav, cart, footer) and the site navigation |
| `src/routes/`   | one file per page: home, shop, cart, account, b2b, track, not found    |
| `src/features/` | feature code by bounded context (P0: service status only)              |

P0 gives the shell and placeholder pages, each marked with the phase that fills
it. Customer sign-in arrives in P1; catalogue, cart, checkout and B2B accounts
with the commerce phases. Controlled medicines are never listed or sold here.

```sh
pnpm --filter @pharmaplex/portal dev      # http://localhost:5174, /api proxied to :3000
pnpm --filter @pharmaplex/portal build
```

`nginx.conf` sends `index.html` for unknown paths so deep links work; the
`Dockerfile` builds the static site. Both are wired into the server in P0 step 10 and P0A.
