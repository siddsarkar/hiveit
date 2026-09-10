---
key: T-1
title: Add a byte formatter to the dashboard format helpers
priority: 2
status: Ready
tags: dashboard
---
The event explorer will soon show payload sizes, and the dashboard's format helpers
(`apps/dashboard/src/lib/format.ts`) have no way to render a byte count. Add one next to
`formatCompact`, following the same conventions (Intl-based, en-US, no dependencies), and
export it from the same module.

## Acceptance criteria

- `formatBytes(0)` returns `0 B` and `formatBytes(999)` returns `999 B`
- `formatBytes(1536)` returns `1.5 KB` and `formatBytes(1048576)` returns `1 MB`, using 1024-based units up to TB
- `formatBytes` throws a `RangeError` for negative or non-finite input
- Every case above is covered by tests in `apps/dashboard/src/lib/format.test.ts` that fail without the change
