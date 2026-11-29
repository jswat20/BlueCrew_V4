# EP-002 permission catalog contract

Status: proposed documentation under P05-AUTH-003A. This is not an approved grant catalog and does not change enforcement.

## Governing rules

1. Default deny: an omitted, unclear, historical-only, or candidate permission grants nothing.
2. Role names are bundles for review, not authority by themselves.
3. A grant requires an approved permission, product entitlement, active workspace membership, applicable resource scope, and grantor authority.
4. No grantor may create a permission or scope broader than the grantor currently and delegably holds.
5. Workspace isolation cannot be bypassed by any role.
6. Navigation is presentation; commands and data boundaries are authoritative.
7. The unavailable original shared role matrix MUST NOT be reconstructed through inference (SEC-03/CC-032).

Static implementation reference: `js/services/authorizationService.js:233-315` contains current client permission and entitlement checks; `js/ui/navigationAuthorization.js` applies presentation filtering; membership/entitlement database foundations exist in `supabase/migrations/20261122230517_saas_workspace_memberships_and_entitlements.sql`. These references do not approve the candidate grants below or prove backend enforcement.

## Permission record schema

Every future approved permission record must contain:

- stable permission ID and version;
- human-readable action and authoritative command/API;
- owning product/domain;
- allowed workspace/resource scope types;
- eligible grantor and delegation rule;
- required entitlement(s);
- sensitive fields returned or mutated;
- separation-of-duties conflicts;
- audit event and denial behavior;
- source requirement, clause, architecture decision, and owner approval;
- implementation and runtime verification status.

## Candidate role families

The following labels are preserved because SEC-02/03 and CC-026–030 name them. They do not carry approved grants until individual permission records are accepted.

| Product/context | Candidate labels | Contract status |
|---|---|---|
| Workspace/customer | administrator, coordinator, viewer, customer representative | Resource scopes and delegation ceilings unresolved; delegation defaults off. |
| League/team | Head Coach, Assistant Coach, Manager, custom role | Team/competition commands and field access unresolved. |
| Facility customer | administrator, coordinator, viewer | Facility/resource/reservation scope unresolved. |
| Officials | product administrator, assigner, customer coordinator, qualification administrator, development coordinator, evaluator/mentor, financial administrator, official, guardian, customer representative | Exact grants and separation rules unresolved. Existing labels are not grants. |
| Participant experience | compatible participant roles | Compatibility and selector catalog unresolved; selector cannot alter authority. |

## Proposed permission decision register

| Decision | Requirements/clauses | Approved constraints | Viable alternatives | Recommendation | Approval | Blocks enforcement? |
|---|---|---|---|---|---|---|
| Compatible participant-role combinations | SEC-01, CC-024 | Selection is not permission; context restored per workspace/product only after revalidation. | fixed list; source-driven catalog; no dual experience | Source-driven explicit catalog. | Owner + architecture + security | Yes, applicable selector/role enforcement. |
| Representative resource scope taxonomy | SEC-02, CC-026–027 | Multiple reps; delegation off by default; no grant beyond grantor. | workspace-only; resource groups; product-specific resources | Product-specific stable resource types with explicit parent workspace. | Owner + architecture + security | Yes. |
| Delegation eligibility | SEC-02, CC-026–027 | Default disabled. | remain disabled; owner-only; limited delegated; dual approval | Remain disabled for first enforcement tranche. | Owner + security | Yes for delegation only. |
| Custom role construction | SEC-03, CC-028–032 | No inferred grants; isolation invariant. | fixed roles; approved permission composition; templates plus overrides | Begin with fixed source-cited roles, then explicitly approved composition. | Owner + architecture + security | Yes. |
| Separation of duties | SEC-03, CC-031 | Optional but sensitive action conflicts must fail closed if adopted. | none; incompatible roles; dual approval; action-level conflict | Define action-level conflicts for grants, finance, sensitive export, and approval where evidence supports them. | Owner + security | Yes for affected actions. |
| Cross-workspace relationship commands | SEC-04, CC-033–036 | No unrestricted sharing; UI selection is not access. | none; read-only relationship; purpose-limited command | No general sharing; approve purpose-specific commands individually. | Owner + architecture + security | Yes. |

Recommendations are proposed, not approved selections. P-002 permits them to remain unresolved.

## Grant and revocation contract

A future grant command must atomically verify the grantor, membership, entitlement, delegable permission set, scope ceiling, target eligibility, separation rules, and resulting catalog version; then record an audit event. Direct database identifiers must not bypass these checks. Revocation must define session/claim freshness and fail closed for sensitive commands until refreshed.

Negative cases for future verification include self-escalation, peer escalation, grant of an unknown permission, grant beyond resource scope, inactive/suspended grantor or recipient, missing entitlement, cross-workspace target, stale role/context, duplicate submission, and direct RPC invocation.

## Owner-deferred and excluded permissions

P05-DD-001 excludes dedicated adult/minor communication permissions, parental monitoring or per-message guardian approval, specialized youth safeguarding engines, and minor-specific retention permissions. These historical obligations remain traceable in `EP002_SECURITY_CONTRACT.md`; no candidate permission is created for them.

## Future approval and evidence

Owner acceptance must identify the exact permission records and roles being approved. Architecture/security review must confirm scope and grant ceilings. Applicable legal review remains required for concrete mandatory obligations. EP-002B must then map every approved permission to UI presentation, authoritative command, repository/RPC/RLS enforcement, audit behavior, migration, rollback, and runtime evidence.
