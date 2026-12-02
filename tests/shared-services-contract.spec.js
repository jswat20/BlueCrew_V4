"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const contractPath = "docs/v2/EP005_SHARED_SERVICES_CONTRACT.md";
const contract = fs.readFileSync(path.join(root, contractPath), "utf8");
// Fingerprints pin the exact single-line obligations in the Phase 04 R1 workbook extracts.
const sourceFingerprints = {
  "SF-01": "fa45bffaf6a6f501edb7bbc24f29974db4200741b7f56c07f7f856c770b8939a",
  "SF-02": "fc444172c71ff7441cbae92f4f356acf415cc870ceb878d0cbe534123a300499",
  "SF-03": "67244171ec2970bc88884f027f4589c9652c57ff0e62932e59769afa30a15332",
  "SF-04": "be19e7ab705294ad03727034b2befef0ffc5ccadf898a9e73e1795e83af7e370",
  "SF-05": "b76465361d487531bbd568118acb8291df01cf27c4bd6c570f51c013b944078f",
  "SF-06": "1c5dd5a19e8442a8709dce4f989e46b13c993df3ed8ddb1b83b4e45297907d1a",
  "SF-07": "ecca144be518a5f1518b8cce7e474781b7d56c1865f24e65454d73fea2e84e0a",
  "SF-08": "00cb1cefe814394ecc2e7d46d6f4eee24c189441471e8c6c9c8b5727761a5612",
  "SF-09": "c01f09a96d928d0dc794cdcfb987655cbd8947b6d6c6e195ef116dde36ea435d",
  "SF-10": "ee112006c0c408edf6be99556819917824e5ffda68f21831d5c6d14ba4f7b81d",
  "SF-11": "96c5b2967832350f010453d09ca4375141252ae936853e7e09ebe529594079aa",
  "SF-12": "d1942e3d62eb2b41a32bbf57fcc05c23cce6095ec86200bb944cebbea990bf2e",
  "SF-13": "d1678474013ccf2f39c9ca7157b5acd7a0b9bcc2e7d96169e276dd5e43d57fc4",
  "CC-004": "5bb257c10ae24fd6ff5c552241a5e2515efdd2373fa38c9a2fb0ddd899f6678d",
  "CC-005": "95f7573a4784e17f2468ce4574d379363aadb93f23e4ad32039e9aa778f1677e",
  "CC-006": "606216908ed94078bb553eb526d90f3ec2ef12eb2380f8f9f028a3af57f303ca"
};
const fields = ["Source", "Controlling obligation", "Authority and consumers",
  "Interface and lifecycle", "Validation and boundaries", "Existing references",
  "Acceptance", "Evidence required", "Status"];
const pending = "Contract defined; runtime implementation and verification pending.";

function verifySections(markdown) {
  const headings = [...markdown.matchAll(/^## ((?:SF|CC)-\d+) — .+$/gm)];
  assert.deepEqual(headings.map(match => match[1]), Object.keys(sourceFingerprints),
    "The controlling requirement and clause IDs must appear exactly once in register order");
  const acceptance = new Set();

  for (const [index, heading] of headings.entries()) {
    const id = heading[1];
    const section = markdown.slice(heading.index, headings[index + 1]?.index);
    const entries = [...section.matchAll(/^- ([^:\n]+): (.+)$/gm)];
    assert.deepEqual(entries.map(entry => entry[1]), fields, `${id} field inventory`);
    const row = Object.fromEntries(entries.map(([, field, value]) => [field, value]));
    const clause = id.startsWith("CC");
    const workbook = clause ? "03-Slate-V2-Revised-Independent-Clause-Specifications.xlsx"
      : "02-Slate-V2-Revised-Requirement-Acceptance-Specifications.xlsx";
    const source = `Phase 04 Final Planning R1 / ${workbook}#${id}${clause ? " (parent SF-01)" : ""}`;
    assert.equal(row.Source, source, `${id} source pointer`);
    assert.equal(createHash("sha256").update(row["Controlling obligation"]).digest("hex"),
      sourceFingerprints[id], `${id} source text fingerprint`);
    assert.equal(row.Status, pending, `${id} runtime claim`);
    for (const field of ["Authority and consumers", "Interface and lifecycle",
      "Validation and boundaries", "Acceptance", "Evidence required"]) {
      assert.ok(row[field].length >= 24 && !/^(TBD|N\/A|none)\b/i.test(row[field]),
        `${id} ${field} must be substantive`);
    }
    const action = row.Acceptance.trim().replace(/\s+/g, " ").toLowerCase();
    assert.ok(!acceptance.has(action), `${id} reuses an acceptance action`);
    acceptance.add(action);

    for (const reference of row["Existing references"].split("; ")) {
      const match = /^`((?:docs|js|supabase|tests)\/[\w./-]+)`$/.exec(reference);
      assert.ok(match && !match[1].split("/").includes(".."), `${id} invalid source reference`);
      assert.ok(fs.statSync(path.join(root, match[1]), { throwIfNoEntry: false })?.isFile(),
        `${id} missing source reference: ${match[1]}`);
    }
  }
}

function verifyBoundaries(markdown) {
  const header = markdown.split(/^## SF-01 /m)[0];
  assert.match(header, /^Status: contract-only; runtime implementation and verification pending\.$/m);
  assert.match(header, /League and tournament scheduling must not depend on umpire availability\./);
  assert.match(header, /EP-006A remains implementation-blocked\./);
  const security = /^- Security: (.+)$/m.exec(header)?.[1] ?? "";
  const configuration = /^- Configuration: (.+)$/m.exec(header)?.[1] ?? "";
  const preservation = /^- Preservation: (.+)$/m.exec(header)?.[1] ?? "";
  const providers = /^- Providers: (.+)$/m.exec(header)?.[1] ?? "";
  assert.match(security, /EP002_SECURITY_CONTRACT\.md.*deny-by-default.*at the authoritative data\/command boundary.*cross-workspace record is denied.*No new grant or role/);
  assert.match(configuration, /EP004_CONFIGURATION_CONTRACT\.md.*workspace; product or competition; division or resource.*fail-closed conflict on multiple applicable values at the winning rank.*EP004B_AUTHORITATIVE_CONFIGURATION\.md.*prepare\/confirm.*hierarchy discovery remains EP-004C/);
  assert.match(preservation, /legacy-capability-registry\.cjs.*22 preserved capabilities.*44 Phase 05\.13 destination mappings/);
  assert.match(providers, /EP-006C owns calendar UI.*No external provider decision.*P05-DD-001.*specialized youth safeguarding features remain deferred/);
  const refs = [...header.matchAll(/`((?:docs|js|scripts|supabase)\/[\w./-]+)`/g)];
  assert.ok(refs.length >= 8);
  for (const [, reference] of refs) {
    assert.ok(fs.statSync(path.join(root, reference), { throwIfNoEntry: false })?.isFile(), reference);
  }
}

test("EP-005A accounts for every controlling obligation with distinct static acceptance", () => {
  verifySections(contract);
});
test("EP-005A preserves security, configuration, scheduling, navigation and legacy boundaries", () => {
  verifyBoundaries(contract);
});
test("rejects duplicate IDs and incorrectly linked independent clauses", () => {
  assert.throws(() => verifySections(contract.replace("## CC-006", "## CC-005")), /exactly once/);
  assert.throws(() => verifySections(contract.replace("#CC-006 (parent SF-01)", "#CC-006 (parent SF-02)")), /source pointer/);
});
test("rejects altering a controlling requirement or asserting a runtime pass", () => {
  assert.throws(() => verifySections(contract.replace("informational no RSVP", "RSVP required")), /source text fingerprint/);
  assert.throws(() => verifySections(contract.replace(pending, "Runtime verified.")), /runtime claim/);
});
test("rejects duplicate acceptance and missing implementation references", () => {
  const actions = [...contract.matchAll(/^- Acceptance: (.+)$/gm)];
  assert.throws(() => verifySections(contract.replace(actions[1][0], actions[0][0])), /reuses an acceptance action/);
  assert.throws(() => verifySections(contract.replace(
    "- Existing references: `js/services/workspaceService.js`",
    "- Existing references: `js/services/absentWorkspaceService.js`")), /missing source reference/);
});
test("rejects reversing the scheduling or hierarchy boundary", () => {
  assert.throws(() => verifyBoundaries(contract.replace("must not depend", "must depend")), /umpire availability/);
  assert.throws(() => verifyBoundaries(contract.replace("hierarchy discovery remains EP-004C", "hierarchy discovery moves to EP-005A")), /EP-004C/);
});
