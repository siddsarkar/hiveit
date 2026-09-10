# CLAUDE.md

`AGENTS.md` is the operating manual for this repository: read it before changing anything.
This file holds only what is specific to running Claude Code here.

## Worktrees

Autonomous agents always cut their git worktrees into `.claude/worktrees/` inside this
checkout, never the OS temp directory. That applies to Claude Code subagents run with
worktree isolation and to the loop in `apps/agent`, whose default is
`defaultWorktreesDir()` in `apps/agent/src/workspace.ts` and whose override is
`HIVEIT_AGENT_WORKTREES_DIR`. `.gitignore` excludes the directory, so nothing there is ever
committed or picked up by the gate.
