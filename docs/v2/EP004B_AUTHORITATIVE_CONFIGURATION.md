# EP-004B authoritative configuration persistence

EP-004B persists and confirms the configuration layers resolved by the accepted EP-004A contract. It implements only the persistence/command subset of SD-01 and the independent CC-022/CC-023 obligations.

## Boundary

The database stores migration-controlled key definitions, pending change requests and immutable confirmed revisions. It defines no customer policy key, default, commercial value, provider choice, permission grant, entitlement or feature activation. The structural key catalog is empty until a later traceable migration adds an approved definition.

Set and clear operations are append-only revisions. Clear is a tombstone, never history deletion. Versions are monotonic per organization/key/scope stream. Reads expose exact scope, record identifier, revision and version provenance as plain JSON-compatible data for EP-004A.

## Commands

`prepare_platform_configuration_change` validates the current workspace administrator, registered mutable key, allowed scope, tenant-owned record, value-or-clear shape, purpose, impact, ownership, expected version and future expiry. It records a deterministic preview hash but changes no configuration.

`confirm_platform_configuration_change` locks and revalidates the request, preview hash, permission, tenant scope and version. One successful confirmation creates one revision and one workspace audit event. Duplicate confirmation returns the existing revision. Stale, expired, unauthorized, immutable, unknown and cross-tenant requests fail without a configuration write.

Public RPCs are security invokers. Narrow privileged implementations live in the unexposed `private` schema, use fixed search paths and perform explicit auth, workspace, role, scope and version checks. Direct customer writes are revoked. Public tables have RLS, explicit grants and tenant predicates; UPDATE policies include both `USING` and `WITH CHECK` plus SELECT visibility.

Only the privileged command functions call the scope ownership lookup. API roles have no direct execution grant on that helper.

## Ownership preservation

League, Tournament and Facility retain their records, editors and scheduling authority. Game-origin domains determine whether officials are required. Officials retains staffing, eligibility, claims, assignments and compensation. Configuration confirmation never changes any operational record, sends a communication or moves a game.

EP-004A remains unchanged. Product adapters and computed impact analysis are EP-004C; bulk and optional capabilities are EP-004D; governance automation is EP-004E. EP-005, EP-006 and EP-006A are outside this tranche.

## Supplemental correction
`resolve(key, { applicableScopes })` accepts explicit scope, scopeId and ownerRecordType identities from a product adapter. Workspace remains applicable. Omission preserves the existing unfiltered conflict behavior; equal-rank applicable values still fail closed. This is selection of already authorized read data, not a permission grant or product-specific hierarchy discovery. Successful resolution includes the winning persisted revision identity, owner type and confirmation timestamp. A workspace change during loading rejects the result. SQL NULL metadata is explicitly rejected before persistence.
