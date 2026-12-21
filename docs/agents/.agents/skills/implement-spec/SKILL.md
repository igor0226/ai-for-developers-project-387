---
name: implement-spec
description: "Implement the result of /to-spec and /to-tickets in code."
disable-model-invocation: true
---

You have been provided a spec. This spec should have tickets associated with it, describing how to implement the spec.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved the way the issue tracker closes work.

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

Delegate all hands-on work, including debugging, to subagents, each started with a fresh context window.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in the background where possible for maximum concurrency.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Use an **exploration subagent** to conduct any exploration required by the tickets - relevant codebase files or external documentation. Ensure the exploration subagent can save files - it should save its markdown notes in a directory outside the repo, accessible by all future subagents. This lets **implementer subagents** focus on implementation rather than exploration.

3. Use the existing integration branch if resuming a draft PR for the spec. Use its merge base with the PR base branch as the review base. For a new integration branch, record its starting commit as the review base. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge, marked as closing the spec and tickets.

4. Start all ready tickets in parallel, within the available agent slots. Assign each ticket its own branch named `agent/spec-<spec-number>/ticket-<ticket-number>` and its own worktree. Check `origin` for that branch before dispatch. If its published tip is already included in the integration branch, count the ticket as integrated. Otherwise, resume from its published tip or start from the current integration tip for a new ticket branch. Give each fresh **implementer subagent** the ticket and the following handoff instructions:
   - Use `tdd` and run the relevant checks in your own worktree. Commit and push meaningful checkpoints as you go (`git push --set-upstream origin HEAD`). Push the latest commit before starting the full `mise run check` so a timeout during verification leaves the changes on `origin`.
   - Finish verification, push the final commit, and report the remote branch, commit SHA, check results, and blockers. Use fast-forward pushes. If verification or a push fails, report it and identify the last confirmed remote SHA, if any. Local code review belongs to the integration phase.

5. As each implementer hands off a verified, published commit, have a **merger subagent** fetch the ticket branch from `origin` and merge the reported SHA in the integration worktree, resolving conflicts there. Allow only one merge at a time. Push the updated integration branch before reporting the merge complete. Other implementers keep working while merges proceed. Start newly unblocked tickets on the updated integration tip as soon as slots are available.

6. Once all ticket branches are merged, run local `code-review` against the recorded base on the integration branch. Each call to `code-review` counts as one round, including both review axes. The budget is two rounds for the entire spec.
   - Stop reviewing when a round reports no actionable findings.
   - If the first round finds actionable issues, have a fresh implementer apply fixes on the integration branch, run focused checks, and push the fix commits before handoff. Use the second round if the diff changed.
   - After the second round, apply any remaining actionable fixes with focused checks, push the fixes, and record unresolved findings. Proceed to final verification.

7. Verify the final integrated commit from the integration worktree. Run `mise run check` for code or configuration changes and `mise run build` when production compilation or bundling changed. For documentation-only changes, run `git diff --check` between the review base and the final commit. If checks require fixes, rerun the affected checks and verify the new final commit without restarting the review loop.

8. If verification passes and blocking findings are resolved, update the draft PR body, preserve closing references, post the review reports, and mark the PR ready. Without a PR, resolve the tickets through the issue tracker and report the integration branch. If verification is blocked or fails, report the remaining issues and keep the work open.

9. Clean up the worktrees whose commits are on the published integration branch. Keep the remote ticket branches until the spec is merged or otherwise resolved.
