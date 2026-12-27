# UI plugin capabilities

A UI plugin runs in a sandboxed frame. Declare the capabilities it needs in its
manifest and use `window.mausbot` (or `getMausbotBridge()` from `plugins/sdk`).
The host checks the installed manifest and the current family member's access.

Every directory under `plugins/` with a `manifest.json` is built and packaged
by `pnpm build:server`, including the Docker server image. Each plugin must
provide `vite.config.ts` and build the entry path declared in its manifest;
the build fails if either is missing.

- `uses: ["state"]` provides per-member, per-bot state. `pluginState.list(prefix)`
  lists entries for the current plugin and scope.
- `uses: ["shared-state"]` provides household state, isolated by plugin ID and
  shared across bots. `sharedState.request({ action: "list" })` returns entries
  with `key`, `value` and `version`; `get` takes a key and returns version `0`
  when absent. `compare-and-set` takes `key`, `version` and `value` and fails
  with a conflict if another writer changed the entry. `delete` removes the
  entry for a key. `compare-and-set-many`
  takes a `changes` array of those fields and commits all or none. Values are
  JSON, at most 64 KiB each, with at most 200 keys and 700,000 bytes per plugin.
- `network.fetchDomains` lists exact HTTPS origins for `network.read(urls)`.
  It returns up to 10 pages with status, an optional redirect location and the
  beginning of an HTML response. The host checks DNS addresses when connecting,
  rejects private addresses and IP literals, and does not follow redirects.
  A plugin must validate any redirect and request it separately. The host limits
  reads to 50,000 bytes per page and may shorten the returned text to fit the
  frame protocol.
- `network.imageDomains` adds image origins to the frame's image policy without
  granting script access to those origins. Existing `resourceDomains` grants
  broader resource access.
- `uses: ["video-embed"]` provides `videoEmbed.open(video)`. The host opens a
  sandboxed player after a user action and validates the supplied source and
  embed URL against supported Instagram and Facebook video formats. Unsupported
  links should use `open` instead. Plugins may pass up to two actions as
  `{ id, label }`; the call returns the chosen action after the player closes.
- `uses: ["modal-view"]` allows `mausbot/plugin-view/set` (`setModalView` in
  `plugins/sdk/view.ts`) to switch the plugin frame between inline display and
  a host modal dialog, optionally returning to an open video player.

Plugin state and household state survive plugin updates and removal.
