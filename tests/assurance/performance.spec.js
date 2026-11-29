'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluateThreshold, assessEvidenceSufficiency } = require('./performance-math.spec');
const METRICS = new Set(['LCP_P75','INP_P75','CLS_P75','READ_P95','MUTATION_P95','DASHBOARD_P95','STANDARD_REPORT_P95']);
const EXPECTED_UNITS = Object.freeze({ LCP_P75:'ms', INP_P75:'ms', CLS_P75:'ratio', READ_P95:'ms', MUTATION_P95:'ms', DASHBOARD_P95:'ms', STANDARD_REPORT_P95:'ms' });
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype; }
function exact(value, keys, label, errors) {
  if (!object(value)) { errors.push(`${label} must be an object.`); return false; }
  for (const key of Object.keys(value)) if (!keys.includes(key)) errors.push(`${label} contains an unknown field.`);
  return true;
}
function text(value) { return typeof value === 'string' && value.trim().length > 0; }
function validateBenchmarkManifest(m) {
  const e = [];
  try {
    const root = ['schemaVersion','commit','artifactDigest','browser','device','network','backend','dataVolume','workload','operationDefinitions','samplingConditions','evidenceKind'];
    if (!exact(m, root, 'manifest', e)) return e;
    for (const k of root) if (!(k in m)) e.push(`Missing ${k}.`);
    if (m.schemaVersion !== '1.0.0') e.push('Invalid schemaVersion.');
    if (typeof m.commit !== 'string' || !/^[0-9a-f]{40}$/.test(m.commit)) e.push('Invalid commit.');
    if (typeof m.artifactDigest !== 'string' || !/^[0-9a-f]{64}$/.test(m.artifactDigest)) e.push('Invalid artifactDigest.');
    if (exact(m.browser, ['name','version'], 'browser', e) && (!text(m.browser.name) || !text(m.browser.version))) e.push('Invalid browser.');
    if (exact(m.device, ['category','operatingSystem'], 'device', e) && (!['desktop','mobile','tablet'].includes(m.device.category) || !text(m.device.operatingSystem))) e.push('Invalid device.');
    if (exact(m.network, ['profile','latencyMs','downMbps','upMbps'], 'network', e) && (!text(m.network.profile) || !Number.isFinite(m.network.latencyMs) || m.network.latencyMs < 0 || !Number.isFinite(m.network.downMbps) || m.network.downMbps <= 0 || !Number.isFinite(m.network.upMbps) || m.network.upMbps <= 0)) e.push('Invalid network.');
    if (exact(m.backend, ['environment','region'], 'backend', e) && (!['synthetic','local','staging'].includes(m.backend.environment) || !text(m.backend.region))) e.push('Invalid backend.');
    if (exact(m.dataVolume, ['datasetLabel','recordCounts'], 'dataVolume', e)) {
      if (!text(m.dataVolume.datasetLabel) || !object(m.dataVolume.recordCounts) || Object.keys(m.dataVolume.recordCounts).length === 0 || Object.values(m.dataVolume.recordCounts).some((v) => !Number.isInteger(v) || v < 0)) e.push('Invalid dataVolume.');
    }
    if (exact(m.workload, ['name','description','concurrency','steps'], 'workload', e) && (!text(m.workload.name) || !text(m.workload.description) || !Number.isInteger(m.workload.concurrency) || m.workload.concurrency < 1 || !Array.isArray(m.workload.steps) || m.workload.steps.length === 0 || m.workload.steps.some((v) => !text(v)))) e.push('Invalid workload.');
    if (!Array.isArray(m.operationDefinitions) || m.operationDefinitions.length === 0) e.push('Invalid operationDefinitions.');
    else {
      const ids = new Set();
      for (const op of m.operationDefinitions) {
        if (!exact(op, ['id','metric','unit','boundaryStart','boundaryEnd'], 'operation', e) || typeof op.id !== 'string' || !/^[A-Z][A-Z0-9_-]+$/.test(op.id) || !METRICS.has(op.metric) || op.unit !== EXPECTED_UNITS[op.metric] || !text(op.boundaryStart) || !text(op.boundaryEnd)) e.push('Invalid operation definition.');
        if (object(op) && ids.has(op.id)) e.push('Operation identifiers must be unique.');
        if (object(op)) ids.add(op.id);
      }
    }
    if (exact(m.samplingConditions, ['policyId','approved','sampleCount','warmupCount'], 'samplingConditions', e) && (!text(m.samplingConditions.policyId) || typeof m.samplingConditions.approved !== 'boolean' || !Number.isInteger(m.samplingConditions.sampleCount) || m.samplingConditions.sampleCount < 1 || !Number.isInteger(m.samplingConditions.warmupCount) || m.samplingConditions.warmupCount < 0)) e.push('Invalid samplingConditions.');
    if (!['synthetic','local-runtime','hosted-runtime'].includes(m.evidenceKind)) e.push('Invalid evidenceKind.');
  } catch { e.push('Controlled manifest validation failure.'); }
  return [...new Set(e)];
}
function validManifest() {
  return { schemaVersion:'1.0.0', commit:'1'.repeat(40), artifactDigest:'a'.repeat(64), browser:{name:'Synthetic Browser',version:'1'}, device:{category:'desktop',operatingSystem:'Synthetic OS'}, network:{profile:'declared',latencyMs:0,downMbps:1,upMbps:1}, backend:{environment:'synthetic',region:'synthetic-region'}, dataVolume:{datasetLabel:'synthetic',recordCounts:{records:0}}, workload:{name:'synthetic',description:'Declared test workload',concurrency:1,steps:['one declared operation']}, operationDefinitions:[{id:'READ_1',metric:'READ_P95',unit:'ms',boundaryStart:'request start',boundaryEnd:'response complete'}], samplingConditions:{policyId:'UNAPPROVED-ILLUSTRATIVE',approved:false,sampleCount:1,warmupCount:0}, evidenceKind:'synthetic' };
}
function collectRuntimePerformance() {
  if (process.env.EP001_RUNTIME_ASSURANCE_AUTHORIZED !== 'true') throw new Error('Runtime performance collection is disabled.');
  throw new Error('No runtime adapter is configured by EP-001.');
}
if (require.main === module) {
  test('schema and JavaScript validator share required root fields and evidence kinds', () => {
    const schema = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/benchmark-manifest.schema.json'),'utf8'));
    assert.deepEqual(schema.required, ['schemaVersion','commit','artifactDigest','browser','device','network','backend','dataVolume','workload','operationDefinitions','samplingConditions','evidenceKind']);
    assert.deepEqual(schema.properties.evidenceKind.enum, ['synthetic','local-runtime','hosted-runtime']);
    for (const name of ['browser','device','network','backend','dataVolume','workload','operation','sampling']) {
      assert.equal(schema.$defs[name].additionalProperties, false);
      assert.ok(schema.$defs[name].required.length);
    }
    assert.equal(schema.$defs.operation.properties.boundaryStart.pattern, '.*\\S.*');
    assert.deepEqual(validateBenchmarkManifest(validManifest()), []);
  });
  test('malformed and unknown manifest values are rejected', () => {
    const v=validManifest();
    for (const bad of [{...v,commit:'bad'},{...v,artifactDigest:'bad'},{...v,browser:null},{...v,dataVolume:{}},{...v,operationDefinitions:[{}]},{...v,evidenceKind:'actual'},{...v,unknown:true}]) assert.ok(validateBenchmarkManifest(bad).length);
    assert.ok(validateBenchmarkManifest({...v,operationDefinitions:[{...v.operationDefinitions[0],unit:'ratio'}]}).length);
    assert.ok(validateBenchmarkManifest({...v,operationDefinitions:[{...v.operationDefinitions[0],metric:'CLS_P75',unit:'ms'}]}).length);
    assert.ok(validateBenchmarkManifest({...v,operationDefinitions:[v.operationDefinitions[0],{...v.operationDefinitions[0]}]}).length);
    assert.ok(validateBenchmarkManifest({...v,operationDefinitions:[{...v.operationDefinitions[0],boundaryStart:'   '}]}).length);
  });
  test('threshold math remains separate from sufficiency', () => {
    assert.equal(evaluateThreshold([500],.95,500).thresholdResult,'within-threshold');
    assert.equal(assessEvidenceSufficiency({samples:[500],samplingPolicy:null}).status,'insufficient');
    assert.equal(assessEvidenceSufficiency({samples:[500],samplingPolicy:{approved:true}}).status,'insufficient');
  });
  test('runtime collection fails closed', () => assert.throws(collectRuntimePerformance,/disabled/));
}
module.exports = { validateBenchmarkManifest, validManifest, collectRuntimePerformance };
