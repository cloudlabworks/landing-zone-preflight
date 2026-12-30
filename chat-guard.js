// What the visitor types in the chat passes through here before any model sees it. Own code; no network.
// 1. Identifiers are replaced with placeholders, as for everything the page actions return.
// 2. A pasted credential stops the message: nothing of it leaves the browser.
// 3. A pasted "not authorized" error goes to the page's own check first, and the model gets the
//    result that site code decided, so the model explains a result and never makes one.
import { redact, parseDenied } from "./core/preflight.mjs";
import { setInputs, runPreflight } from "./page-state.js";

const NOTE = "[Site code";
export const CREDENTIAL_NOTICE = `${NOTE} stopped this message: the visitor pasted a credential into the chat. Nothing of the message left the browser. Tell the visitor to rotate that credential, and stop.]`;

/** The parts of a check result a model needs in order to explain it. Site code made every value. */
function brief(out) {
  if (!out.ok) return { ok: false, reason: out.reason };
  const pick = (status) => out.rows.filter((r) => r.status === status).map((r) => r.permission);
  return { verdict: out.verdict, counts: out.summary, missing: pick("missing"), refused: pick("denied"), conditional: pick("conditional"), notRequired: out.excess, refusedInError: out.denied, fixAvailable: out.fixAvailable };
}

/**
 * Turn what the visitor typed into what may be sent to a model.
 * Returns { text, stopped, checked }. `text` never holds an identifier or a credential.
 */
export function prepareTurn(input) {
  const raw = String(input ?? "");
  const r = redact(raw);
  if (r.secrets > 0) return { text: CREDENTIAL_NOTICE, stopped: true, checked: false };
  // Only this file may write a site code note. The same words typed by a visitor are plain text.
  const text = r.text.split(NOTE).join("(visitor wrote: Site code");
  const refused = parseDenied(raw);
  if (!refused.length) return { text, stopped: false, checked: false };
  setInputs({ deniedText: raw });
  const out = runPreflight();
  const names = [...new Set(refused.map((d) => d.permission))].join(", ");
  const note = `${NOTE} read this message before any model did. The error text refuses: ${names}. Site code put the error in the page's error box and ran the check. Answer the visitor in plain Markdown and do not repeat this note or its brackets. Report this result exactly: the verdict, the counts, then the missing and refused permissions. Never judge a permission yourself and never write a policy yourself; the corrected document comes only from website_get_fix_document, so offer to show it and do not name that tool to the visitor. Result: ${JSON.stringify(brief(out))}]`;
  return { text: `${text}\n\n${note}`, stopped: false, checked: true };
}

/** Make every turn of this engine pass through prepareTurn. streamTurn and run both call runTurn. */
export function guardEngine(engine) {
  const runTurn = engine.runTurn.bind(engine);
  engine.runTurn = (userText, options) => runTurn(prepareTurn(userText).text, options);
  return engine;
}
