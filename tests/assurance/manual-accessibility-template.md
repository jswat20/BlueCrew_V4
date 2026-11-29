# EP-001 Manual Accessibility Evidence Template

Status: **unexecuted template**. Completing this document requires separately authorized runtime testing. Framework presence is not compliance evidence.

## Test identity and provenance

- Evidence ID:
- Requirement / architecture references: NFR-01; P3-096
- Commit and artifact digest:
- Environment, browser, operating system, assistive technology and versions:
- Tester and date/time:
- Workspace, role, permission set and product entitlement:
- Screen/workflow/state from `accessibility-registry.js`:
- Synthetic, local runtime or hosted runtime evidence:

## Procedures and observations

For each item record steps, expected result, actual result, pass/fail/not-evaluated, evidence artifact, issue ID and retest status.

1. Keyboard-only: reach and operate every interactive element; verify no trap and equivalent operation.
2. Focus: verify visible indicator, logical order, initial placement, restoration, dialogs, errors and dynamic updates.
3. Screen reader: verify headings, landmarks, names, descriptions, relationships, states and live announcements.
4. Reflow/zoom: verify 200% text zoom and 400% reflow without lost content or two-dimensional scrolling except allowed content.
5. Contrast/non-color: measure text, component and focus contrast; verify meaning is not conveyed by color alone.
6. Target size: measure pointer targets and document any WCAG exception.
7. Errors/recovery: trigger validation and service errors; verify identification, association, correction and preservation of entered data.
8. Timeouts/interruptions: verify warnings, extension controls, preserved work and reauthentication recovery.
9. Dragging: verify a single-pointer alternative for every dragging interaction.
10. Authentication: verify accessible identification, entry, password-manager support and alternatives to cognitive tests.
11. Documents/exports: inspect generated formats for structure, reading order, labels and accessible alternatives.
12. Role/permission variants: repeat applicable flows for each authorized role and permission-denied state.
13. Responsive and orientation variants: repeat at supported desktop/mobile widths and orientations.
14. Motion and reduced motion: identify animation, parallax, auto-updating and movement triggered by interaction; verify pause/stop controls where applicable and honor the operating-system `prefers-reduced-motion` setting without loss of information or operation.

## Completion summary

- Applicable success criteria evaluated:
- Automated results cross-reference:
- Manual passes / failures / not evaluated:
- Uncovered screens, roles, states or workflows:
- Compliance conclusion: **Not evaluated until all applicable evidence is complete and accepted.**
