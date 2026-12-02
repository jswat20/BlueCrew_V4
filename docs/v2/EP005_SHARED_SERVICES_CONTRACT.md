# EP-005A Shared Services contract

Status: contract-only; runtime implementation and verification pending.

## Authority and shared identity

EP-005A implements the requirements contract for the EP-005 Shared Services package. The controlling source is Phase 04 Final Planning R1 (register row EP-005 and the two specification workbooks), refined by Phase 05.13 sequencing decisions 20 and 31. This contract consumes the Phase 05.08 accepted EP-002A/EP-007A contracts and the Phase 05.14/05.15 accepted EP-004A/B contracts. EP-005 and accepted EP-006 contracts precede EP-068. EP-006A remains implementation-blocked.

The authoritative owner keeps the source record, lifecycle and write command. League owns league scheduling, Tournament owns tournament scheduling, Facility owns resources/reservations, and Officials owns staffing, eligibility, claims and assignments. League and tournament scheduling must not depend on umpire availability. Shared projections are read-only and identify their source domain, stable record identity and owning workspace. A consumer uses those references through the originating domain's authorized interface. The same source identity can serve two entitled products without creating another record or revealing it across tenants. The package-level acceptance fixture must reconcile source IDs and history before and after invalid, stale, concurrent, unauthorized and retry cases, plus rollback and audit correlation.

## Upstream enforcement and dependencies

- Security: `docs/v2/EP002_SECURITY_CONTRACT.md`, `docs/v2/EP002_PERMISSION_CATALOG.md` and `docs/v2/EP002_SENSITIVE_FIELD_MATRIX.md` govern deny-by-default. Existing `js/services/workspaceService.js` and `js/services/authorizationService.js` provide workspace/context and permission logic. The accepted local database workspace-context contract is in `supabase/migrations/20261123003820_secure_active_workspace_context.sql`. Client checks govern affordances. Every future provider query and command must verify identity, active membership, entitlement, action, record ownership/scope and field access at the authoritative data/command boundary before disclosure or mutation. An unrecognized or stale scope, inactive membership, revoked access or cross-workspace record is denied. Record denial must avoid leaking unauthorized IDs and sensitive fields. No new grant or role is established here.
- Configuration: `docs/v2/EP004_CONFIGURATION_CONTRACT.md` defines the accepted pure resolver (workspace; product or competition; division or resource), fail-closed conflict on multiple applicable values at the winning rank and provenance. `docs/v2/EP004B_AUTHORITATIVE_CONFIGURATION.md` governs authorized layer/history reads and prepare/confirm versioned persistence. EP-005 consumes only approved resolved values and never uses them as grants. Product-specific hierarchy discovery remains EP-004C. No configuration values, keys, providers or lifecycle defaults are approved here.
- Preservation: `scripts/legacy-preservation/legacy-capability-registry.cjs` remains authoritative for all 22 preserved capabilities. Retain all 44 Phase 05.13 destination mappings. Verify existing routes, roles, deep links, IDs, histories and side effects before changing consumers. The accepted checkers and present source are static evidence. Manual legacy parity, hosted EP-004B acceptance, and complete Phase 04 historical traceability remain open.
- Providers: EP-006C owns calendar UI and rendering; Account owns subscription entry; other product screens follow accepted destination ownership. No external provider decision is made. P05-DD-001 remains binding and specialized youth safeguarding features remain deferred. Source integration and deployment remain separate.
- For the entries below, missing scope/authorization and invalid input are denied without side effects. Owning domains enforce write authorization and concurrency, and consumers recheck reads and stale references. Each entry describes future contract behavior; none reports new runtime functionality.

## SF-01 — Calendar context

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-01
- Controlling obligation: Workspace-level; entry Home all authorized, product that product, sidebar last saved; contextual presets not overwrite unless checkbox changed. Month Week Day Agenda, last view remembered; desktop Month/mobile true Week. Locale week start optional override; prev/next complete weeks.
- Authority and consumers: Workspace owns saved preferences. Shared Services owns authorized projection; EP-006C owns entry and rendering.
- Interface and lifecycle: Trusted workspace + entitled product + entry context + explicit filter edit → authorized source set and effective transient or saved filters. Only explicit filter edits persist source choices. View preference is separate.
- Validation and boundaries: Reject unavailable or foreign product/records. No product writes or change of saved selection on contextual entry.
- Existing references: `js/services/workspaceService.js`; `js/services/availabilityService.js`; `tests/supabase-shared-schedule-multicontext.spec.js`
- Acceptance: Compare Home all-authorized, product-only and sidebar saved entry. Refresh and switch workspace; transient context must not overwrite stored filters. Deny stale or unauthorized product access.
- Evidence required: SF-01: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-02 — Desktop calendar taxonomy

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-02
- Controlling obligation: Desktop Google Calendar style persistent left panel mini-month and checkboxes My calendar purple, Shared slate, League royal blue, Officials navy, Tournament orange, Facilities green. Toolbar Today prev/next range search timezone view.
- Authority and consumers: Source domains own events. Shared Services supplies source and timezone metadata; EP-006C owns desktop calendar.
- Interface and lifecycle: Authorized source list → My calendar (purple), Shared (slate), League (royal blue), Officials (navy), Tournament (orange), Facilities (green), limited by access. Upcoming UI owns persistent mini-month, checkboxes and Today, previous/next, range, search, timezone and view controls.
- Validation and boundaries: Unknown source or revoked entitlement yields no records. Layout and colors are acceptance targets for EP-006C.
- Existing references: `tests/schedule/schedule-navigation.spec.js`
- Acceptance: At desktop width assert persistent mini-month and source toggles/colors. Excluded or unauthorized feeds yield no event data.
- Evidence required: SF-02: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-03 — Personal event lifecycle

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-03
- Controlling obligation: Only personal event creation (New personal event button, empty slot); modal title dates/times all-day repeat location notes reminder visibility shared users. Private/selected/workspace, informational no RSVP. Recurrence never/daily/weekly/monthly/annual/custom; edits this/this+following/all.
- Authority and consumers: Personal event owner controls events under workspace visibility policy. EP-006C owns the editor.
- Interface and lifecycle: Personal create or recurrence edit → personal event/series or occurrence with title, dates/times, all-day state, repeat, location, notes, reminder and private/selected/workspace visibility. Support never/daily/weekly/monthly/annual/custom and this/this+following/all edit scopes. Informational, no RSVP.
- Validation and boundaries: Validate time ranges, recurrence and recipients. Keep reminders and recipient details within the authorized event visibility boundary. Reject product-record mutations and unauthorized visibility changes. Preserve series/instance identity and unaffected occurrences.
- Existing references: `js/services/authorizationService.js`; `tests/availability-commands.spec.js`
- Acceptance: Create personal event via button and empty slot with all fields; verify ownership and repeat settings. Reject product edit and cross-user event IDs.
- Evidence required: SF-03: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-04 — Event detail and calendar overflow

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-04
- Controlling obligation: Event read-only popover, product exact record new tab, personal dedicated modal. Month max three per cell +N day agenda; all-day/multiday continuous.
- Authority and consumers: Origin product owns authoritative details; personal owner edits personal events. EP-006C owns rendering and navigation.
- Interface and lifecycle: Authorized event ID → read-only summary and exact product locator or personal editor handoff. Month shows at most three per cell with +N day agenda; continuous all-day and multiday display.
- Validation and boundaries: Reauthorize locator destination and detail. Stale or unavailable records fail closed. Shared projection cannot edit product records.
- Existing references: `tests/my-schedule.spec.js`; `tests/schedule-daily-redesign.spec.js`
- Acceptance: Verify read-only product popover, exact authorized new-tab destination, personal-only editor, multi-day/all-day handling and +N agenda with over three items.
- Evidence required: SF-04: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-05 — Mobile calendar and agenda

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-05
- Controlling obligation: Mobile week seven-day strip today selected, activity dots, selected day timeline, non-red current-time. Agenda sticky centered date separators, time/location/event, restrained product accents, bidirectional continuous, opens today, skip empty except today, multiday every active day.
- Authority and consumers: EP-006C owns display over authorized read projections.
- Interface and lifecycle: Authorized dated event set → seven-day strip with today selected, dots, timeline and non-red now marker. Agenda has sticky centered dates, time/location/event, restrained product accents, continuous bidirectional navigation, starts today, skips other empty days and shows each active day of multiday events.
- Validation and boundaries: Only authorized events contribute dots, summaries and day entries. Presentation does not change source records.
- Existing references: `tests/schedule-page-polish.spec.js`
- Acceptance: On mobile verify seven-day strip starts on selected today, dots and timeline, current-time indicator and sticky agenda dates, with unauthorized events excluded.
- Evidence required: SF-05: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-06 — Timezone and search

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-06
- Controlling obligation: User/device timezone temporary selector, venue timezone retained/detail when different. Search all authorized not only checked.
- Authority and consumers: Source domain owns venue time; Shared Services owns authorized search/projection. EP-006C owns temporary selector.
- Interface and lifecycle: Query + user/device timezone override → authorized matches across all authorized sources including unchecked ones. Preserve venue timezone and show it when different.
- Validation and boundaries: Invalid timezone must not modify source data or persist an override. No leakage through search suggestions, counts or results.
- Existing references: `tests/schedule-export-service.spec.js`; `js/services/workspaceService.js`
- Acceptance: Compare DST and local midnight across user/device/venue zones. Temporary selector must not change source data. Search authorized unchecked sources while excluding other tenants.
- Evidence required: SF-06: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-07 — Calendar export and subscriptions

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-07
- Controlling obligation: Calendar export one-time ICS/live feeds all four, predefined/combined, private revocable Account Calendar Subscriptions, permission recheck, dedupe read-only, external refresh delays. Later personal official cross-workspace calendar added (IO supplement); no unrestricted sharing.
- Authority and consumers: Shared Services owns authorized export/feed projection. Account Calendar Subscriptions owns private subscription lifecycle; origin products own records.
- Interface and lifecycle: Authorized preset or combined selection over all four products → one-time ICS or revocable private feed, deduplicated and read-only. Recheck permissions on feed use; external refresh delay is outside delivery control.
- Validation and boundaries: Revocation stops future reads; do not grant cross-workspace access. Later personal official cross-workspace calendar remains a separate scoped obligation; no unrestricted sharing.
- Existing references: `tests/schedule-export-service.spec.js`; `tests/schedule-export-ui.spec.js`
- Acceptance: Compare one-time and combined feeds, verify private subscription lifecycle and immediate entitlement recheck on revocation; deny forwarded or revoked access as specified.
- Evidence required: SF-07: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-08 — Audit and contextual history

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-08
- Controlling obligation: Central audit Workspace Administration + contextual record history; actor/time/before-after/reason, immutable to workspace admins, bulk grouped, sensitive restricted, retention open.
- Authority and consumers: Originating command owns event emission; shared audit service owns protected audit history and authorized projection. Workspace Administration and record surfaces consume it.
- Interface and lifecycle: Authorized filter or record ID → actor, time, before/after, reason and grouped bulk actions with sensitive fields minimized; correlate authoritative mutation and replay.
- Validation and boundaries: Workspace admins cannot edit audit history. Deny unauthorized detail and cross-tenant reads. Retention remains open.
- Existing references: `docs/v2/EP004B_AUTHORITATIVE_CONFIGURATION.md`; `supabase/tests/ep004b_authoritative_configuration.sql`
- Acceptance: Reconcile action and record history by actor/time/reason/before-after and grouped bulk operation. Verify replay yields one audit entry and workspace admin cannot alter history.
- Evidence required: SF-08: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-09 — Document lifecycle

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-09
- Controlling obligation: Document library uploads + external links, categories, scope/roles, version history, season/persistent, publish/archive; no editing/signatures/acknowledgment V2.
- Authority and consumers: Workspace owns scoped documents and versions. Origin scope and roles govern access; shared library owns authorized lifecycle.
- Interface and lifecycle: Authorized upload or external link with category, scope/roles and season/persistent lifetime → versioned entry with publish/archive state and history.
- Validation and boundaries: Validate inputs and authorization at write and download/read. Preserve published history and deny foreign IDs. Editing, signing and acknowledgment remain outside V2.
- Existing references: `docs/v2/EP002_SENSITIVE_FIELD_MATRIX.md`
- Acceptance: Verify upload/link category, restricted visibility, version, season persistence, publish/archive and historical identity. Deny token/record access from another workspace.
- Evidence required: SF-09: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-10 — Reports and presets

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-10
- Controlling obligation: Reports predefined templates configurable filters/columns saved personal(default)/workspace shared, live authorized data, fixed/relative dates and seasons, Excel CSV PDF; no arbitrary builder or scheduled email V2.
- Authority and consumers: Reporting owns predefined templates and preset state; domains own facts; authorized users consume field-filtered reports.
- Interface and lifecycle: Template + filters/columns + fixed/relative dates or season → live authorized result or Excel, CSV, PDF. Presets default personal and may be workspace-shared under authority.
- Validation and boundaries: Recheck record and field authority on save, run and export. No arbitrary builder or scheduled email in V2.
- Existing references: `js/services/reportingService.js`; `js/services/reportPresetService.js`; `tests/reporting-filters.spec.js`; `tests/reporting-exports.spec.js`
- Acceptance: Compare preset defaults, workspace sharing, fixed/relative filters, columns and export to authorized source counts. Recheck fields after entitlement change.
- Evidence required: SF-10: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-11 — Announcements

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-11
- Controlling obligation: Announcements system/workspace/product/league/team scopes; audience scope+roles intersection dedupe; draft/scheduled/immediate/optional expiry default none/archive history. Standard/Important/Urgent priority then newest; urgent red, no forced acknowledgment, max three preview, admin compact creation; in-app always optional email; push future.
- Authority and consumers: Origin scope owns publication; Shared Services owns scoped delivery, history and deduplication. Admin surface owns compact creation.
- Interface and lifecycle: Authorized system/workspace/product/league/team publication with scope and role intersection → draft, scheduled or immediate announcement, optional expiry default none, archive/history. Standard/Important/Urgent then newest; urgent red, maximum three preview, in-app always and optional email.
- Validation and boundaries: No forced acknowledgment; push deferred. Reject unauthorized scope and dedupe eligible recipients; recheck authorization at delivery.
- Existing references: `js/services/notificationService.js`; `tests/notification-service.spec.js`
- Acceptance: Exercise scope-role intersection, deduplication, draft/schedule/publish/expiry; verify excluded memberships receive no delivery.
- Evidence required: SF-11: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-12 — Material change notifications

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-12
- Controlling obligation: Material published changes in-app always, email default auto cancellation/postpone/reschedule/location; bulk consolidated; initial optional; relevant officials only authorized connection.
- Authority and consumers: Game domain owns published changes. Shared delivery owns notification projection and deduplication.
- Interface and lifecycle: Authorized published cancellation, postponement, reschedule or location change → in-app notification and default automatic email, consolidated for bulk. Initial publication notification is optional.
- Validation and boundaries: Notify only appropriately connected officials and permitted audiences. Retry must not duplicate delivery. Scheduling decisions never consult availability or delivery status.
- Existing references: `tests/notification-integration.spec.js`; `tests/claim-notifications.spec.js`
- Acceptance: Confirm cancel/postpone/reschedule/location effects, in-app delivery and approved email behavior, with deduped bulk changes and independent game scheduling.
- Evidence required: SF-12: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## SF-13 — Messaging commands and history

- Source: Phase 04 Final Planning R1 / 02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx#SF-13
- Controlling obligation: Authorized send/reply/multi-recipient messaging; delivery monitoring and history; no unrestricted private adult-to-minor communication. Exact deletion/retention and escalation policy unavailable.
- Authority and consumers: Messaging owns send, reply, recipients and delivery monitoring/history under workspace authorization.
- Interface and lifecycle: Authorized sender, thread context and recipient selection → scoped message and authorized reply/history; support multi-recipient delivery.
- Validation and boundaries: Deny unauthorized recipients/replies and cross-tenant access. Preserve the source prohibition on unrestricted private adult-to-minor communication. P05-DD-001 defers specialized safeguarding features; resolve any unresolved exact policy before a new path ships. Deletion, retention and escalation remain open.
- Existing references: `js/services/messagingService.js`; `js/repositories/supabaseMessagingRepository.js`; `tests/in-app-messaging.spec.js`; `tests/messaging-email-notifications.spec.js`
- Acceptance: Verify authorized send/reply, multi-recipient scoping and delivery history; deny external tenants and unauthorized recipients. Record P05-DD-001 scope and seek policy decision on any unresolved SF-13 clause before implementation.
- Evidence required: SF-13: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## CC-004 — Independent entry-context clause

- Source: Phase 04 Final Planning R1 / 03-Slate-V2-Revised-Independent-Clause-Specifications.xlsx#CC-004 (parent SF-01)
- Controlling obligation: Workspace-level; entry Home all authorized, product that product, sidebar last saved; contextual presets not overwrite unless checkbox changed.
- Authority and consumers: Workspace owns saved preferences; EP-006C consumes the Shared Services source-selection projection.
- Interface and lifecycle: Home, product or sidebar entry → all authorized, authorized product, or last saved source selection respectively.
- Validation and boundaries: Contextual choice is transient unless the user changes a checkbox. Deny stale restored sources and foreign workspace data.
- Existing references: `js/services/workspaceService.js`; `tests/supabase-shared-schedule-multicontext.spec.js`
- Acceptance: Visit Home, product and sidebar entry points in that order, reload, and prove a temporary product preset preserves prior saved checkbox state until explicitly changed.
- Evidence required: CC-004 independently: SF-01: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## CC-005 — Independent view preference clause

- Source: Phase 04 Final Planning R1 / 03-Slate-V2-Revised-Independent-Clause-Specifications.xlsx#CC-005 (parent SF-01)
- Controlling obligation: Month Week Day Agenda, last view remembered; desktop Month/mobile true Week.
- Authority and consumers: Workspace-owned user preference; EP-006C owns views.
- Interface and lifecycle: Authorized user's saved view, or device-class default → Month/Week/Day/Agenda. First desktop visit defaults Month; first mobile visit defaults true Week.
- Validation and boundaries: Restore a valid preference within its authorized context; do not transfer another user's preferences.
- Existing references: `tests/schedule/schedule-navigation.spec.js`
- Acceptance: Verify Month/Week/Day/Agenda and first-visit desktop Month/mobile Week, then persist last choice without leaking across users/workspaces.
- Evidence required: CC-005 independently: SF-01: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.

## CC-006 — Independent week-navigation clause

- Source: Phase 04 Final Planning R1 / 03-Slate-V2-Revised-Independent-Clause-Specifications.xlsx#CC-006 (parent SF-01)
- Controlling obligation: Locale week start optional override; prev/next complete weeks.
- Authority and consumers: EP-006C owns date navigation over shared date/time metadata.
- Interface and lifecycle: Effective locale week start or user override + prior/next action → full previous or next seven-day calendar week.
- Validation and boundaries: Validate override and preserve date continuity through month boundaries and DST; never truncate to a partial week.
- Existing references: `tests/schedule/schedule-navigation.spec.js`
- Acceptance: For locale default and explicit week-start override, navigate previous and next complete weeks over month and DST boundaries; verify seven correctly ordered dates.
- Evidence required: CC-006 independently: SF-01: capture setup identifiers, actor/context/entitlements, command/API request and response, UI state where applicable, authoritative record/audit comparison, and evidence for every negative and boundary case.
- Status: Contract defined; runtime implementation and verification pending.
