'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const THRESHOLDS_MS = Object.freeze({ LCP_P75: 2500, INP_P75: 200, READ_P95: 500, MUTATION_P95: 1000, DASHBOARD_P95: 2000, STANDARD_REPORT_P95: 10000 });
const THRESHOLDS_RATIO = Object.freeze({ CLS_P75: 0.1 });

function percentileNearestRank(samples, percentile) {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  if (!(percentile > 0 && percentile <= 1)) throw new RangeError('percentile must be in (0, 1].');
  if (samples.some((value) => !Number.isFinite(value) || value < 0)) throw new TypeError('samples must be finite non-negative numbers.');
  const ordered = [...samples].sort((a, b) => a - b);
  return ordered[Math.ceil(percentile * ordered.length) - 1];
}

function evaluateThreshold(samples, percentile, maximum) {
  try {
    if (typeof percentile !== 'number' || !Number.isFinite(percentile) || percentile <= 0 || percentile > 1) throw new RangeError('percentile must be a finite number in (0, 1].');
    if (typeof maximum !== 'number' || !Number.isFinite(maximum) || maximum < 0) throw new RangeError('maximum must be a finite non-negative number.');
    const observed = percentileNearestRank(samples, percentile);
    return observed === null
      ? { thresholdResult: 'not-evaluated', reason: 'missing-samples', observed: null, maximum, complianceStatus: 'not-evaluated' }
      : { thresholdResult: observed <= maximum ? 'within-threshold' : 'exceeds-threshold', observed, maximum, complianceStatus: 'not-evaluated' };
  } catch (error) {
    return { thresholdResult: 'invalid', reason: error.message, observed: null, maximum, complianceStatus: 'not-evaluated' };
  }
}

function assessEvidenceSufficiency({ samples, samplingPolicy }) {
  if (!Array.isArray(samples) || samples.length === 0) return { status: 'insufficient', reason: 'missing-samples', complianceStatus: 'not-evaluated' };
  if (samples.some((value) => !Number.isFinite(value) || value < 0)) return { status: 'insufficient', reason: 'invalid-samples', complianceStatus: 'not-evaluated' };
  if (!samplingPolicy || typeof samplingPolicy.policyId !== 'string' || !samplingPolicy.policyId.trim()) return { status: 'insufficient', reason: 'formal-sampling-policy-identity-required', complianceStatus: 'not-evaluated' };
  if (!samplingPolicy.approvalProvenance || !Number.isInteger(samplingPolicy.requiredSampleCount) || !samplingPolicy.measurementConditions) return { status: 'insufficient', reason: 'formal-policy-approval-and-conditions-required', complianceStatus: 'not-evaluated' };
  return { status: 'insufficient', reason: 'od-039-open-no-approved-policy', complianceStatus: 'not-evaluated' };
}

if (require.main === module) {
  test('nearest-rank percentile is deterministic', () => {
    assert.equal(percentileNearestRank([100, 20, 30, 40], 0.75), 40);
    assert.equal(percentileNearestRank([1, 2, 3, 4, 5], 0.95), 5);
  });

  test('missing samples never pass', () => assert.deepEqual(evaluateThreshold([], 0.75, 100), {
    thresholdResult: 'not-evaluated', reason: 'missing-samples', observed: null, maximum: 100, complianceStatus: 'not-evaluated',
  }));

  test('boundary is inclusive and failures remain explicit', () => {
    assert.equal(evaluateThreshold([2500], 0.75, THRESHOLDS_MS.LCP_P75).thresholdResult, 'within-threshold');
    assert.equal(evaluateThreshold([0.11], 0.75, THRESHOLDS_RATIO.CLS_P75).thresholdResult, 'exceeds-threshold');
    assert.equal(evaluateThreshold([2500], 0.75, THRESHOLDS_MS.LCP_P75).complianceStatus, 'not-evaluated');
  });

  test('invalid and illustrative samples remain insufficient without approved policy', () => {
    assert.equal(evaluateThreshold([-1], 0.95, 500).thresholdResult, 'invalid');
    assert.equal(assessEvidenceSufficiency({ samples: [500], samplingPolicy: null }).status, 'insufficient');
    assert.equal(assessEvidenceSufficiency({ samples: [500], samplingPolicy: { approved: true } }).status, 'insufficient');
    assert.equal(assessEvidenceSufficiency({ samples: [500], samplingPolicy: { policyId: 'SELF', approved: true, approvalProvenance: 'caller', requiredSampleCount: 1, measurementConditions: {} } }).reason, 'od-039-open-no-approved-policy');
  });

  test('invalid percentile and threshold parameters produce controlled invalid results', () => {
    for (const percentile of [null, '0.95', NaN, Infinity, -0.1, 0, 1.1]) assert.equal(evaluateThreshold([1], percentile, 1).thresholdResult, 'invalid');
    for (const maximum of [null, '1', NaN, Infinity, -1]) assert.equal(evaluateThreshold([1], 0.95, maximum).thresholdResult, 'invalid');
    assert.equal(evaluateThreshold([0], 1, 0).thresholdResult, 'within-threshold');
  });
}

module.exports = { THRESHOLDS_MS, THRESHOLDS_RATIO, percentileNearestRank, evaluateThreshold, assessEvidenceSufficiency };
