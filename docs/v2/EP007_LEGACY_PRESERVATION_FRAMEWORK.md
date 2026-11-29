# EP-007 legacy preservation framework

Status: non-behavioral preservation framework created under P05-AUTH-003B. Registry inclusion is not operational parity, implementation acceptance, or retirement authority.

## Purpose and authority

This framework protects the 22 authoritative legacy capabilities and preserves AUD-F1 through AUD-F9 while V2 evolves. It implements no correction and changes no route, workflow, test, database, runtime, CI, or deployment behavior. The EP-007 mapped independent-clause inventory is explicitly zero.

The originating game domain continues to own competition scheduling and whether officials are required. Officials Management owns staffing requirements, crew positions, assignments, claims, offers, eligibility, compensation-related operational records, and their authorized workflows. Preservation evidence must not blur this boundary.

## Evidence states

| State | Meaning |
|---|---|
| Registered | Exact capability/AUD identifier and preservation metadata exist. |
| Static candidate evidence | Source/test reference identified; execution and parity not established. |
| Historical evidence | Prior observation retained with its date/environment limits. |
| Runtime evidence pending | Current behavior requires separate authorization and evidence. |
| Parity accepted | Future independent reviewer/owner acceptance; never inferred by this framework. |
| Retirement authorized | Requires separate explicit owner authorization; all current entries are `No`. |

## Registry contract

`scripts/legacy-preservation/legacy-capability-registry.cjs` is static data. It contains exactly the authoritative CAP IDs and AUD IDs, descriptions, source/test candidates, related requirements, preservation obligations, evidence expectations, and limitations. It must not import application code or access environment-dependent services.

`scripts/legacy-preservation/check-registry.cjs` is an explicit offline checker, outside Playwright discovery and package scripts. It validates exact identifier sets, uniqueness, required metadata, permitted status values, and repository-relative reference syntax. A successful check proves registry structural completeness only.

## Capability preservation rule

Before any future package changes an affected capability, the package must:

1. identify every affected CAP and AUD ID;
2. recover original and current routes/entry points, actors/roles, state transitions, commands/interfaces, data ownership, database policies, tests/fixtures, and historical evidence;
3. define positive, error, authorization, boundary, data-history, and deep-link acceptance;
4. compare stable identifiers, counts, statuses, history, and field-level disclosure;
5. preserve or explicitly migrate data with rollback/recovery design;
6. produce current environment/commit evidence;
7. obtain independent and owner acceptance before redirect or retirement.

Screen similarity, source presence, or a passing synthetic test does not establish parity.

## AUD preservation

The nine historical audit findings remain `Unverified` and are not corrected here:

- AUD-F1: compact mobile navigation and immediate dashboard heading/daily-status visibility at 320/390 widths; viewport height remains detailed design.
- AUD-F2: caption/control associations, names, keyboard, focus/errors, and applicable screen-reader behavior.
- AUD-F3: P04-DD-001 Option A—selected day, otherwise league-local today, editable date, timezone/DST safeguards.
- AUD-F4: offseason clarity, empty versus historical activity, dates, and approved metrics; denominator decisions remain open.
- AUD-F5: onboarding instructions, required steps, approval/readiness, and appropriate umpire/parent guidance.
- AUD-F6: four authoritative assignment entry points and their route/task/time-horizon/filter behavior.
- AUD-F7: independent tournament format and crew-size controls plus game-owner/staffing ownership.
- AUD-F8: natural numeric ordering while preserving explicit configured league order.
- AUD-F9: claim-cutoff consistency across counts, lists, and submission before/at/after cutoff, including stale open page.

## Future evidence

Future evidence uses `docs/v2/EP007_MANUAL_PARITY_EVIDENCE_TEMPLATE.md`. Missing or stale evidence is `Not evaluated`, never pass. Hosted verification, Playwright, database access, correction, redirect, or retirement requires separate authorization under EP-007B or another approved package.

## Rollback

EP-007A creates four independent files and changes no application state. File-level rollback is removal/reversion of those four files. No database or hosted recovery applies.
