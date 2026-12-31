// The actions this site shares with other agent sites, through its action bridge.
// bridge/agent-manifest.json loads this module in a hidden frame on this site's origin.
// The frame has no page and no text boxes, so a calling agent passes the text as arguments.
// Each action has the name the page's own action has (site-actions.js), so the network's
// instructions fit both. Every action is a read: the comparison runs in this site's code,
// nothing is stored, nothing is sent anywhere, and no cloud account is touched.
import { loadSample, describeInputs, runPreflight, extractFrom, fixDocumentNow } from "../page-state.js";

// Any site may call these. They take text in and return a comparison; they hold no visitor data.
const CALLERS = ["*"];
const noArgs = { type: "object", properties: {}, additionalProperties: false };
const CLOUD = { type: "string", enum: ["aws", "azure", "gcp"], description: "The cloud, when known." };
const share = (definition) => ({ effect: "read", availability: "bridge", callerOrigins: CALLERS, ...definition });

export const BRIDGE_ACTIONS = [
  share({ name: "get_inputs", inputSchema: noArgs,
    description: "Read the inputs held for this call. A calling site has no page boxes here, so they start empty: pass requiredText and grantText to run_preflight.",
    execute: () => describeInputs() }),
  share({ name: "load_sample", inputSchema: noArgs,
    description: "Load the labelled synthetic sample. Call it only when the visitor asks for the sample or a demo.",
    execute: () => loadSample() }),
  share({ name: "run_preflight",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      cloud: CLOUD,
      requiredText: { type: "string", description: "The required permission list. Needed unless the sample was loaded." },
      grantText: { type: "string", description: "The policy, role definition or permission list that was granted. Needed unless the sample was loaded." } } },
    description: "Compare the required permissions with the grant, in site code. Returns the verdict and every permission's status. Report it exactly.",
    execute: (args = {}) => runPreflight(args) }),
  share({ name: "extract_permissions",
    inputSchema: { type: "object", additionalProperties: false, required: ["text"], properties: {
      text: { type: "string", description: "Messy text that names permissions: a Terraform block, a documentation table or an error message." },
      cloud: CLOUD } },
    description: "List the permission names found in text, in site code. Identifiers are replaced with placeholders first.",
    execute: (args) => extractFrom(String(args.text || ""), args.cloud) }),
  share({ name: "get_fix_document", inputSchema: noArgs,
    description: "Return the corrected least-privilege document for the last check in this call. Call run_preflight first.",
    execute: () => fixDocumentNow() }),
];

export class BridgeActions {
  static registerActions(actions) { for (const a of BRIDGE_ACTIONS) actions.register(a); }
}
// The runtime calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
export default BridgeActions;
