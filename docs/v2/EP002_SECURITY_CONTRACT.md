# EP-002 security contract

Status: proposed contract prepared under P05-AUTH-003A. It is documentation only. It does not change or prove application, database, hosted, or production enforcement.

## Authority and boundaries

This contract follows P05-DD-001, the Phase 05.05 final closeout, the approved Phase 03 architecture, and the permanent requirements. The eight SEC requirements and 21 mapped clauses remain historically classified exactly as recorded in Phase 02 R2. Architecture mappings and static source references are design evidence, not implementation acceptance.

Default rule: an unresolved permission, field rule, relationship, entitlement, or scope grants no access. Candidate catalog entries are not approved grants. A selected UI experience or workspace is context, not authority.

EP-002B enforcement, SQL, migrations, tests, runtime verification, and deployment are excluded.

## Evidence states

| State | Meaning |
|---|---|
| Approved architecture | Binding design direction; not runtime proof. |
| Existing static implementation | Source observed at `48a1c920f0670d1d75d92fb71e232f9706a02830`; deployed status unverified. |
| Proposed contract | Prepared here for independent review and owner acceptance. |
| Unresolved decision | Explicit alternatives remain; default deny applies. |
| Owner-deferred | Preserved historically but excluded by P05-DD-001 from current V2 scope. |
| Future obligation | Requires separately authorized EP-002B work or runtime evidence. |

## Requirement traceability

| Requirement | Controlling obligation | Architecture | Contract disposition |
|---|---|---|---|
| SEC-01 | Distinct admin/participant experiences; compatible participant roles; contextual selector remembered per workspace/product; sidebar adapts without changing permission. | P3-005–007, P3-078–079, P3-081–082, P3-085, P3-088–089, P3-092 | Experience selection MUST NOT add membership, entitlement, role, permission, or record scope. Persisted context MUST be validated on restoration. Compatible-role catalog remains unresolved. |
| SEC-02 | Multiple external representatives, resource scopes, delegation off by default, no grant beyond authority. | P3-006–007, P3-040, P3-055, P3-078–079, P3-081–082, P3-085, P3-088 | Delegation defaults disabled. Any future grant command MUST prove grantor authority includes every granted permission and scope. |
| SEC-03 | Configurable role combinations/custom permissions, scoped administration, entitlement-aware navigation, isolation invariant, optional separation of duties; original matrix unavailable. | P3-006–007, P3-016, P3-078–079, P3-081–082, P3-085, P3-088, P3-104 | Only source-cited and owner-approved permissions may enter the approved catalog. Missing historical grants MUST NOT be inferred. Separation rules remain unresolved. |
| SEC-04 | Workspace ownership of users/data/facilities/permissions/config; no unrestricted sharing; sensitive fields; record access distinct from UI selection. | P3-002, P3-004, P3-006–007, P3-078–079, P3-081–082, P3-085, P3-088, P3-104 | All organizational records MUST carry an owning workspace or approved ownership link. Access MUST be enforced at the command/data boundary, independent of UI context. |
| SEC-05 | Player profiles, verified guardians, My Family, approvals/privacy/account lifecycle. | P3-006–007, P3-078–079, P3-081–082, P3-085, P3-088 | Historical requirement preserved. Dedicated family/guardian product workflows are owner-deferred by P05-DD-001. Operationally necessary relationships and mandatory law remain applicable. No current enforcement contract is inferred. |
| SEC-06 | Youth privacy defaults, role-specific visibility, field disclosure, no V2 medical collection. | P3-006–007, P3-078–079, P3-081–082, P3-085, P3-088 | Specialized youth privacy controls are owner-deferred. General least-privilege sensitive-field rules remain in scope. This contract does not authorize medical-data collection. |
| SEC-07 | Junior classification, guardian access, restrictions/mentor, earnings/safeguarding; age/consent/jurisdiction open. | P3-006–007, P3-078–082, P3-085, P3-088 | Preserve existing junior-official functions and protections. New specialized youth/guardian/safeguarding engines are owner-deferred. Applicable mandatory legal obligations remain binding. |
| SEC-08 | Structured messaging and adult replies; no unrestricted adult-minor DM; safeguards/retention open. | P3-006–007, P3-078–085, P3-088 | Standard communication permissions remain. Dedicated adult/minor restrictions, parental monitoring/approval, and minor-specific retention are owner-deferred. Existing general messaging is not represented as youth-safeguarding compliance. |

## Independent-clause traceability

| Clause | Preserved obligation | Contract treatment |
|---|---|---|
| CC-024 | Admin/participant experiences, compatible roles, contextual selection/persistence; selection is not permission. | Context is non-authoritative; restoration revalidates membership, entitlement, and permission. |
| CC-025 | Earlier OM-12 definition reference. | Documentary trace retained; not separate implementation evidence. |
| CC-026 | External representatives, resource scopes, delegation off by default. | Default disabled; exact scope taxonomy unresolved. |
| CC-027 | Admin/coordinator/viewer cannot grant beyond authority. | Required ceiling for any future grant command. |
| CC-028 | Shared configurable role framework, scoped admin, entitlement-aware navigation, isolation. | Proposed catalog is default deny and workspace isolation invariant. |
| CC-029 | League Head Coach/Assistant/Manager and facility customer roles. | Role labels retained as candidates; exact grants unresolved. |
| CC-030 | Officials role examples. | Role labels retained as candidates; exact grants unresolved. |
| CC-031 | Optional separation of duties. | Conflict catalog/dual-control choices unresolved. |
| CC-032 | Original role matrix unavailable; no inferred grants. | Binding limitation. |
| CC-033 | Workspace owns users/data/facilities/permissions/config. | Organizational ownership boundary. |
| CC-034 | No unrestricted cross-workspace sharing. | Explicit deny unless an approved relationship and command authorize access. |
| CC-035 | Sensitive fields restricted. | Governed by `EP002_SENSITIVE_FIELD_MATRIX.md`; unresolved rows deny. |
| CC-036 | Authorized access differs from UI selection. | UI context never creates access. |
| CC-037 | Independent player profile/verified guardians/persistence. | Preserved; specialized product workflow owner-deferred. |
| CC-038 | My Family, approval/privacy, no custody system. | Preserved; specialized workflow owner-deferred; no custody inference retained. |
| CC-039 | Optional player accounts; age/consent open; guardian access not automatically terminated. | Preserved and owner-deferred; mandatory law still applies. |
| CC-040 | Earlier OM-160 identity reference. | Documentary trace retained. |
| CC-041 | Junior safeguards bundle. | Existing protections retained; new specialized controls owner-deferred. |
| CC-042 | Age/consent/jurisdiction rules open. | No new product policy; applicable mandatory obligations must be identified when concrete work requires them. |
| CC-043 | Structured messaging; adult replies; no unrestricted adult-minor DM/social/video. | General structured messaging retained; dedicated adult/minor restriction owner-deferred. No social/video scope added. |
| CC-044 | Minor safeguards/retention open. | Owner-deferred. |

## Identity and authentication contract

- A global authenticated identity may participate in multiple workspaces. Authentication proves identity, not workspace, product, role, resource, or record authorization.
- Authorization MUST NOT depend on user-editable metadata. Session or claim data used as an optimization MUST be revalidated where freshness or revocation matters.
- Service-role or secret credentials MUST NOT appear in browser-delivered configuration.
- Account state, membership state, active context, entitlement, permission, and record scope are separate inputs.
- Account removal, suspension, membership revocation, and session invalidation behavior require an accepted lifecycle specification before enforcement changes.

Static references: `js/services/supabaseAuthService.js`, `js/services/authenticatedIdentityService.js`, `js/services/workspaceService.js`, `supabase/migrations/20261122230517_saas_workspace_memberships_and_entitlements.sql`, and `supabase/migrations/20261123003820_secure_active_workspace_context.sql`.

## Workspace and contextual authorization contract

An organizational command is allowed only when all applicable checks succeed:

1. authenticated identity is current;
2. membership is active in the target workspace;
3. required product entitlement is active;
4. role/custom permission allows the command;
5. resource/competition/team/facility scope contains the target;
6. record ownership matches the authorized workspace or approved explicit relationship;
7. field-level disclosure rules permit every returned or mutated sensitive field;
8. separation-of-duties or grant-ceiling rules permit the action.

Navigation, selected experience, and selected workspace may suppress or organize controls, but MUST NOT be the enforcement boundary. Direct identifiers and commands must reach the same decision.

## Product entitlement contract

League Management, Officials Management, Tournament Management, and Facility Scheduling are independently entitled organizational products. League and Tournament may use necessary facility/reservation capabilities without a Facility Scheduling purchase where architecture explicitly permits it. Individual Officials Free/Pro ownership remains distinct from organizational workspace data. An entitlement enables consideration of a permission; it does not itself grant a command or record.

## Ownership contract

- Customer workspaces own organizational users/memberships, operational data, facilities, permissions, configuration, schedules, assignments, and organizational history unless an approved architecture rule says otherwise.
- A global identity and individually owned personal records remain logically distinct from workspace-owned operational records.
- The originating game domain owns competition scheduling and whether officials are required. Officials Management owns authorized staffing positions, assignments, claims, offers, eligibility, and compensation-related operational records. Officials Management cannot reschedule League/Tournament games.
- Cross-workspace sharing requires an explicit approved relationship, least-privilege command, and audit design; there is no unrestricted sharing.

## Database enforcement design constraints for future EP-002B

These constraints are proposed design requirements, not implemented changes:

- exposed tables require RLS plus ownership/scope predicates; `authenticated` alone is insufficient;
- updates require both visibility and new-row checks;
- views must preserve invoker/row policy behavior or be removed from exposed access;
- privileged functions require explicit authentication, workspace/scope checks, fixed search path, minimal grants, and revoked default `PUBLIC` execution;
- authorization data must not come from user-editable metadata;
- denials must not disclose protected existence or mutate state;
- the final composed migration state, not one migration in isolation, is the acceptance target.

## P05-DD-001 scope deferral

Current V2 excludes dedicated adult/minor messaging restrictions, age-specific messaging permissions, parental communication monitoring, guardian approval for individual communications, specialized youth-safeguarding engines, and minor-specific retention. Historical requirements remain preserved. Existing general controls and mandatory legal obligations remain applicable. This decision is closed and MUST NOT become an unrelated implementation blocker.

## Unresolved decisions

The approved role/permission catalog, representative resource taxonomy, delegation eligibility, separation-of-duties conflicts, sensitive-field disclosure/export/retention rules, session revocation expectations, and cross-workspace relationship commands remain unresolved. Alternatives may be documented without selection under P-002. All unresolved access defaults to deny and blocks only the applicable future EP-002B enforcement—not this documentation increment.

## Future acceptance evidence

EP-002B requires a separately authorized exact file register, migration and rollback plan, requirement/clause-specific positive and negative cases, final grants/views/functions/RLS inventory, same-tenant and cross-tenant evidence, sensitive-field response comparisons, denial/no-change/audit evidence, vulnerability disposition, legacy impact assessment, and owner acceptance. Nothing in this document establishes those results.
