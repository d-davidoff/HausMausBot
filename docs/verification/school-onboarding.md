# School onboarding verification

Use [the isolated fixture](README.md) with a fake provider. Run all browser and mutation checks against the fixture URL.

## Automated checks

```sh
pnpm exec vitest run server/host/school-onboarding.test.ts server/host/school-onboarding-generator.test.ts server/routes/school-onboarding.test.ts src/components/school src/components/widget/WidgetMessage.test.ts src/components/HelperIntro.test.ts src/lib/default-bot.test.ts src/lib/widget-text.test.ts server/wire.test.ts
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm check:layers
pnpm check:contrast
```

The focused tests cover the assistant-only review, AI and manual choices, pause and resume, current-review confirmation, safe defaults, kept tutor customization, archive and restore, and rollback after a failed archive. The route tests check the owner/admin and Team Cloud boundaries and the absence of a direct save endpoint.

## Browser check

Start a fixture with `node --experimental-strip-types scripts/control-omb.ts ui launch --entry threads`. Follow [the browser commands](chat-ui.md) using the returned handle. The seeded Chief of Staff may be called **Fixture Starter**.

1. Open **Set up school**. Confirm that country has no default, grade is next, and school name is optional on first run. Choose **Start with School Assistant** and verify that it opens a review before creating anything.
2. Return to the form, enter synthetic country, grade, and school name information, and choose **Continue without suggestions**. Enter a subject and leave school type empty. Choose **Do this later**, then **Resume school setup**. The subjects step and the typed subject should return.
3. Review the changes, confirm, then open the subject tutor from the ready card. Check its study material, topic, and practice shortcuts. The first two generate editable drafts. Practice sends a turn.
4. In Manage, remove a tutor and check that the review says its chats are kept. Confirm, then add the same subject back and check that the tutor opens its existing chat. An interrupted save should restore visibility and leave the previous setup intact.
5. Turn off School with `control-omb ui flag --set features.experience=default`. The open setup card and entry disappear and the created helpers remain accessible. Check the flow with the keyboard in Midnight and Daylight at desktop and phone widths.

For scripted suggestions or tutor text, set `FAKE_CLAUDE_TEXT_ROUTES` before launch. The unconfigured fake provider exercises the fallback.

## Acceptance still needed

Try a real provider with synthetic U.S. elementary and German secondary examples. Observe a parent finishing or resuming setup on a phone and a learner starting a useful practice turn. Record corrections to suggestions, where either person gets stuck, and whether the tutor respects the current grade and language.
