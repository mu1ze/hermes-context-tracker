# Changelog

## 2.0.0

- Move the context ring into the bottom status bar (`STATUSBAR_AREAS.right`) so it renders reliably in both Hermes Desktop 1.0.0's Portal status bar and Classic mode, with hover tooltip and pinned popover opening upward.
- Adopt Hermes Desktop 1.0.0 redesigned Portal shell tokens (`--portal-surface-floating`/`--portal-surface-elevated`, floating shadows, strokes, status-bar chip geometry, surface/chip radii, focus rings, and reduced-motion-safe chevron transitions) while preserving Classic shell styling.
- Adapt panel copy for the Portal shell (`Chat usage`, `Compact chat`, `Machine disconnected`, `No chat selected`) via `usePortalShell()`, keeping Classic terminology when Classic mode is active.
- Fence breakdown queries and in-flight compaction jobs by `gatewayActivationEpoch()` / `useGatewayActivationEpoch()` so gateway restarts or machine switches never leak stale results.
- Make injected `<style>` management idempotent across hot reloads and overlay navigation.
- Raise `requires_hermes` to `>=1.0.0` and expand Playwright tests to cover Portal dark/light tokens, epoch fencing, and style cleanup.

## 1.2.0

- Add the Desktop plugin manifest and catalog-compatible layout.

- Replace the current-model prefix with a local SVG logo for recognized model families, retaining the full model name.
- Show session input and output as compact counts above a proportional split bar, with exact counts on hover or focus.
- Condense hover to context used, limit and headroom; separate cumulative session input/output from occupancy in the pinned panel.
- Put estimated context categories behind a chevron that remembers its open or closed state. Surface actual overages without exceeding the meter scale.
- Validate the focused conversation's gateway and profile before compaction; keep usage isolated on connection changes.

## 1.1.0

- Click the ring to pin an interactive details popover; keep the hover preview.
- Dismiss with another click, Escape or outside click; close on session/connection changes.
- Add an explicit focused-session Compact session action, using the native RPC.
- Disable during turns, disconnection and in-flight compaction; guard stale gestures and duplicate requests.
- Show progress, pending/uncertain outcomes, errors, no-op/aborted results and completion.
- Refresh context details after confirmed completion; isolate late results by connection/profile/session.
- Add real Radix popover interaction tests and pinned-panel screenshots.

## 1.0.0

- Initial standalone release of the top-left context occupancy ring.
- Focused-conversation live usage and idle context breakdown.
- Explicit unknown/estimate states and separate cumulative accounting.
- Theme-aware tooltip surface, arrow and text with dark/light contrast regression tests.
- Portable test harness, synthetic screenshots and CI.
