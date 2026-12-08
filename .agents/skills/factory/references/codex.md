# Codex host adapter

Use this adapter instead of Antigravity's role registration, model names, and
agent invocation. Keep every pipeline transition and guardrail in SKILL.md.

## Preflight

- Confirm the GitHub CLI can access the repository, the configured base ref is
  current, and the factory's three labels exist. An issue must be in GitHub and
  labeled `factory`; a Linear issue alone cannot enter the queue. Do not copy
  non-public issue content to a public repository without authorization.
- Check the host's available agent slots and filesystem permissions before
  starting a job. The scripts need write access to the job folder, the Git
  metadata, and the job worktree. If unavailable, report the actual blocker.
- Codex desktop worktrees go under `~/.codex/worktrees/<job-id>/<repo-name>`.
  Set `FACTORY_WORKTREE_ROOT` to `~/.codex/worktrees` when creating a job, and
  call the Codex app's `create_attachment` with the checkout path immediately
  after `job advance <id> spec` creates it. A resumed job retains its stored
  worktree; do not move it by changing the environment variable.

## Roles

Read the relevant `references/agents/<role>.md` before spawning each agent.
Use `collaboration.spawn_agent` with that role's complete instructions, the
exact job header from SKILL.md, and the round/port as applicable. Agents share
the checkout and do not inherit an automatically changed working directory:
instruct each role to operate on the job worktree, and restrict writes to the
files its prompt allows. Intake must be read-only and return its complete
intake.md content; Codex does not enforce a separate read-only subagent sandbox.
The orchestrator writes the returned content verbatim to intake.md.

Use the inherited model; Antigravity's `pro`, `flash`, and `flash_lite` labels
are routing metadata, not Codex model identifiers. Do not override model or
reasoning effort unless higher-priority instructions or the user require it.
Record canonical agent IDs. To resume an idle builder use
`collaboration.followup_task`; use `send_message` for a running builder. Both
messages start with the exact job header. For an absent agent, spawn a fresh
builder and provide the resume context. Use `wait_agent` and inspect updates;
do not end the turn merely because a role runs asynchronously.

Spawn all routed reviewers concurrently up to available slots. If there are
more reviewers than slots, run them in batches. Sync each completed review and
wait for every required reviewer before deciding the next stage. Never let a
missing reviewer count as PASS. Avoid overlapping agents on the same job unless
the review stage calls for it. Reduce active jobs if slots are insufficient.

## Completion

Run the gate explicitly; the Antigravity Stop hook is not a Codex guarantee.
Before merging or other external writes, obey the user's authorization and the
host's approval policy. If approval or access is unavailable, preserve the
reviewable draft and report the blocker; never bypass a refused script or
approval. The factory never deploys.
