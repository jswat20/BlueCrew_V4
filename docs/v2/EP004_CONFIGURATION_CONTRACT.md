# EP-004A configuration resolution contract

EP-004A implements the accepted resolution-contract subset of SD-01 and the independent obligations CC-022 and CC-023. It is a pure, non-authoritative contract. It consumes inputs that a caller has already authorized and grants no access, entitlement, permission or feature.

## Scope and precedence

The resolver accepts a workspace identifier, configuration key and explicit layers. Recognized layers are:

1. `workspace`
2. `product` or `competition`
3. `division` or `resource`

The single applicable value at the most specific rank wins. The result includes its exact scope, scope identifier, workspace identifier and supplied version. Multiple applicable values at the same winning rank are an explicit `conflict`; the resolver never chooses silently. A key with no applicable value is `unset`.

Values must use lossless JSON data: `null`, strings, booleans, finite numbers, dense arrays and plain data objects containing only supported values. Functions, symbols, big integers, non-finite numbers, sparse arrays, accessors, extra array properties, non-enumerable/symbol properties, cycles and nested `undefined` are rejected rather than transformed or omitted. Array validation examines own property descriptors and exact dense index keys without reading accessor values. Missing keys—not `undefined` values—represent unset configuration.

Every layer must identify the already-authorized workspace. A mismatch is `cross_workspace_input`. The resolver requires `authorization.isAuthorized === true` and a matching authorization workspace, but that marker is only an input precondition—not an authorization decision.

Layer scopes must be primitive strings and own data properties. Unknown-scope diagnostics return only a safe scalar scope/type description; caller-owned scope objects are never returned or frozen.

## Mandatory constraints

Callers may supply mandatory security or integrity constraints separately from customer-configurable layers. The constraint is authoritative for resolution. Any layer that attempts a different value returns `immutable_override`; a matching value returns `resolved_immutable` with the mandatory constraint's provenance.

Constraint keys are recognized only when they are own properties. Inherited names such as `constructor` or `toString` are ignored unless explicitly defined as own keys. Supported objects are compared structurally without depending on property insertion order; array order remains significant.

The contract defines no mandatory keys or policy values. Those require separately accepted policy and later implementation scope.

## Purpose, impact and ownership

Every request must include:

- a non-empty `purpose`;
- structured `impact` metadata describing the caller's assessed consequences; and
- structured `ownership` metadata identifying the owning domain/record contract.

The resolver returns cloned metadata for downstream evidence. It does not perform impact analysis, persist audit history, confirm a consequential change or mutate a configuration or operational record. Those responsibilities remain outside EP-004A.

## Determinism and failure states

Resolution uses only supplied data. It has no clock, randomness, storage, network, database or application-service dependency. Explicit statuses are:

- `resolved`, `resolved_immutable`, `unset`;
- `invalid_input`, `invalid_metadata`, `unauthorized_input`, `cross_workspace_input`;
- `stale_input`, `unknown_scope`, `conflict`, `immutable_override`.

When both `expectedVersion` and `actualVersion` are supplied and differ, the result is `stale_input` before resolution. Configuration and layer versions are restricted to supported scalar values. Results are deeply frozen; returned values, provenance and metadata are cloned so neither successful nor failed resolution shares caller-owned references.

## Ownership and exclusions

League, Tournament and Facility domains retain authoritative scheduling and operational records. Game owners retain game scheduling authority. Officials owns staffing positions, eligibility, claims, assignments and compensation; Officials availability must never move games.

EP-004A adds no persistence, database object, migration, settings UI, product operation, operational mutation, commercial/default/provider value, permission grant, entitlement change, optional-capability activation or email behavior. It does not implement EP-004B, EP-005, EP-006 or EP-006A and does not prove runtime or hosted acceptance.
