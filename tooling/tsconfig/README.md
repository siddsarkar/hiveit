# @hiveit/tsconfig

Shared `tsconfig` bases.

- `base.json` — strictness and language level shared by every package.
- `node.json` — Node.js runtime packages (`apps/api`). Relative imports carry the `.ts`
  extension; `rewriteRelativeImportExtensions` turns them into `.js` on emit, and
  `erasableSyntaxOnly` guarantees the source also runs unbuilt under Node's native type
  stripping (`node src/index.ts`), which is what `pnpm dev` uses.
