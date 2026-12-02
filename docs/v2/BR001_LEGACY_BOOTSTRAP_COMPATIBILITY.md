# BR-001 - Historical Migration Bootstrap Compatibility

## Authority

Owner-approved controlled remediation and isolated local verification.
P05-15-BLK-003 remains open until all mandatory acceptance gates pass.

## Baseline

2678a483e39f8e62f3da27d7a0adf93f994c43b1

## Root cause

Migration 20261124003511 assumes the existence of
public.rls_auto_enable(), which is not created by the repository
migration chain. The migration is already applied to staging and
must remain unchanged.

## Compatibility design

The prerequisite implements automatic RLS enablement for newly
created public tables through a restricted event-trigger function.

It is a functional compatibility implementation informed by the
Supabase event-trigger documentation, not a recovered historical
hosted definition.

The SQL is stored outside executable migrations. The preparation
script copies it to roles.sql only inside a disposable verification
workspace. No roles.sql is permitted in the engineering checkout.

## Execution restrictions

Local Docker Desktop only. No linked projects, remote database URLs,
hosted credentials, remote pushes, deployment or migration repair.

Existing local CLI metadata is permitted in the engineering checkout
but is not copied to the verification workspace.

The CLI pre-migration roles initialization mechanism must succeed
during both startup and reset. Failure is a mandatory stop condition.

## Acceptance

Verify the complete original migration chain, automatic RLS behavior,
function privileges, public-table RLS, private staging-table access,
public tournament exception and external communication isolation.

Run the unchanged EP-004B acceptance suite and existing Increment 7A
regression contract. Preserve all seven EP-004B source hashes.

Catalog tests supplement, but do not replace, actor-based tenant
isolation and application regression evidence.

## Rollback

Stop only the isolated verification stack. Preserve evidence.
Remove the disposable workspace and its volumes only under explicit
cleanup authority. Remove only the four BR-001 candidate files if
the remediation is rejected. Do not alter historical migrations.

## Limitations

Exact historical hosted function definition remains unavailable.
Full master security and migration requirement traceability remains
unrecovered. The owner accepted these limitations for controlled
verification, not hosted release or final production acceptance.

No automatic retry, staging, committing, pushing or deployment.
