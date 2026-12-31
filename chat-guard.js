// What the visitor types in the chat passes through here before any model sees it. Own code; no network.
// 1. Identifiers are replaced with placeholders, as for everything the page actions return.
// 2. A pasted credential stops the message: nothing of it leaves the browser.
// 3. A pasted "not authorized" error goes to the page's own check first, and the model gets the
//    result that site code decided, so the model explains a result and never makes one.
// 4. An answer that names the partner site is checked on the way out: site code knows whether that
//    site was contacted, and removes an answer that claims it when it was not.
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

/** Words that name the one partner site in an answer. */
const PARTNER = /verdict\s*-?\s*sla/i;
export const PARTNER_NOT_ASKED = "Site code removed the assistant's answer: it spoke about VerdictSLA, but VerdictSLA was not contacted for this answer, so nothing in it came from that website. Ask again. A card asks you before that site is contacted.";
export const PARTNER_DECLINED = "Site code: you declined the card, so VerdictSLA was not contacted and nothing was sent to it. The assistant's text about VerdictSLA was removed, because none of it came from that website.";
export const PARTNER_FOOTER = "Site code: you allowed this answer to contact VerdictSLA, another website. What it said is not a result of this site's check and changes no verdict.";

/**
 * Decide what the visitor sees when an answer names the partner site. Site code knows whether the
 * partner was contacted, because every contact passes the consent step; a model does not decide that.
 * `allowed` and `declined` count this turn's consent answers for another site.
 */
export function settlePartnerClaims(text, { allowed = 0, declined = 0 } = {}) {
  const answer = String(text ?? "");
  if (allowed > 0) return { text: `${answer}\n\n${PARTNER_FOOTER}`, replaced: false };
  if (!PARTNER.test(answer)) return { text: answer, replaced: false };
  return { text: declined > 0 ? PARTNER_DECLINED : PARTNER_NOT_ASKED, replaced: true };
}

/**
 * Make every turn of this engine pass through prepareTurn on the way in and settlePartnerClaims on
 * the way out. streamTurn and run both call runTurn. Each turn counts its own consent answers.
 */
export function guardEngine(engine) {
  const runTurn = engine.runTurn.bind(engine);
  const requestConsent = engine.requestConsent?.bind(engine);
  let tally = null;
  if (requestConsent) {
    engine.requestConsent = async (info, composition) => {
      const decision = await requestConsent(info, composition);
      if (tally) tally[decision === "allow" ? "allowed" : "declined"] += 1;
      return decision;
    };
  }
  engine.runTurn = async (userText, options) => {
    const mine = { allowed: 0, declined: 0 };
    tally = mine;
    try {
      const result = await runTurn(prepareTurn(userText).text, options);
      if (result && typeof result.text === "string") {
        const settled = settlePartnerClaims(result.text, mine);
        if (settled.replaced) {
          delete result.presentation;
          const last = engine.history?.[engine.history.length - 1];
          if (last?.role === "assistant") last.content = settled.text;
        }
        result.text = settled.text;
      }
      return result;
    } finally {
      if (tally === mine) tally = null;
    }
  };
  return engine;
}
