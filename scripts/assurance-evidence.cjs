'use strict';
const fs = require('node:fs');
const SCHEMA_VERSION = '1.1.0';
const APPROVED_MAPPINGS = Object.freeze({
  'NFR-01': { architectureId: 'P3-096', classification: 'Partial' },
  'NFR-02': { architectureId: 'P3-103', classification: 'Partial' },
  'NFR-03': { architectureId: 'P3-102', classification: 'Partial' },
});
const ROOT_KEYS = new Set(['schemaVersion','evidenceId','mappings','frameworkStatus','complianceStatus','evidenceKind','evidenceSufficiency','provenance','artifacts','notes']);
const FRAMEWORK_STATUSES = new Set(['not-started','implemented','verified']);
const COMPLIANCE_STATUSES = new Set(['not-evaluated','partial','fail']);
const EVIDENCE_KINDS = new Set(['static','synthetic','local-runtime','hosted-runtime']);
const SUFFICIENCY_STATUSES = new Set(['insufficient','eligible-for-independent-review']);
const ENVIRONMENTS = new Set(['static-analysis','synthetic-local','local-runtime','hosted-runtime']);
const EVIDENCE_ENVIRONMENT = Object.freeze({ static:'static-analysis', synthetic:'synthetic-local', 'local-runtime':'local-runtime', 'hosted-runtime':'hosted-runtime' });
const ARTIFACT_TYPES = new Set(['source','test-result','manifest','report','log']);
const SECRET_PATTERNS = [
  /(?:authorization|api[_-]?key|secret|password|token)\s*[:=]\s*["']?[^\s,"']+/i,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:service_role|anon)_key\b/i,
  /\b[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /https?:\/\/[^\s/@:]+:[^\s/@]+@/i,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b(?:\+?1[-. ]?)?\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/,
];
function plainObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype; }
function exactKeys(value, allowed, label, errors) {
  if (!plainObject(value)) { errors.push(`${label} must be an object.`); return false; }
  for (const key of Object.keys(value)) if (!allowed.has(key)) errors.push(`${label} contains an unexpected field.`);
  return true;
}
function safeText(value) { return typeof value === 'string' && value.trim().length > 0 && value.length <= 500 && !/[\r\n]/.test(value); }
function validateEvidence(record) {
  const errors = [];
  try {
    if (!exactKeys(record, ROOT_KEYS, 'record', errors)) return errors;
    for (const key of ['schemaVersion','evidenceId','mappings','frameworkStatus','complianceStatus','evidenceKind','evidenceSufficiency','provenance','artifacts']) if (!(key in record)) errors.push(`Missing required field: ${key}.`);
    if (record.schemaVersion !== SCHEMA_VERSION) errors.push('Unsupported schemaVersion.');
    if (typeof record.evidenceId !== 'string' || !/^EP001-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(record.evidenceId)) errors.push('Invalid evidenceId.');
    if (!FRAMEWORK_STATUSES.has(record.frameworkStatus)) errors.push('Unsupported frameworkStatus.');
    if (!COMPLIANCE_STATUSES.has(record.complianceStatus)) errors.push('Unsupported complianceStatus; compliance pass is not permitted by this framework revision.');
    if (!EVIDENCE_KINDS.has(record.evidenceKind)) errors.push('Unsupported evidenceKind.');
    if (!Array.isArray(record.mappings) || record.mappings.length === 0) errors.push('mappings must be a non-empty array.');
    else {
      const seen = new Set();
      for (const mapping of record.mappings) {
        if (!exactKeys(mapping, new Set(['requirementId','architectureId','historicalClassification']), 'mapping', errors)) continue;
        const approved = APPROVED_MAPPINGS[mapping.requirementId];
        if (!approved) errors.push('Mapping contains an unsupported requirement identifier.');
        else if (mapping.architectureId !== approved.architectureId || mapping.historicalClassification !== approved.classification) errors.push('Requirement-to-architecture or historical-classification mapping is invalid.');
        if (seen.has(mapping.requirementId)) errors.push('Duplicate requirement mapping.');
        seen.add(mapping.requirementId);
      }
    }
    if (exactKeys(record.evidenceSufficiency, new Set(['status','acceptanceRequirements','blockers']), 'evidenceSufficiency', errors)) {
      if (!SUFFICIENCY_STATUSES.has(record.evidenceSufficiency.status)) errors.push('Unsupported evidence sufficiency status.');
      for (const field of ['acceptanceRequirements','blockers']) if (!Array.isArray(record.evidenceSufficiency[field]) || record.evidenceSufficiency[field].some((item) => !safeText(item))) errors.push(`evidenceSufficiency.${field} must be an array of safe non-empty strings.`);
      if (record.evidenceSufficiency.status === 'eligible-for-independent-review' && record.evidenceSufficiency.acceptanceRequirements.length === 0) errors.push('Independent review eligibility requires explicit acceptance requirements.');
    }
    if (exactKeys(record.provenance, new Set(['commit','environment','source','collectedAt']), 'provenance', errors)) {
      if (typeof record.provenance.commit !== 'string' || !/^[0-9a-f]{40}$/.test(record.provenance.commit)) errors.push('Invalid provenance commit.');
      if (!ENVIRONMENTS.has(record.provenance.environment)) errors.push('Unsupported provenance environment.');
      if (EVIDENCE_ENVIRONMENT[record.evidenceKind] && record.provenance.environment !== EVIDENCE_ENVIRONMENT[record.evidenceKind]) errors.push('Evidence kind and provenance environment are inconsistent.');
      if (!safeText(record.provenance.source) || /(?:https?:\/\/|@)/i.test(record.provenance.source)) errors.push('Invalid or unsafe provenance source.');
      if (record.provenance.collectedAt !== undefined && (typeof record.provenance.collectedAt !== 'string' || Number.isNaN(Date.parse(record.provenance.collectedAt)))) errors.push('Invalid provenance collectedAt timestamp.');
    }
    if (!Array.isArray(record.artifacts)) errors.push('artifacts must be an array.');
    else for (const artifact of record.artifacts) {
      if (!exactKeys(artifact, new Set(['artifactId','path','sha256','type']), 'artifact', errors)) continue;
      if (typeof artifact.artifactId !== 'string' || !/^ART-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(artifact.artifactId)) errors.push('Invalid artifactId.');
      if (typeof artifact.path !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(artifact.path) || artifact.path.includes('..') || /:|@/.test(artifact.path)) errors.push('Invalid or unsafe artifact path.');
      if (typeof artifact.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(artifact.sha256)) errors.push('Invalid artifact SHA-256.');
      if (!ARTIFACT_TYPES.has(artifact.type)) errors.push('Unsupported artifact type.');
    }
    if (record.frameworkStatus === 'verified' && Array.isArray(record.artifacts) && record.artifacts.length === 0) errors.push('Verified framework status requires artifacts.');
    if (['static','synthetic'].includes(record.evidenceKind) && record.complianceStatus !== 'not-evaluated') errors.push('Framework-only evidence cannot support an application compliance conclusion.');
    if (record.complianceStatus !== 'not-evaluated' && plainObject(record.evidenceSufficiency) && record.evidenceSufficiency.status === 'insufficient') errors.push('Insufficient evidence cannot support an application compliance conclusion.');
    if (record.notes !== undefined && !safeText(record.notes)) errors.push('notes must be a safe non-empty string.');
    let serialized = '';
    try { serialized = JSON.stringify(record); } catch { errors.push('Record must be serializable.'); }
    if (serialized && SECRET_PATTERNS.some((pattern) => pattern.test(serialized))) errors.push('Sensitive or credential-like content detected.');
  } catch { errors.push('Controlled validation failure.'); }
  return [...new Set(errors)];
}
function validFixture() {
  return {
    schemaVersion: SCHEMA_VERSION, evidenceId: 'EP001-STATIC-001',
    mappings: [{ requirementId: 'NFR-01', architectureId: 'P3-096', historicalClassification: 'Partial' }],
    frameworkStatus: 'verified', complianceStatus: 'not-evaluated', evidenceKind: 'static',
    evidenceSufficiency: { status: 'insufficient', acceptanceRequirements: ['Separately authorized runtime and manual evidence must be independently accepted.'], blockers: ['Application evidence has not been collected.'] },
    provenance: { commit: '11fc8e6934c0fb1171bb5702687f84c6c7ddd604', environment: 'static-analysis', source: 'local-node-test' },
    artifacts: [{ artifactId: 'ART-TEST-001', path: 'tests/assurance/accessibility.spec.js', sha256: 'a'.repeat(64), type: 'source' }],
  };
}
function selfTest() {
  const valid = validFixture();
  const cases = [
    ['valid', valid, true], ['null root', null, false], ['false compliance', { ...valid, complianceStatus: 'pass' }, false],
    ['synthetic pass', { ...valid, evidenceKind: 'synthetic', complianceStatus: 'pass' }, false],
    ['bad mapping', { ...valid, mappings: [{ requirementId: 'NFR-01', architectureId: 'P3-103', historicalClassification: 'Partial' }] }, false],
    ['nested credential', { ...valid, provenance: { ...valid.provenance, authorization: 'synthetic-secret' } }, false],
    ['personal field', { ...valid, provenance: { ...valid.provenance, customerEmail: 'person@example.invalid' } }, false],
    ['credential URL', { ...valid, provenance: { ...valid.provenance, source: 'https://user:synthetic@example.invalid' } }, false],
    ['contradictory provenance', { ...valid, provenance: { ...valid.provenance, environment: 'hosted-runtime' } }, false],
    ['personal data in notes', { ...valid, notes: 'synthetic.person@example.invalid' }, false],
    ['malformed provenance', { ...valid, provenance: [] }, false], ['unknown artifact field', { ...valid, artifacts: [{ ...valid.artifacts[0], payload: {} }] }, false],
    ['empty artifact', { ...valid, artifacts: [{}] }, false],
  ];
  for (const [name, fixture, expectedValid] of cases) if ((validateEvidence(fixture).length === 0) !== expectedValid) throw new Error(`Validator self-test failed: ${name}.`);
  process.stdout.write(`EP-001 assurance evidence validator self-test: PASS (${cases.length} cases)\n`);
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--self-test') selfTest();
  else if (args.length) {
    let failed = false;
    for (const file of args) {
      let errors;
      try { errors = validateEvidence(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { errors = ['Input could not be parsed as JSON.']; }
      process.stdout.write(`${file}: ${errors.length ? `FAIL\n${errors.join('\n')}\n` : 'PASS\n'}`); failed ||= errors.length > 0;
    }
    process.exitCode = failed ? 1 : 0;
  } else { process.stderr.write('Usage: node scripts/assurance-evidence.cjs --self-test | <local-json> [...]\n'); process.exitCode = 2; }
}
module.exports = { SCHEMA_VERSION, APPROVED_MAPPINGS, validateEvidence, validFixture };
