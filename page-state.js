// Page state shared by the manual form and the agents' actions. Own code; no network.
import { preflight, redact, extractPermissions, detectCloud } from "./core/preflight.mjs";

export const SAMPLE = {
  label: "Synthetic sample. Not a real product's list.",
  cloud: "aws",
  requiredText: "ec2:RunInstances\nec2:DescribeInstances\nec2:CreateVpc\nec2:DescribeVpcs\niam:PassRole\nkms:CreateGrant",
  grantText: JSON.stringify({ Version: "2012-10-17", Statement: [
    { Effect: "Allow", Action: ["ec2:Describe*", "ec2:RunInstances"], Resource: "*" },
    { Effect: "Allow", Action: "iam:PassRole", Resource: "arn:aws:iam::111122223333:role/deploy" },
    { Effect: "Allow", Action: "s3:ListAllMyBuckets", Resource: "*" },
  ] }, null, 2),
};

export const state = { cloud: "", requiredText: "", grantText: "", deniedText: "", last: null, sampleLoaded: false };
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn(state));

export function setInputs(patch) {
  for (const k of ["cloud", "requiredText", "grantText", "deniedText"]) if (typeof patch[k] === "string") state[k] = patch[k];
  state.sampleLoaded = false;
  emit();
}

export function loadSample() {
  Object.assign(state, { cloud: SAMPLE.cloud, requiredText: SAMPLE.requiredText, grantText: SAMPLE.grantText, deniedText: "", sampleLoaded: true });
  emit();
  return { ok: true, label: SAMPLE.label, cloud: SAMPLE.cloud };
}

/** What an agent may see of the inputs: sizes and redacted text only, never raw identifiers. */
export function describeInputs() {
  const r = redact(state.requiredText), g = redact(state.grantText), d = redact(state.deniedText);
  return {
    cloud: state.cloud || detectCloud(`${state.requiredText}\n${state.grantText}\n${state.deniedText}`),
    sample: state.sampleLoaded,
    required: { filled: state.requiredText.trim().length > 0, text: r.text.slice(0, 6000) },
    grant: { filled: state.grantText.trim().length > 0, text: g.text.slice(0, 6000) },
    error: { filled: state.deniedText.trim().length > 0, text: d.text.slice(0, 2000) },
    credentialPasted: r.secrets + g.secrets + d.secrets > 0,
  };
}

export function runPreflight(override = {}) {
  const input = { requiredText: override.requiredText ?? state.requiredText, grantText: override.grantText ?? state.grantText, deniedText: override.deniedText ?? state.deniedText, cloud: override.cloud || state.cloud || undefined };
  const secrets = redact(`${input.requiredText}\n${input.grantText}\n${input.deniedText}`).secrets;
  if (secrets > 0) {
    state.last = null; emit();
    return { ok: false, reason: "credential-pasted", message: "A credential was pasted. Nothing was checked. Remove it from the page and rotate it." };
  }
  const result = preflight(input);
  state.last = result; emit();
  const { fix, ...rest } = result;
  return { ok: true, decidedBy: "site code", ...rest, fixAvailable: Boolean(fix) };
}

export function extractFrom(text, cloud) {
  const c = cloud || detectCloud(text);
  return c ? { ok: true, cloud: c, permissions: extractPermissions(redact(text).text, c) } : { ok: false, reason: "no-permissions-found" };
}

export function fixDocumentNow() {
  return state.last && state.last.fix ? { ok: true, cloud: state.last.cloud, document: state.last.fix } : { ok: false, reason: "run-preflight-first" };
}
