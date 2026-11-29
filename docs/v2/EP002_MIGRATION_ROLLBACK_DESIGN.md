# EP-002 migration compatibility and rollback design

Status: proposed design under P05-AUTH-003A. No migration, SQL, database operation, rollback, or runtime verification is authorized or performed.

## Objectives

Future EP-002B evolution must preserve global identities, workspace memberships, organizational/personal ownership, product entitlements, historical records, legacy Officials operations, and compatible clients while strengthening authorization. The final composed schema/policy state—not an isolated migration file—is the acceptance target.

## Entry requirements for any future migration

- accepted versions of `EP002_SECURITY_CONTRACT.md`, `EP002_PERMISSION_CATALOG.md`, and `EP002_SENSITIVE_FIELD_MATRIX.md`;
- exact affected table/view/function/policy/grant inventory;
- source-to-target data mapping with stable IDs and ownership reconciliation;
- requirement/clause and 22-capability impact mapping;
- approved command/API compatibility window;
- isolated environment and runtime authorization;
- backup/recovery prerequisites and provider capability evidence;
- generated migration name through the authorized Supabase CLI—never an invented timestamp/name;
- positive, denial, boundary, rollback, and recovery acceptance plan.

## Proposed evolutionary sequence

1. **Inventory and reconcile:** export no data; statically identify current columns, constraints, views, RLS, grants, triggers, privileged functions, and migration ordering. Resolve orphaned or ambiguous ownership before enforcement.
2. **Additive foundation:** add nullable/versioned ownership, scope, permission, or audit structures with no destructive rewrite and no immediate client dependency.
3. **Backfill through deterministic, restartable operations:** preserve stable IDs/history, record row counts and exceptions, and fail closed on ambiguous workspace or personal ownership.
4. **Dual-read/compatibility validation:** compare old and new authorization inputs and data results without treating disagreement as success. Writes require a single authoritative path or explicit idempotent synchronization design.
5. **Enforcement activation:** only after accepted contracts and negative evidence, enable constraints/RLS/grants/functions in a controlled order that prevents open-access windows.
6. **Observation and acceptance:** retain sanitized denial/audit evidence; verify legacy capability and client compatibility.
7. **Retirement:** remove compatibility paths only after explicit parity, migration, rollback, retention, and owner acceptance. No legacy retirement is implied.

## Database security design checks

- RLS on exposed tables, with workspace/ownership/resource predicates rather than `authenticated` alone.
- UPDATE has both existing-row visibility and new-row validation.
- Views preserve invoker/RLS behavior or are inaccessible to browser roles.
- Privileged functions use a fixed safe search path, authenticate the caller, validate workspace/scope, avoid user-editable authorization claims, and have default `PUBLIC` execution revoked.
- Grants are minimal and consistent with Data API exposure; browser clients never receive service credentials.
- JWT/app metadata freshness and membership revocation behavior are explicitly handled.
- Cross-workspace identifiers produce no disclosure or state change.

## Compatibility strategy

Compatibility is forward-oriented. Application release and database policy activation must be sequenced so the older supported client cannot write invalid or unauthorized state and the newer client can tolerate pre-activation schema where required. Feature/configuration gates may control activation, but they must not bypass authorization. Exact compatibility duration remains an owner/architecture decision.

## Rollback strategy

Rollback is selected by change type:

- **Documentation/file rollback:** revert the four EP-002A documents; there is no runtime state.
- **Pre-activation migration failure:** stop, capture evidence, correct forward in the isolated environment; do not continue partially.
- **Additive schema rollback:** prefer disabling the unused path and forward-fixing. Drop only when no accepted client/data dependency exists and backup/recovery prerequisites are satisfied.
- **Policy/grant regression:** use a reviewed compensating migration that restores the last accepted least-privilege policy. Never “fix” access by broadly disabling RLS or granting public access.
- **Bad backfill:** stop writes if necessary, preserve evidence, restore into an isolated target or execute an approved idempotent correction. Do not destructively guess ownership.
- **Application rollback:** may restore a prior artifact but cannot reverse schema/data history. Database recovery and application rollback remain separate decisions.

Automatic down migrations are not assumed safe. Every future migration requires a concrete compensating/forward-fix procedure and an isolated rehearsal.

## Recovery and evidence

Future execution must record exact commit/artifact, environment, migration list before/after, checksums, counts, exception records, policy/grant/function inventory, timings, operator/reviewer, rollback trigger, recovery point, and sanitized reconciliation results. Existing EP-001 recovery documentation is a framework reference, not proof that EP-002 objectives have been met.

## Outstanding decisions

Exact structures, compatibility window, activation/rollback thresholds, provider backup capability, authorization cache/session invalidation, data retention, and runtime workload remain unresolved. They block applicable EP-002B migration/enforcement, not this design document.
