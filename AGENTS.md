# open-bonk

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues using the gh CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the standard Matt Pocock triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: root `GLOSSARY.md` and `docs/adr/`, created lazily when terms or decisions are resolved. See `docs/agents/domain.md`.

## Delivery workflow

Work directly on main for Open Bonk. Do not create branches or worktrees unless Jerome explicitly requests an exception. Preserve unrelated changes and keep main playable; commit and push each verified vertical ticket as soon as it is ready so Jerome can see progress without waiting for the whole spec.

Verify each playable increment in a real browser on Windows through the available computer/browser controls, with reproducible automated checks. Use Skydive if it is available and authorized; otherwise use the supported browser controls. Do not equate injected controller events with physical controller verification. Record visible evidence and performance results; do not mark the live acceptance complete without evidence.
