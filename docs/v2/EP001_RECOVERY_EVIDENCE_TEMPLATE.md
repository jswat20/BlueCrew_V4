# EP-001 Recovery Evidence Template

Status: **unexecuted template**. No backup, restore, failover or recovery drill is authorized or represented.

| Asset category | Approved objective | Backup source and frequency | Integrity and provider-capability evidence | Recovery procedure reference / authorization / owner | Actual timestamps, loss, duration and integrity result | Component objective verification / limitations / acceptance |
|---|---|---|---|---|---|---|
| Database | RPO 15 minutes; RTO 4 hours | Not yet validated | Backup identifier, immutable timestamp, encryption/retention evidence and provider restoration capability not yet validated | Procedure reference TBD; exercise not authorized; owner TBD | Not executed | RPO/RTO unverified; not accepted |
| Documents | RPO 24 hours; RTO 8 hours | Not yet validated | Version/snapshot identifiers, storage retention and provider retrieval capability not yet validated | Procedure reference TBD; exercise not authorized; owner TBD | Not executed | RPO/RTO unverified; not accepted |
| Release artifacts | RPO each release; RTO 1 hour | Not yet validated | Commit, artifact SHA-256, provenance, registry retention and provider retrieval capability not yet validated | Procedure reference TBD; exercise not authorized; owner TBD | Not executed | RPO/RTO unverified; not accepted |
| Configuration | RPO each change; RTO 4 hours | Not yet validated | Versioned non-secret configuration, change history and provider/version-control recovery capability not yet validated | Procedure reference TBD; exercise not authorized; owner TBD | Not executed | RPO/RTO unverified; not accepted |
| Derived data | Rebuildable; RTO 24 hours | Source-of-truth frequency not yet validated | Source integrity, rebuild dependencies and required provider capabilities not yet validated | Procedure reference TBD; exercise not authorized; owner TBD | Not executed | Rebuildability/RTO unverified; not accepted |

## Drill record (complete only under separate authorization)

- Drill ID, scope and approving authority:
- Isolated environment and safety controls:
- Starting evidence and integrity checks:
- Recovery start, restore point, completion and validation timestamps:
- Calculated data loss / achieved RPO:
- Calculated elapsed recovery / achieved RTO:
- Functional and data-integrity validation:
- Deviations, incidents, rollback and evidence locations:
- Acceptance authority and decision:

Credentials, tokens, authorization headers, personal data and production content must not be embedded in evidence artifacts.
