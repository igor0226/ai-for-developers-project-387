# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Automated intake

The automatic `issues: opened` workflow applies exactly one category label (`bug` or `enhancement`) and one state label:

- `needs-info` when it posts specific, actionable questions to the reporter.
- `needs-triage` when no clarification is needed and a maintainer should evaluate the issue.

It does not automatically apply `ready-for-agent`, `ready-for-human`, or `wontfix`; those states require additional human triage actions.

`agent-created` is an origin label, not a triage role. Apply it when an agent creates an issue. Also include `<!-- agent-created -->` in the body at creation: GitHub's `opened` event can arrive before `gh issue create --label` adds the label.
