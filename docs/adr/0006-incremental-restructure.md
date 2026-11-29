# 0006. Restructure the existing code incrementally, not in one rewrite

- Status: Accepted
- Date: 2026-11-29
- Frozen documents affected: none

## Context

The MVP already runs in production (sales, stock, customers, prescriptions,
loyalty, discount codes, offline till). P0 introduces a new layout.

## Decision

P0 builds the new skeleton beside the working code. Existing features keep
running unchanged and move into the module layout when they are next touched.
Each P0 step ends with CI green and the app deployable.

## Consequences

No big-bang risk. For a while, old and new layouts live side by side; the
README marks which is which.
