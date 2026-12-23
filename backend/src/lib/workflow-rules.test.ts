import test from "node:test";
import assert from "node:assert/strict";
import { WORKFLOW_DEFAULTS, sanitizeWorkflowRules } from "./workflow-rules.ts";

test("workflow defaults preserve the old behavior", () => {
  assert.deepEqual(WORKFLOW_DEFAULTS, {
    auditor_can_verify: true,
    auditor_can_close: false,
    auditor_can_reopen: false,
    allow_supervisor_acting_final_approval: false,
    block_self_approval_if_edited: false,
  });
});

test("sanitizeWorkflowRules accepts booleans only", () => {
  const rules = sanitizeWorkflowRules({ auditor_can_close: true, auditor_can_verify: "ya", lain: 1 });
  assert.equal(rules.auditor_can_close, true);
  assert.equal(rules.auditor_can_verify, true);
  assert.deepEqual(Object.keys(rules).sort(), ["allow_supervisor_acting_final_approval", "auditor_can_close", "auditor_can_reopen", "auditor_can_verify", "block_self_approval_if_edited"]);
  assert.deepEqual(sanitizeWorkflowRules(null), WORKFLOW_DEFAULTS);
});
