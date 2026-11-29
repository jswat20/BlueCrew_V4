# EP-003A organizational product context

EP-003A introduces a non-authoritative product context for an authorized customer workspace. It does not grant access, mutate entitlements or replace server-side workspace membership, RLS, RPC or permission enforcement.

The implemented context type is explicitly `organizational`. Personal Officials Free/Pro context is not inferred or represented by an organizational module.

## Canonical products

The fixed presentation order is League Management, Officials Management, Tournament Management and Facility Scheduling. The canonical `officials` product maps to the existing `umpire` module code; the other product and module codes match.

Only products contained in the active workspace's server-returned `enabledModules` collection are exposed. Unknown, stale, disabled and cross-workspace selections fail closed.

## Context lifecycle

- Workspace hydration reconciles the available products.
- A single enabled product becomes active automatically.
- A multi-product workspace restores a valid per-workspace preference or asks the user to choose.
- Landing intent distinguishes `product-overview`, `workspace-home` and `unavailable`; until the separately planned overview screens exist, each safely renders through the current dashboard surface.
- A workspace with no enabled product exposes an unavailable state rather than inventing access.
- Login, token-driven hydration, module enablement and workspace switching revalidate context from the current authorized workspace snapshot.
- Logout and loss of workspace context clear the active product.

The remembered local preference is a convenience only. It is scoped by workspace identifier and is never treated as authorization.

## Deferred work

This tranche does not implement product-specific overview pages, final navigation taxonomy, billing or acquisition, entitlement administration, personal Officials Free/Pro context, database changes, migrations or route retirement. Existing Officials Management workflows remain authoritative and unchanged.
