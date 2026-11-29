'use strict';

const LEGACY_CAPABILITIES = [
  ['CAP-OM-001', 'Public account registration and requested role'],
  ['CAP-OM-002', 'Administrative account approval and rejection'],
  ['CAP-OM-003', 'Workspace registration invitations'],
  ['CAP-OM-004', 'Official directory and personnel profile management'],
  ['CAP-OM-005', 'Game creation, editing, lifecycle and cancellation'],
  ['CAP-OM-006', 'Schedule game import with validation preview'],
  ['CAP-OM-007', 'Crew positions, direct assignment, removal and locking'],
  ['CAP-OM-008', 'Open assignments and official claim submission'],
  ['CAP-OM-009', 'Pending claim administration and decision history'],
  ['CAP-OM-010', 'Concurrent claim and duplicate-confirmation protection'],
  ['CAP-OM-011', 'Assignment decline, release and reopening'],
  ['CAP-OM-012', 'Availability entry, time windows and administrative finder'],
  ['CAP-OM-013', 'Assignment eligibility, conflict checking, workload and recommendations'],
  ['CAP-OM-014', 'Official schedule, game-day details and completion reporting'],
  ['CAP-OM-015', 'In-app notifications, transactional communications and reminders'],
  ['CAP-OM-016', 'Operational monitoring and system incident handling'],
  ['CAP-OM-017', 'Role-, workspace- and page-scoped authorization'],
  ['CAP-SH-001', 'Reports, filters, presets and exports'],
  ['CAP-LM-001', 'League structure, seasons and schedule proposals'],
  ['CAP-TM-001', 'Tournament setup, pool play, brackets, results and publishing'],
  ['CAP-FS-001', 'Facility, resource, availability, closure and reservation management'],
  ['CAP-SD-001', 'Staging release guards and production-ref rejection'],
];

const accessibilityRegistry = Object.freeze({
  schemaVersion: '1.0.0',
  requirementRefs: ['NFR-01', 'P3-096'],
  target: 'WCAG 2.2 Level AA',
  evidenceStatus: 'framework-only',
  contexts: [
    { id: 'public', roles: ['anonymous'], states: ['default', 'validation', 'pending', 'error'] },
    { id: 'workspace-member', roles: ['member', 'administrator'], states: ['default', 'empty', 'loading', 'error', 'permission-denied'] },
    { id: 'official', roles: ['official', 'assigner', 'administrator'], states: ['default', 'claimable', 'pending', 'assigned', 'locked', 'completed'] },
    { id: 'system-operations', roles: ['authorized-operator'], states: ['healthy', 'warning', 'incident', 'resolved'] },
  ],
  screenFamilies: [
    'authentication-and-registration', 'workspace-and-navigation', 'directory-and-accounts',
    'scheduling-and-game-detail', 'claims-and-assignments', 'availability',
    'reports-and-exports', 'operations-health', 'league-management',
    'tournament-management', 'facility-scheduling', 'release-guards',
  ],
  workflows: LEGACY_CAPABILITIES.map(([capabilityId, name]) => ({
    capabilityId, name, coverage: 'registry-only', automatedEvidence: [], manualEvidence: [],
  })),
  automatedRuleScope: {
    standard: 'WCAG 2.2 AA rules supported by the installed axe-core version',
    limitations: [
      'Automation cannot establish full WCAG conformance.',
      'Rules requiring human judgment remain manual.',
      'Authenticated roles, transient states, documents, exports, and cross-page workflows require explicit fixtures and manual review.',
    ],
  },
  manualObligations: [
    'keyboard-only operation', 'visible focus and focus order', 'focus management after state changes',
    'screen-reader names, roles, states, and announcements', 'reflow and zoom', 'contrast and non-color cues',
    'target size', 'errors and recovery', 'timeouts and interruptions', 'dragging alternatives',
    'authentication accessibility', 'documents and exports', 'role and permission variants', 'motion and reduced-motion preferences',
  ],
  coverageGaps: [
    'No runtime or browser evidence has been collected.',
    'No route inventory is asserted because routes are outside EP-001 evidence authorization.',
    'Each registry-only workflow requires implementation-specific screen, state, role, automated, and manual evidence before compliance can be evaluated.',
  ],
});

function validateAccessibilityRegistry(registry = accessibilityRegistry) {
  const errors = [];
  if (!/^\d+\.\d+\.\d+$/.test(registry.schemaVersion || '')) errors.push('schemaVersion must be semantic.');
  if (registry.target !== 'WCAG 2.2 Level AA') errors.push('Target must remain WCAG 2.2 Level AA.');
  const ids = registry.workflows.map((item) => item.capabilityId);
  const expected = LEGACY_CAPABILITIES.map(([id]) => id);
  if (ids.length !== 22 || new Set(ids).size !== 22) errors.push('Exactly 22 unique legacy capabilities are required.');
  for (const id of expected) if (!ids.includes(id)) errors.push(`Missing legacy capability ${id}.`);
  if (!registry.coverageGaps.length) errors.push('Coverage gaps must be explicit.');
  return errors;
}

async function runAuthorizedAxeScan(page, options = {}) {
  if (process.env.EP001_RUNTIME_ASSURANCE_AUTHORIZED !== 'true') {
    throw new Error('Runtime accessibility collection is disabled; explicit authorization is required.');
  }
  if (!page) throw new Error('A Playwright page is required.');
  const { AxeBuilder } = require('@axe-core/playwright');
  const builder = new AxeBuilder({ page }).withTags(options.tags || ['wcag2a', 'wcag2aa', 'wcag22aa']);
  return builder.analyze();
}

module.exports = { LEGACY_CAPABILITIES, accessibilityRegistry, validateAccessibilityRegistry, runAuthorizedAxeScan };
