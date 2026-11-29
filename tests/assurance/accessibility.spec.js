'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { accessibilityRegistry, validateAccessibilityRegistry, runAuthorizedAxeScan } = require('./accessibility-registry');
const { validateEvidence, validFixture } = require('../../scripts/assurance-evidence.cjs');

if (require.main === module) {
  test('registry is internally valid and preserves all 22 legacy capabilities', () => {
    assert.deepEqual(validateAccessibilityRegistry(), []);
    assert.equal(accessibilityRegistry.workflows.length, 22);
    assert.ok(accessibilityRegistry.manualObligations.includes('keyboard-only operation'));
  });

  test('framework evidence is not represented as compliance evidence', () => {
    assert.equal(accessibilityRegistry.evidenceStatus, 'framework-only');
    assert.ok(accessibilityRegistry.coverageGaps.some((gap) => gap.includes('No runtime')));
  });

  test('runtime scanner fails closed without explicit authorization', async () => {
    const previous = process.env.EP001_RUNTIME_ASSURANCE_AUTHORIZED;
    delete process.env.EP001_RUNTIME_ASSURANCE_AUTHORIZED;
    await assert.rejects(() => runAuthorizedAxeScan({}), /disabled/);
    if (previous === undefined) delete process.env.EP001_RUNTIME_ASSURANCE_AUTHORIZED;
    else process.env.EP001_RUNTIME_ASSURANCE_AUTHORIZED = previous;
  });

  test('strict evidence validation accepts only the approved mapping', () => {
    assert.deepEqual(validateEvidence(validFixture()), []);
    assert.ok(validateEvidence({ ...validFixture(), mappings: [{ requirementId: 'NFR-02', architectureId: 'P3-102', historicalClassification: 'Partial' }] }).length);
  });

  test('static synthetic and runtime labels cannot establish a compliance pass', () => {
    for (const evidenceKind of ['static', 'synthetic', 'local-runtime', 'hosted-runtime']) {
      assert.ok(validateEvidence({ ...validFixture(), evidenceKind, complianceStatus: 'pass' }).length);
    }
  });

  test('malformed roots nested fields personal data and credential URLs fail safely', () => {
    assert.ok(validateEvidence(null).length);
    assert.ok(validateEvidence({ ...validFixture(), provenance: { ...validFixture().provenance, authorization: 'synthetic-value' } }).length);
    assert.ok(validateEvidence({ ...validFixture(), provenance: { ...validFixture().provenance, customerEmail: 'person@example.invalid' } }).length);
    assert.ok(validateEvidence({ ...validFixture(), provenance: { ...validFixture().provenance, source: 'https://user:synthetic@example.invalid' } }).length);
    assert.ok(validateEvidence({ ...validFixture(), provenance: { ...validFixture().provenance, environment: 'hosted-runtime' } }).length);
    assert.ok(validateEvidence({ ...validFixture(), notes: 'synthetic.person@example.invalid' }).length);
    assert.ok(validateEvidence({ ...validFixture(), evidenceKind: 'synthetic', complianceStatus: 'partial', provenance: { ...validFixture().provenance, environment: 'synthetic-local' }, evidenceSufficiency: { ...validFixture().evidenceSufficiency, status: 'eligible-for-independent-review' } }).length);
  });
}
