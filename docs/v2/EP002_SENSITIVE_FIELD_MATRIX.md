# EP-002 sensitive-field matrix contract

Status: proposed documentation under P05-AUTH-003A. Rows marked unresolved default to no disclosure and no mutation. This matrix does not change queries, views, exports, storage, or runtime behavior.

## Rules

- A field is returned only for an approved purpose, actor, workspace/resource scope, and command.
- UI hiding is not protection; repository/RPC/view responses and exports must enforce the same decision.
- List/search/export contexts may be narrower than an authorized detail/editor context.
- Unknown or newly introduced fields default to restricted until classified.
- Logs, audit evidence, analytics, and error messages must minimize or redact sensitive values.
- Tenant isolation and record ownership are evaluated before field disclosure.
- P05-DD-001 defers specialized youth-specific controls but does not weaken general sensitive-field protection or mandatory law.

Static evidence at `48a1c920f0670d1d75d92fb71e232f9706a02830`: `js/services/accountService.js:966` treats identity, birthdate/age, eligibility/history, admin notes, status, role, and crew identifiers as restricted in self-service mutation logic; `js/services/accountService.js:1062` further restricts birthdate; `js/repositories/supabaseSharedRepository.js:209,259` selects profile fields including contact and birthdate; `supabase/migrations/202608140004_personnel_data_foundation.sql` and public-registration migrations validate/store personnel birthdate. These are static observations, not a complete field-authorization contract or runtime proof.

## Proposed matrix

| Field group | Examples | Ownership | Proposed default | Potential approved purposes | Unresolved decisions / approval |
|---|---|---|---|---|---|
| Authentication secrets | password, recovery token, MFA secret, session token, service key | Identity/provider | Never returned through product data; secrets never logged | Provider authentication only | Session revocation and operator access: security/owner. |
| Global identity | auth user ID, verified email, identity linkage | Individual/platform | Subject and strictly necessary identity administrators only | sign-in, account recovery, trusted linkage | Cross-workspace identity visibility: owner/security. |
| Workspace membership | workspace ID, membership status, role assignments, scopes | Organization | Member self plus approved membership administrators | authorization, membership administration, audit | Exact admin permissions/delegation: owner/security. |
| Contact | email, phone, home phone, address, contact preference | Individual or organization copy | Subject; approved operational roles only for stated purpose | operations, assignment contact, account administration | Which roles, lists, exports, retention: owner/security/legal if applicable. |
| Birthdate and derived age | birthdate, age | Individual/organization personnel record | Restricted; not present in general lists/exports | account eligibility, approved personnel administration, mandatory obligations | Exact viewers, purpose, retention: owner/security/legal. No youth-specific engine is introduced. |
| Emergency contact | name, relationship text, phone | Individual/organization personnel record | Restricted; emergency/approved personnel contexts only | operational emergency response | Viewers, access logging, export and retention: owner/security/legal. |
| Personnel identifiers | personnel ID, crew code, linkage IDs | Organization | Approved personnel roles and subject where appropriate | identity reconciliation, operations | Public/display portions and export: owner/security. |
| Qualifications and eligibility | levels, certifications, assignment eligibility, restrictions | Organization and issuing authority | Approved staffing/qualification roles; subject may view own | staffing, qualification, development | Edit/override authority and historical visibility: owner/architecture/security. |
| Performance/development | evaluations, mentor notes, development plans | Organization | Subject plus approved evaluator/development roles | evaluation and development | Subject access, reviewer separation, retention: owner/security. |
| Financial | compensation, payment status, tax/payment identifiers | Organization/individual | Financial role and subject only as approved | compensation administration | Field-by-field role, export, audit and retention: owner/security/legal. |
| Safeguarding/incident | incident or safeguarding records | Organization | No access until a concrete approved contract and mandatory obligation apply | legally/operationally required case handling | Current specialized youth functionality is owner-deferred; do not invent policy. |
| Administrative notes | admin notes, approval/rejection rationale | Organization | Approved account/personnel administrators only | administration and audit | Subject access and retention: owner/security/legal. |
| Communications | message body, recipient snapshots, read state | Organization | Participants and approved administrators within authorized conversation/channel | standard operational communication | General retention/export/deletion rules: owner/security. Minor-specific policy is deferred. |
| Audit/security metadata | actor, command, target, outcome, correlation ID, timestamps | Platform/organization | Security/audit roles only; minimize payload values | investigation, compliance, denial evidence | Retention and customer visibility: owner/security/legal. |
| Workspace configuration | entitlements, role configuration, settings | Organization/platform | Approved workspace/platform administrators | configuration and authorization | Provider/platform support access: owner/security. |
| Medical information | diagnosis, treatment, medical history | Not in current V2 scope | Do not collect | None in V2 | Any future proposal requires new owner/legal/security authorization. |

## Command-specific acceptance record

Before future enforcement, each command/query/export must declare the field groups it reads, returns, writes, filters, sorts, logs, and exports. Approval must include actor/role, product entitlement, workspace/resource scope, purpose, masking, retention, audit, and negative cases. A broad table-level role is insufficient.

## Future verification

EP-002B must compare authorized and unauthorized response field sets for same-workspace, cross-workspace, inactive membership, missing entitlement, direct API/RPC, list/detail/export, and stale-context cases. Denied or narrowed results must not reveal protected existence through counts, errors, sorting, filtering, or timing-sensitive detail. Runtime evidence and final database policy composition remain outstanding.
