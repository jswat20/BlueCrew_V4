# EP-001 Assurance Framework

EP-001 establishes non-runtime assurance scaffolding for NFR-01, NFR-02 and NFR-03. It does not establish product compliance, satisfy a release gate, or change the Phase 02 R2 **Partial** classifications.

## Accessibility — NFR-01 / P3-096

The target is WCAG 2.2 Level AA. `tests/assurance/accessibility-registry.js` versions the coverage registry and maps all 22 preserved legacy capabilities to evidence placeholders without asserting routes. The optional Axe adapter is lazy-loaded and fails closed unless `EP001_RUNTIME_ASSURANCE_AUTHORIZED=true`; EP-001 does not authorize setting it. Automated analysis must be supplemented by the manual protocol. Missing evidence is `not-evaluated`, never a pass.

## Performance — NFR-02 / P3-103

The deterministic nearest-rank functions encode the approved limits: p75 LCP 2500 ms, p75 INP 200 ms, p75 CLS 0.1, p95 reads 500 ms, p95 mutations 1000 ms, p95 dashboards 2000 ms and p95 standard reports 10000 ms. Complex reports remain background work. Percentile and maximum-threshold parameters must be finite numbers within their valid boundaries. A threshold result is mathematical only and never a compliance conclusion.

No workload, concurrency, data volume, environment, browser/device/network profile, solver completion threshold or sampling policy is invented; OD-039 remains open. Consequently, caller-supplied `approved: true` values cannot make evidence sufficient. A future policy must have an authoritative policy identity, approval authority and provenance, metric-specific required sample counts, warm-up rules, aggregation/exclusion rules, workload/concurrency/data-volume conditions, browser/device/network/backend conditions and measurement boundaries. Those conditions must be formally approved and implemented before sufficiency can become eligible for independent review.

The JSON Schema is the controlling structural contract. The JavaScript validator mirrors its required fields, types, non-whitespace strings, enumerations and additional-property restrictions, and adds cross-record semantic checks: unique operation identifiers and metric-unit consistency (CLS ratio; all timing metrics milliseconds). Synthetic and runtime evidence remain distinct.

## Recovery — NFR-03 / P3-102

The recovery template preserves the approved objectives while marking them unverified: database RPO 15 minutes/RTO 4 hours; documents RPO 24 hours/RTO 8 hours; release artifacts RPO each release/RTO 1 hour; configuration RPO each change/RTO 4 hours; derived data rebuildable/RTO 24 hours. No recovery drill was performed.

## Evidence controls

`scripts/assurance-evidence.cjs` accepts local JSON only and strictly validates schema version, identifiers, the three approved requirement/architecture/Partial mappings, enumerated statuses, evidence sufficiency, provenance, and structured artifact references. Evidence kind must correspond to its provenance environment: static/static-analysis, synthetic/synthetic-local, local-runtime/local-runtime or hosted-runtime/hosted-runtime. Root and nested objects use explicit allowlists. Static or synthetic framework evidence cannot support any application compliance conclusion, and this revision rejects application compliance `pass` entirely. Future application acceptance requires separately authorized, requirement-specific runtime and manual evidence, an approved sampling policy where applicable, complete coverage, and independent acceptance; none is currently satisfied. Common credential and obvious personal-data pattern detection is defense-in-depth and cannot guarantee detection of every sensitive value. Human review and source redaction remain required. The validator does not connect to applications, networks or databases.

## Regression discovery isolation

`playwright.config.js` sets `testDir: "./tests"` and does not override Playwright's default `.spec`/`.test` matching, so the three Node `.spec.js` files are statically discoverable by Playwright. Each file now registers Node tests only inside `if (require.main === module)`. When Playwright imports the files, they expose helpers but register no `node:test` cases, perform no runtime collection and do not alter application tests. The isolated npm command executes each file directly with `node --test`. This conclusion is based only on static source inspection; Playwright was not executed.

## Authorized commands

- `npm run test:assurance:framework` — Node built-in deterministic tests only.
- `npm run verify:assurance:evidence` — local validator self-test only.

These scripts are intentionally isolated from the existing `test`, build, start and release scripts. Runtime collection, Playwright execution, application startup, builds, hosted verification and recovery exercises require separate authorization.
