// Registers this website's operations with the agent runtime (agent-manifest.json "actions.module").
// Every action is a read: nothing here writes to any account or sends the visitor's text anywhere.
import { loadSample, describeInputs, runPreflight, extractFrom, fixDocumentNow } from "./page-state.js";

const noArgs = { type: "object", properties: {}, additionalProperties: false };
const CLOUD = { type: "string", enum: ["aws", "azure", "gcp"], description: "The cloud, when known." };

export const ACTIONS = [
  { name: "get_inputs", effect: "read", inputSchema: noArgs,
    description: "Read what the visitor has put in the page's boxes, with identifiers already replaced by placeholders. Call it before anything else.",
    execute: () => describeInputs() },
  { name: "load_sample", effect: "read", inputSchema: noArgs,
    description: "Fill the page with the labelled synthetic sample. Call it only when the visitor asks for the sample or a demo.",
    execute: () => loadSample() },
  { name: "run_preflight", effect: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      cloud: CLOUD,
      requiredText: { type: "string", description: "Optional. A required permission list to use in place of the page's box." },
      grantText: { type: "string", description: "Optional. A permission list to use in place of the page's grant box, when the pasted grant was messy text." } } },
    description: "Compare the required permissions with the grant, in site code. Returns the verdict and every permission's status. Report it exactly.",
    execute: (args = {}) => runPreflight(args) },
  { name: "extract_permissions", effect: "read",
    inputSchema: { type: "object", additionalProperties: false, required: ["text"], properties: { text: { type: "string", description: "The text to read." }, cloud: CLOUD } },
    description: "Pick permission names out of free text with site code. Use it to check a list before giving it to run_preflight.",
    execute: (args) => extractFrom(String(args.text || ""), args.cloud) },
  { name: "get_fix_document", effect: "read", inputSchema: noArgs,
    description: "Return the corrected least-privilege document for the last check. Call run_preflight first.",
    execute: () => fixDocumentNow() },
];

export class SiteActions {
  static registerActions(actions) { for (const a of ACTIONS) actions.register(a); }
}
// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
export default SiteActions;
