# @hiveit/next

## 1.1.1

### Patch Changes

- [#15](https://github.com/siddsarkar/hiveit/pull/15) [`8274ecb`](https://github.com/siddsarkar/hiveit/commit/8274ecb4a777457fc2ef808d64030aecdb40a8af) Thanks [@siddsarkar](https://github.com/siddsarkar)! - Published through npm trusted publishing (OIDC) instead of a long-lived automation token.
  No code changes.
- Updated dependencies [[`8274ecb`](https://github.com/siddsarkar/hiveit/commit/8274ecb4a777457fc2ef808d64030aecdb40a8af)]:
  - @hiveit/core@1.1.1
  - @hiveit/browser@1.1.1

## 1.1.0

### Minor Changes

- [#11](https://github.com/siddsarkar/hiveit/pull/11) [`8f930bc`](https://github.com/siddsarkar/hiveit/commit/8f930bc813e47338b6469521a1339fd1e9d8c9f7) Thanks [@siddsarkar](https://github.com/siddsarkar)! - Make the Next.js integration survive a real app build and React's render discards.
  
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

### Patch Changes

- Updated dependencies [[`8f930bc`](https://github.com/siddsarkar/hiveit/commit/8f930bc813e47338b6469521a1339fd1e9d8c9f7)]:
  - @hiveit/browser@1.1.0
  - @hiveit/core@1.1.0
