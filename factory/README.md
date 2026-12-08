# HausMausBot Software Factory — Operator Guide

An issue-to-PR pipeline for **Google Antigravity and Codex** with a zero-Python
Node.js spine (`factory/bin/`). Label a GitHub issue `factory`, run
`/factory run`, and host subagents take it through intake, spec, build,
checks, parallel review, and approval in an isolated git worktree.

---

## 1. Choosing Task Source & Delivery Mode

Configure `tracker.type` and `delivery.mode` in `factory/config.json` (or
override per run with `FACTORY_TRACKER` / `FACTORY_DELIVERY`):

| `tracker.type` | Task source | Requirements |
| :--- | :--- | :--- |
| `local` *(default)* | Markdown files in `factory/local-issues/*.md` or inline `/factory <text>` | None — 100% local |
| `linear` | Linear issues labeled `factory` (optionally filtered by `tracker.linear.team`) | `LINEAR_API_KEY` env var |
| `github` | GitHub issues labeled `factory` | `gh` CLI authenticated (`gh repo set-default origin`) |

| `delivery.mode` | How finished work is delivered |
| :--- | :--- |
| `local` *(default)* | Commits on local branch `factory/<job-id>` (no push / no PR). Parks in `needs-human` for you to run & verify locally (or auto-merges into local `main` if `delivery.local_auto_merge: true`). |
| `github-pr` | Pushes `factory/<job-id>`, opens a draft PR, and merges via `gh pr merge` on `APPROVE`. |

Quick verification:
```bash
bash factory/checks.sh
./factory/bin/job queue
```

---

## 2. Everyday Commands

In Codex, invoke the `factory` skill and follow its Codex adapter. Codex desktop
jobs use `FACTORY_WORKTREE_ROOT=~/.codex/worktrees` and attach the resulting
checkout to the chat. The host's permissions and approval rules still apply.
GitHub CLI network access and authentication are required by the job scripts.

| Command | What it does |
| :--- | :--- |
| `/factory run` | Drains every open `factory`-labeled issue (up to `concurrency` at once) and resumes any interrupted jobs. |
| `/factory run 42` | Runs or resumes just issue `#42`. |
| `/factory status` | Summarizes active jobs and anything waiting on you. |
| `/factory what needs me?` | Lists `needs-human` PRs (with the approver's question) and `needs-info` issues. |
| `/factory on #42, use the existing modal instead of a new drawer` | Saves your feedback as `feedback-<k>.md` and sends an escalated job back to the builder for a fresh round. |
| `/factory reject #42 because we're deferring this` | Closes the PR, posts the reason on the issue, removes factory labels, and marks the job `rejected`. |
| `/factory add a keyboard shortcut to toggle the sidebar` | Files a new `factory`-labeled GitHub issue and starts it immediately. |

To **approve** an escalated (`factory:needs-human`) PR, just merge it on GitHub.
The next `/factory run` detects the merge and cleans up the worktree.

---

## 3. How to Use It Efficiently

### Write small, concrete issues
The single biggest lever for speed and quality is issue scope. Intake will
rescope oversized issues, but you save a round by filing focused tickets:

- **One PR per issue:** Aim for a change you could review in 5 minutes.
- **State the observable outcome:** What should happen, where in the app, and any
  edge cases you care about.
- **Name constraints up front:** e.g., "don't add new dependencies", "follow
  `DESIGN.md` tokens", "keep backward compatibility with existing config".
- **Skip implementation micromanagement:** Let `spec-writer` inspect the codebase
  and pick exact file paths.

### Let routing save you time and tokens
Intake tags each accepted issue with `risk` (`low` / `medium` / `high`) and
`surfaces` (`ui`, `security`, or `none`). `factory/bin/route` maps that to the
minimum reviewer set and model tier in `factory/config.json`:

| Intake classification | Reviewers spawned | Model tier |
| :--- | :--- | :--- |
| `low` risk, no surfaces | `reviewer-code` | `flash_lite` |
| `medium` risk | `reviewer-code` | `flash` |
| `high` risk | `reviewer-code` | `pro` |
| `+ ui` surface | `reviewer-ux`, `reviewer-ui` | `flash`, `flash_lite` |
| `+ security` surface | `reviewer-security` | `pro` |

In Antigravity, `intake`, `spec-writer`, `builder`, and `approver` run on
`pro`. Codex inherits its session model; the tiers in the table are Antigravity
routing metadata. Codex intake follows a read-only role instruction, rather
than an independently enforced read-only subagent sandbox.

### Know what auto-merges vs. what escalates
- **Auto-merged (`APPROVE`):** Low-surprise changes that pass `checks.sh`, pass
  all routed reviews, and meet every spec criterion. `factory/bin/job merge`
  syncs with `origin/main`, re-runs `checks.sh`, and merges via `gh pr merge`.
- **Escalated to you (`ESCALATE` → `factory:needs-human`):**
  - Auth, permissions, tool allowlists, Electron preload/IPC, or sandbox changes
  - Electron packaging, deploy, Cloudflare workers, or CI config
  - Stored data/schema migrations or new `package.json` dependencies
  - Product/UX judgment calls, blocked builds, merge conflicts, or exhausted rounds (`max_rounds: 3`)

### Batch & walk away (or automate with `/schedule`)
- Label 3–5 well-scoped issues `factory` and run `/factory run` once — the
  orchestrator runs `concurrency` jobs in parallel and backfills slots as each
  finishes.
- If a session dies, restarts, or compacts, just run `/factory run` again. All
  state lives in `factory/jobs/<job-id>/`, so every job resumes from its exact
  stage.
- For hands-off operation, use Antigravity's `/schedule` command to periodically
  trigger `/factory run` on a cron schedule.

---

## 4. Monitoring & Inspection

### Local Dashboard (zero Python)
```bash
./factory/bin/dashboard
```
Open `http://127.0.0.1:8000/dashboard.html`. Each card shows the issue, PR,
per-round gate and reviewer chips, and elapsed time. Click any card to skim the
`## Summary` bullets at the top of `intake.md`, `spec.md`, `build.md`,
`checks.md`, `review-*.md`, and `decision.md`.

### Terminal Quick Checks
```bash
./factory/bin/job queue        # See what is new, running, waiting, or held
./factory/bin/job summary      # Table of all jobs, stages, PRs, and elapsed time
```

---

## 5. Key Files & Tuning

| File | Purpose |
| :--- | :--- |
| `factory/config.json` | Tune `concurrency`, `max_rounds`, `merge_method` (`merge` / `squash` / `rebase`), model routing, and `protected_paths`. |
| `factory/checks.sh` | Deterministic gate (`pnpm lint`, `pnpm typecheck`, `vitest run --changed origin/main`). Runs from the main checkout so a job branch cannot weaken its own checks. |
| `.agents/skills/factory/SKILL.md` | Shared orchestrator workflow and host adapters. |
| `.agents/skills/factory/references/agents/*.md` | The 8 role prompts — edit these to tighten review checklists or escalation rules for HausMausBot. |
| `.agents/hooks.json` | `Stop` hook running `factory/bin/gate --hook` as a nudge if the builder tries to finish with failing checks. |
| `factory/jobs/` (gitignored) | Local runtime state and markdown artifacts for every job. Delete a job's folder if you want to re-run a rejected issue from scratch. |
| `.worktrees/` (gitignored) | Per-job git worktrees (`factory/<job-id>`). Cleaned up automatically when a job merges or is rejected. |
