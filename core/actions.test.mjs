import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SiteActions, ACTIONS } from "../site-actions.js";

const manifest = JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url)));
const network = JSON.parse(readFileSync(new URL("../landing_zone_preflight.network.json", import.meta.url)));
const reg = new Map();
SiteActions.registerActions({ register: (d) => reg.set(d.name, d) });

test("manifest, network and registered actions agree", () => {
  assert.deepEqual([...reg.keys()].sort(), [...manifest.actions.agentTools].sort());
  const toolbox = network.tools.filter((t) => t.toolbox).map((t) => t.name).sort();
  assert.deepEqual(toolbox, manifest.actions.agentTools.map((n) => `website_${n}`).sort());
  assert.ok(ACTIONS.every((a) => a.effect === "read"));
  assert.equal(manifest.networks[0].front_man, network.tools[0].name);
});

test("sample flow: gaps found, fix document covers them, identifiers never reach an agent", () => {
  assert.equal(reg.get("get_fix_document").execute().ok, false);
  reg.get("load_sample").execute();
  const seen = JSON.stringify(reg.get("get_inputs").execute());
  assert.doesNotMatch(seen, /111122223333/);
  assert.match(seen, /ACCOUNT_1/);
  const r = reg.get("run_preflight").execute({});
  assert.equal(r.verdict, "gaps");
  assert.deepEqual(r.rows.filter((x) => x.status === "missing").map((x) => x.permission), ["ec2:CreateVpc", "kms:CreateGrant"]);
  assert.deepEqual(r.excess, ["s3:ListAllMyBuckets"]);
  const fix = reg.get("get_fix_document").execute();
  assert.equal(fix.ok, true);
  const again = reg.get("run_preflight").execute({ grantText: JSON.stringify(fix.document) });
  assert.equal(again.verdict, "ready");
});

test("a pasted credential stops the check", () => {
  const r = reg.get("run_preflight").execute({ grantText: "key AKIAABCDEFGHIJKLMNOP ec2:RunInstances", requiredText: "ec2:RunInstances" });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "credential-pasted");
});
