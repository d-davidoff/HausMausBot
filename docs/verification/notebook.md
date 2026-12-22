# Notebook handoff and retries

## User path

A person opens a Math exercise on a laptop, opens its notebook on a paired tablet, writes an attempt and asks for a check. Switching the laptop to Latin must not redirect the attempt. A retry of an accepted attempt must not create another message; a correction is a new reply to the same exercise.

## Run

```sh
OMB_UI_E2E=1 pnpm exec vitest run scripts/testing/notebook-reliability.ui.e2e.test.ts
```

The test calls `launchVerificationServer`, the same isolated fake-engine launcher as `node --experimental-strip-types scripts/control-omb.ts launch`. It uses the returned fixture URL explicitly and closes the fixture and its temporary data on completion. It mounts the real chat and notebook renderer through an isolated Vite proxy and launches two separate headless browser sessions. It creates two synthetic signed-in members, two synthetic subject conversations and an image-capable fake engine. The default UI browser helper uses an installed agent-browser and Chrome or provisions its pinned test tools. `OMB_AGENT_BROWSER_PATH` and `AGENT_BROWSER_EXECUTABLE_PATH` can select existing binaries.

The laptop opens the Math message's **Solve on iPad** menu and the tablet follows the generated invitation link. The test switches the laptop to Latin, writes on the tablet and drops the first acknowledgement after the server returns `202`. It checks that one image reply reached Math and that the actual PNG bytes and exercise context reached the fake engine. After reload, **Retry sending** returns the existing attempt; a correction produces a second reply and synthetic tutor response. The test checks the image renders in the Math chat and the Latin transcript is unchanged.

The same tablet browser then exercises an invalid invitation, a wrong member, same-tab invitation switching, separate member drafts and session revocation. A server rejection must not create an additional message. Two signed-in members are represented by synthetic session records; no real user, model or family data is used. The test follows the invitation link; it does not scan a physical QR code or measure iPad Pencil behavior.

## Evidence

On success the test prints the fixture log path and writes `result.json` and `math-conversation.png` under `.omb-scratch/verification-evidence/notebook-reliability/`. `result.json` contains the exact fixture URL, exercised checks, reply targets, and the `control:omb wait` and `messages` results. Set `OMB_NOTEBOOK_EVIDENCE_DIR` to retain them elsewhere. The fixture data directory is removed at cleanup; the launcher retains its server log.

The scripted tutor's reply proves message and image transport, not handwriting recognition or feedback quality. Run the separate family iPad evaluation for those observations.

## Recorded verification

The isolated two-browser scenario passed, as did the focused notebook suite (29 tests), lint, typecheck and the translation check. Verification also exposed a same-tab invitation switching race; regression coverage was added for both switching links and a delayed earlier response.

The broader `pnpm exec vitest run --changed origin/main --passWithNoTests` run reported failures in multiple other server suites and was stopped before completion after unusually long test durations. It does not establish a passing repository-wide changed-test result.
