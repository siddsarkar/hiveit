# Ticket template

The agent refuses tickets it cannot test against. A ticket it will pick up has three
parts, in this order. In Notion these are the page title, the page body, and an
"Acceptance criteria" heading with a list; as a file, the same in Markdown with front
matter.

```markdown
---
key: T-42
title: Add a byte formatter to the dashboard format helpers
priority: 2          # 0 runs first; P0..P3 in Notion
status: Ready        # only Ready tickets are picked up
tags: dashboard      # add pipeline:restricted if the change needs a person
---
Why this is wanted and where it goes. Name the module, the existing conventions to
follow, and anything the implementer cannot infer from the code.

## Acceptance criteria

- `formatBytes(1536)` returns `1.5 KB`
- `formatBytes` throws a `RangeError` for negative input
- Every case above has a test in `format.test.ts` that fails without the change
```

## What makes a criterion testable

Each line must describe something observable and say how it is observed: a return
value, a status code, an error type, a row in a table, a pixel on a screenshot. Every
criterion becomes a test the agent writes first and a claim the reviewer checks.

Good: "`POST /e` with an event missing `distinct_id` returns 400 with code
`validation_error` at path `/events/0/distinct_id`."

Not good: "Validation should be robust." "Make it fast." "Handle errors properly."
"Does the explorer need pagination?"

The agent blocks a ticket, with the reason as a comment, when it has no title, no
acceptance criteria, a criterion under four words, or a criterion that is a question.

## What the agent will not do

Anything inside the blast radius needs a person and the `pipeline:restricted` tag: a
database migration, an SDK's public API or `package.json`, the CI configuration, the
agent's own code and prompts, `AGENTS.md`, coverage ratchets, lint or build
configuration, dependencies, the container files, authentication, or API keys. A ticket
tagged that way is skipped by the autonomous loop and left Ready for a person.

Keep tickets small: one PR may change at most 30 files and 2000 lines. A ticket that
needs more is two tickets.
