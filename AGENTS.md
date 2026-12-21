# Agent instructions

Read and follow [`docs/agents/AGENTS.md`](docs/agents/AGENTS.md) for the application toolchain, codebase conventions, verification commands, and agent-skill configuration.

## Worktree ports

The main checkout uses ports `5173` for the frontend and `8081` for the backend. Mise assigns ports to each linked worktree. Run `mise daemons ls --json` from your worktree to see its ports. To choose another port, [override the daemon in that worktree's `mise.local.toml`](README.md#параллельная-работа-в-git-worktree).
