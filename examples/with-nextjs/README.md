# with-nextjs

hiveit in a Next.js App Router app. Three pieces, each in the place the SDK docs say it goes:

| File | What it shows |
| --- | --- |
| `src/app/api/hiveit/e/route.ts` | The proxy route. Browsers post to this app; the route forwards to hiveit with the write key. |
| `src/app/layout.tsx` | `HiveitProvider` once, at the root: `$pageview` on every App Router navigation and click autocapture. |
| `src/components/*.tsx` | `useAnalytics()` for `track`, `identify` and `reset` from client components. |
| `src/app/actions.ts` | A server action that records `order_placed` with `@hiveit/next/server` and flushes before responding. |

## Run it

From the repository root, with the stack up (`docker compose up -d --build`):

```sh
cp examples/with-nextjs/.env.example examples/with-nextjs/.env.local
# put a write key in HIVEIT_WRITE_KEY (create a project at http://localhost:3000 or with the admin API)
pnpm --filter @hiveit/example-with-nextjs dev      # http://localhost:3002
```

Then click around: the home page tracks two explicit events and identifies a user, the pricing
page navigates client-side and places an order through the server action. Every event shows
up in the dashboard's event explorer at http://localhost:3000 within a few seconds.

`pnpm --filter @hiveit/example-with-nextjs build` proves the app builds without the
environment variables: the route only checks them on the first request.

## Outside the monorepo

Replace the `workspace:^` dependency with the published package:

```sh
npm install @hiveit/next
```

Nothing else changes.
