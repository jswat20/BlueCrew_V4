#!/usr/bin/env node
"use strict";

const registry = require("./legacy-capability-registry.cjs");

const EXPECTED_CAPABILITY_IDS = Object.freeze([
  "CAP-OM-001", "CAP-OM-002", "CAP-OM-003", "CAP-OM-004", "CAP-OM-005",
  "CAP-OM-006", "CAP-OM-007", "CAP-OM-008", "CAP-OM-009", "CAP-OM-010",
  "CAP-OM-011", "CAP-OM-012", "CAP-OM-013", "CAP-OM-014", "CAP-OM-015",
  "CAP-OM-016", "CAP-OM-017", "CAP-SH-001", "CAP-LM-001", "CAP-TM-001",
  "CAP-FS-001", "CAP-SD-001"
]);
const EXPECTED_AUD_IDS = Object.freeze([
  "AUD-F1", "AUD-F2", "AUD-F3", "AUD-F4", "AUD-F5",
  "AUD-F6", "AUD-F7", "AUD-F8", "AUD-F9"
]);
const CAPABILITY_FIELDS = Object.freeze([
  "id", "name", "description", "sourceReferences", "testReferences", "relatedRequirements",
  "preservationObligation", "futureEvidence", "status", "retirementAuthorized"
]);
const AUD_FIELDS = Object.freeze(["id", "statement", "classification", "futureEvidence"]);
const ALLOWED_STATUS = "preservation_required_runtime_parity_pending";
const REFERENCE_PATTERN = /^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+(?:\:\d+(?:-\d+)?)?$/;

function add(errorList, condition, message) {
  if (!condition) errorList.push(message);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validateExactIds(errors, label, rows, expected) {
  add(errors, Array.isArray(rows), `${label} must be an array`);
  if (!Array.isArray(rows)) return;
  const ids = rows.map(row => row && row.id);
  const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].sort();
  const missing = expected.filter(id => !ids.includes(id));
  const unexpected = ids.filter(id => !expected.includes(id)).sort();
  add(errors, duplicates.length === 0, `${label} duplicate identifiers: ${duplicates.join(", ")}`);
  add(errors, missing.length === 0, `${label} missing identifiers: ${missing.join(", ")}`);
  add(errors, unexpected.length === 0, `${label} unexpected identifiers: ${unexpected.join(", ")}`);
  add(errors, ids.length === expected.length, `${label} count must be ${expected.length}; found ${ids.length}`);
}

function validateStringArray(errors, row, field, label, references = false) {
  const value = row[field];
  add(errors, Array.isArray(value) && value.length > 0, `${label}.${field} must be a nonempty array`);
  if (!Array.isArray(value)) return;
  value.forEach((entry, index) => {
    add(errors, nonEmptyString(entry), `${label}.${field}[${index}] must be a nonempty string`);
    if (references && nonEmptyString(entry)) add(errors, REFERENCE_PATTERN.test(entry), `${label}.${field}[${index}] has invalid repository-relative syntax: ${entry}`);
  });
}

function validateRegistry(input) {
  const errors = [];
  add(errors, input && typeof input === "object" && !Array.isArray(input), "registry must be an object");
  if (!input || typeof input !== "object" || Array.isArray(input)) return errors;
  add(errors, input.schemaVersion === "1.0.0", `schemaVersion must be 1.0.0; found ${String(input.schemaVersion)}`);
  add(errors, nonEmptyString(input.evidenceBoundary), "evidenceBoundary must be a nonempty string");
  add(errors, input.independentClauseCount === 0, `independentClauseCount must be 0; found ${String(input.independentClauseCount)}`);
  validateExactIds(errors, "capabilities", input.capabilities, EXPECTED_CAPABILITY_IDS);
  validateExactIds(errors, "auditRequirements", input.auditRequirements, EXPECTED_AUD_IDS);

  if (Array.isArray(input.capabilities)) input.capabilities.forEach((row, index) => {
    const label = `capabilities[${index}]`;
    add(errors, row && typeof row === "object" && !Array.isArray(row), `${label} must be an object`);
    if (!row || typeof row !== "object" || Array.isArray(row)) return;
    CAPABILITY_FIELDS.forEach(field => add(errors, Object.prototype.hasOwnProperty.call(row, field), `${label}.${field} is required`));
    ["id", "name", "description", "preservationObligation", "futureEvidence"].forEach(field => add(errors, nonEmptyString(row[field]), `${label}.${field} must be a nonempty string`));
    validateStringArray(errors, row, "sourceReferences", label, true);
    validateStringArray(errors, row, "testReferences", label, true);
    validateStringArray(errors, row, "relatedRequirements", label, false);
    add(errors, row.status === ALLOWED_STATUS, `${label}.status must be ${ALLOWED_STATUS}`);
    add(errors, row.retirementAuthorized === false, `${label}.retirementAuthorized must be false`);
  });

  if (Array.isArray(input.auditRequirements)) input.auditRequirements.forEach((row, index) => {
    const label = `auditRequirements[${index}]`;
    add(errors, row && typeof row === "object" && !Array.isArray(row), `${label} must be an object`);
    if (!row || typeof row !== "object" || Array.isArray(row)) return;
    AUD_FIELDS.forEach(field => add(errors, Object.prototype.hasOwnProperty.call(row, field), `${label}.${field} is required`));
    ["id", "statement", "classification", "futureEvidence"].forEach(field => add(errors, nonEmptyString(row[field]), `${label}.${field} must be a nonempty string`));
    add(errors, row.classification === "Unverified", `${label}.classification must remain Unverified`);
  });
  return errors.sort();
}

const errors = validateRegistry(registry);
if (errors.length) {
  process.stderr.write(`EP-007A registry check: FAIL (${errors.length} error${errors.length === 1 ? "" : "s"})\n`);
  errors.forEach(error => process.stderr.write(`- ${error}\n`));
  process.exitCode = 1;
} else {
  process.stdout.write("EP-007A registry check: PASS\n");
  process.stdout.write(`Capabilities: ${registry.capabilities.length}/22\n`);
  process.stdout.write(`AUD requirements: ${registry.auditRequirements.length}/9\n`);
  process.stdout.write(`Mapped independent clauses: ${registry.independentClauseCount}\n`);
  process.stdout.write("Operational parity: NOT EVALUATED\n");
}
