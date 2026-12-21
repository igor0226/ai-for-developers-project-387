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

Tell implementers, mergers, and review fixers to scope `HK_SKIP_STEPS=project-check` to each Git command that creates a commit when the hk hook is installed. This defers the daemon-dependent check to final integration verification.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Use an **exploration subagent** to conduct any exploration required by the tickets - relevant codebase files or external documentation. Ensure the exploration subagent can save files - it should save its markdown notes in a directory outside the repo, accessible by all future subagents. This lets **implementer subagents** focus on implementation rather than exploration.

3. Create the integration branch and record its starting commit as the review base. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge, marked as closing the spec and tickets.

4. Start all ready tickets in parallel, within the available agent slots. Dispatch each ticket to a fresh **implementer subagent** on its own branch and worktree, based on the integration branch tip at dispatch. Give each implementer the ticket and the following handoff instructions:
   - Use `tdd` to implement the ticket. Run focused tests and relevant checks that work without the shared app daemons. For a behavior that needs the app daemons, tell the coordinator what to verify on the integration branch.
   - Commit and report the commit SHA, checks run, and any blockers. The dispatch commit is your base through handoff. The coordinator handles synchronization with the latest integration tip during merge.
   - Hand off after focused verification. The local code review and full `mise run check` belong to the integration phase.

5. As each implementer finishes, have a **merger subagent** merge its commit in the integration worktree, resolving conflicts there. Allow only one merge at a time. Other implementers keep working while merges proceed. Start newly unblocked tickets on the updated integration tip as soon as slots are available. Each ticket is complete when its work has been integrated.

6. Once all ticket branches are merged, run local `code-review` against the recorded base on the integration branch. Each call to `code-review` counts as one round, including both review axes. The budget is two rounds for the entire spec.
   - Stop reviewing when a round reports no actionable findings.
   - If the first round finds actionable issues, have a fresh implementer apply fixes on the integration branch and run focused checks. Use the second round if the diff changed.
   - After the second round, apply any remaining actionable fixes with focused checks and record unresolved findings. Proceed to final verification.

7. Verify the final integrated commit. Run `mise run check` for code or configuration changes and `mise run build` when production compilation or bundling changed. For documentation-only changes, run `git diff --check` between the review base and the final commit. Run the daemon-dependent checks from the integration worktree with a single owner and include any ticket-specific verification deferred in step 4. If checks require fixes, rerun the affected checks and verify the new final commit without restarting the review loop.

8. If verification passes and blocking findings are resolved, update the draft PR body, preserve closing references, post the review reports, and mark the PR ready. Without a PR, resolve the tickets through the issue tracker and report the integration branch. If verification is blocked or fails, report the remaining issues and keep the work open.

9. Clean up the worktrees whose commits are safely merged.
