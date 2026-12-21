# Shared AI workflow admission

Call `ai-workflow-admission.yml` before running either AI workflow:

```yaml
jobs:
  admission:
    uses: ./.github/workflows/ai-workflow-admission.yml
    with:
      workflow: review # or qa
    permissions:
      contents: read
      pull-requests: write

  run-ai:
    needs: admission
    if: needs.admission.outputs.eligible == 'true'
    # Run the model only after admission has reserved its attempt.
```

The reusable workflow admits `opened`, `synchronize`, and `ready_for_review`
events for PRs that are ready for review. It also accepts explicit `/ai-review`
or `/ai-qa` commands in new PR conversation or review comments once the PR is
ready. Admission checks the current draft status through the GitHub API before
reserving an attempt, so drafts use no budget. It rejects untrusted or bot
actors, non-PR issues, and fork PRs. The `workflow` input selects the command.
Each PR has a separate budget of ten attempts for `review` and ten for `qa`.

The caller needs `pull-requests: write` so admission can create and update its
hidden budget comment.

The admission job serializes reads and reservations per workflow kind and PR.
Do not move reservation into the caller's model job or invoke the model before
`eligible` is true. A successful output includes the current `number`,
`head_sha`, `head_ref`, current PR `base_sha`, reserved `attempt`, and `budget`.
Attempt markers are hidden PR comments and are updated before this workflow
reports success; a cancelled or timed-out downstream model run therefore
remains charged.
