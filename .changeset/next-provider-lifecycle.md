---
"@hiveit/browser": minor
"@hiveit/next": minor
---

Make the Next.js integration survive a real app build and React's render discards.

- `@hiveit/browser`: `hiveit()` takes `start: false`, and the client gains `start()` and
  `stop()`, so creation and page wiring can be separate steps. A restart does not send a second
  load `$pageview`.
- `@hiveit/next`: `HiveitProvider` creates the client in render but attaches it in an effect,
  so a discarded render (hydration recovery, Strict Mode) leaves no listeners behind and clicks
  are captured once. The pageview tracker sits in its own Suspense boundary, which `next build`
  requires for `useSearchParams`.
- `@hiveit/next`: `createHiveitRoute` accepts `undefined` for `target` and `apiKey` and checks
  them on the first request instead of at import, because `next build` evaluates route modules
  without the deployment's environment. A misconfigured route answers `500 not_configured`.
- `@hiveit/next/client` re-exports the `Properties` type.
