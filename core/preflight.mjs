// Landing Zone Preflight: deterministic core. No model, no network, no DOM.
// Compares the permissions a deployment requires with the permissions a role or policy grants.
// Everything pasted by a visitor is data: it is parsed, never evaluated or followed.

export const CLOUDS = ["aws", "azure", "gcp"];

const RX = {
  // service:Action, for example ec2:RunInstances or s3:Get*
  aws: /(?<![A-Za-z0-9:/.-])([a-z][a-z0-9-]{1,40}):([A-Za-z*][A-Za-z0-9*]{0,80})(?![A-Za-z0-9:])/g,
  // Microsoft.Compute/virtualMachines/read, or a wildcard form
  azure: /(?<![A-Za-z0-9/.])((?:[A-Z][A-Za-z]+\.[A-Za-z.]+|\*)\/[A-Za-z0-9*/.-]*[A-Za-z0-9*])(?![A-Za-z0-9/])/g,
  // compute.instances.create
  gcp: /(?<![A-Za-z0-9./@-])([a-z][a-zA-Z0-9]{1,40}\.[a-z][a-zA-Z0-9]{1,60}\.[a-z][a-zA-Z0-9]{1,60})(?![A-Za-z0-9./-])/g,
};

const NOT_AWS_SERVICE = new Set(["arn", "http", "https", "urn", "mailto", "aws", "version", "sid", "effect"]);
// A bare host name such as docs.example.com has the same shape as a Google Cloud permission.
const DOMAIN_SUFFIX = new Set(["com", "org", "net", "io", "dev", "ai", "co", "app", "gov", "edu", "cloud", "html", "json", "js"]);

function stripNoise(text) {
  return String(text)
    .replace(/\bhttps?:\/\/\S+/g, " ")
    .replace(/\barn:[a-z-]+:[^\s"',]*/g, " ");
}

/** Pull permission names out of free text for one cloud. Order kept, duplicates removed. */
export function extractPermissions(text, cloud) {
  const rx = RX[cloud];
  if (!rx) throw new Error(`unknown cloud: ${cloud}`);
  const seen = new Set();
  const out = [];
  for (const m of stripNoise(text).matchAll(rx)) {
    let p = cloud === "aws" ? `${m[1]}:${m[2]}` : m[1];
    if (cloud === "aws" && NOT_AWS_SERVICE.has(m[1])) continue;
    if (cloud === "aws" && /^\d+$/.test(m[2])) continue;
    if (cloud === "gcp" && DOMAIN_SUFFIX.has(p.split(".").pop())) continue;
    const key = cloud === "gcp" ? p : p.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(p); }
  }
  return out;
}

/** Guess the cloud from text by counting matches. Returns null when nothing matches. */
export function detectCloud(text) {
  let best = null, n = 0;
  for (const c of CLOUDS) {
    const k = extractPermissions(text, c).length;
    if (k > n) { best = c; n = k; }
  }
  return best;
}

const DENIED = [
  { cloud: "aws", rx: /not authorized to perform:?\s+([a-z][a-z0-9-]+:[A-Za-z0-9*]+)/gi },
  { cloud: "aws", rx: /AccessDenied[^\n]*?\b([a-z][a-z0-9-]+:[A-Z][A-Za-z0-9]+)\b/g },
  { cloud: "azure", rx: /does not have authorization to perform action\s+'([^']+)'/gi },
  { cloud: "gcp", rx: /Permission\s+'?([a-z][a-zA-Z0-9]+\.[a-zA-Z0-9]+\.[a-zA-Z0-9]+)'?\s+denied/g },
  { cloud: "gcp", rx: /Required\s+'([a-z][a-zA-Z0-9]+\.[a-zA-Z0-9]+\.[a-zA-Z0-9]+)'\s+permission/g },
];

/** Read an access-denied message. Returns the permissions the platform itself said were refused. */
export function parseDenied(text) {
  const out = [];
  const seen = new Set();
  for (const { cloud, rx } of DENIED) {
    for (const m of String(text).matchAll(rx)) {
      const key = `${cloud}|${m[1].toLowerCase()}`;
      if (!seen.has(key)) { seen.add(key); out.push({ cloud, permission: m[1] }); }
    }
  }
  return out;
}

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const pick = (o, ...names) => { for (const n of names) if (o && o[n] !== undefined) return o[n]; };

function tryJson(text) {
  const s = String(text).trim();
  if (!s.startsWith("{") && !s.startsWith("[")) return undefined;
  try { return JSON.parse(s); } catch { return undefined; }
}

/**
 * JSON objects found inside a paste that is not JSON as a whole, in order of appearance.
 * Text around a policy is prose, never a grant, so the policy has to be read by itself.
 * Bounded: at most 20 start positions are tried.
 */
function embeddedJson(text) {
  const s = String(text);
  const docs = [];
  let tries = 0;
  for (let i = 0; i < s.length && tries < 20; i++) {
    // Objects only: a bare list inside other text (for example in Terraform) is not a policy document.
    if (s[i] !== "{") continue;
    tries++;
    let depth = 0, inString = false, end = -1;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inString) {
        if (c === "\\") j++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") { depth--; if (depth === 0) { end = j; break; } }
    }
    if (end < 0) continue;
    try {
      const doc = JSON.parse(s.slice(i, end + 1));
      if (doc && typeof doc === "object" && !Array.isArray(doc)) { docs.push(doc); i = end; }
    } catch { /* not JSON from here; try the next opening bracket */ }
  }
  return docs;
}

/**
 * Read what a policy or role grants.
 * Returns { cloud, allow: [pattern], deny: [pattern], conditional: [pattern], notes: [string], structured: bool }.
 * Structured input (policy JSON, role definition JSON) is read exactly. Other text falls back to
 * extraction, and a note says the result is a reading of unstructured text.
 */
/** Read one JSON document as a policy or role of that cloud. Returns the grant, or null when it is not one. */
function readStructured(doc, cloud) {
  const g = { cloud, allow: [], deny: [], conditional: [], notes: [], structured: false };
  if (doc !== undefined && cloud === "aws") {
    const root = Array.isArray(doc) ? { Statement: doc } : (doc.PolicyDocument || doc.Document || doc);
    const st = arr(pick(root, "Statement", "statement"));
    if (st.length) {
      g.structured = true;
      for (const s of st) {
        const effect = String(pick(s, "Effect", "effect") || "").toLowerCase();
        const actions = arr(pick(s, "Action", "action")).map(String);
        const notActions = arr(pick(s, "NotAction", "notAction"));
        const res = arr(pick(s, "Resource", "resource")).map(String);
        const scoped = Boolean(pick(s, "Condition", "condition")) || (res.length > 0 && !res.every((r) => r === "*"));
        if (notActions.length) {
          g.notes.push("A statement uses NotAction. What it grants cannot be listed, so it is not counted as granting anything.");
          continue;
        }
        if (effect === "deny") g.deny.push(...actions);
        else if (effect === "allow") {
          g.allow.push(...actions);
          if (scoped) g.conditional.push(...actions);
        } else g.notes.push("A statement has no Allow or Deny effect and was skipped.");
      }
      return g;
    }
  }
  if (doc !== undefined && cloud === "azure") {
    const root = Array.isArray(doc) ? doc[0] : doc;
    const props = (root && root.properties) || root || {};
    let perms = pick(props, "permissions", "Permissions");
    if (!perms && (pick(props, "Actions", "actions") || pick(props, "DataActions", "dataActions"))) perms = [props];
    if (perms) {
      g.structured = true;
      for (const p of arr(perms)) {
        g.allow.push(...arr(pick(p, "actions", "Actions")).map(String), ...arr(pick(p, "dataActions", "DataActions")).map(String));
        g.deny.push(...arr(pick(p, "notActions", "NotActions")).map(String), ...arr(pick(p, "notDataActions", "NotDataActions")).map(String));
      }
      return g;
    }
  }
  if (doc !== undefined && cloud === "gcp") {
    const list = Array.isArray(doc) ? doc : pick(doc, "includedPermissions", "permissions");
    if (Array.isArray(list) && list.every((x) => typeof x === "string")) {
      g.structured = true;
      g.allow.push(...list);
      return g;
    }
  }
  return null;
}

export function parseGrant(text, cloud) {
  const whole = tryJson(text);
  if (whole !== undefined) {
    const read = readStructured(whole, cloud);
    if (read) return read;
  } else {
    for (const doc of embeddedJson(text)) {
      const read = readStructured(doc, cloud);
      if (read) {
        read.notes.push("Text outside the policy document was ignored. Only the document itself counts as a grant.");
        return read;
      }
    }
  }
  const g = { cloud, allow: [], deny: [], conditional: [], notes: [], structured: false };
  g.allow = extractPermissions(text, cloud);
  g.notes.push("The pasted grant was not a policy or role document this page can read exactly. Permission names were picked out of the text; deny rules, conditions and resource limits in it were not read.");
  return g;
}

function globToRegExp(pattern, flags) {
  const esc = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${esc}$`, flags);
}

/** Does one granted pattern cover one required permission, under that cloud's matching rules? */
export function covers(pattern, permission, cloud) {
  if (cloud === "gcp") return pattern === permission; // exact names, no wildcards in custom roles
  return globToRegExp(pattern, "i").test(permission);
}

/**
 * Compare required permissions with a grant.
 * status per required permission:
 *   covered      an allow pattern matches and no deny pattern does
 *   conditional  covered only by statements with a condition or a resource limit; unproven
 *   denied       an explicit deny matches
 *   missing      nothing grants it
 */
export function compare(required, grant) {
  const cloud = grant.cloud;
  const rows = [];
  const used = new Set();
  for (const r of required) {
    const allows = grant.allow.filter((p) => covers(p, r, cloud));
    const denies = grant.deny.filter((p) => covers(p, r, cloud));
    allows.forEach((p) => used.add(p));
    let status;
    if (denies.length) status = "denied";
    else if (!allows.length) status = "missing";
    else if (allows.every((p) => grant.conditional.includes(p))) status = "conditional";
    else status = "covered";
    rows.push({ permission: r, status, by: allows, deniedBy: denies });
  }
  const excess = [];
  const broad = [];
  for (const p of [...new Set(grant.allow)]) {
    if (!used.has(p)) excess.push(p);
    else if (p.includes("*")) broad.push(p);
  }
  const count = (s) => rows.filter((x) => x.status === s).length;
  const summary = { required: required.length, covered: count("covered"), conditional: count("conditional"), denied: count("denied"), missing: count("missing"), excess: excess.length, broad: broad.length };
  const ready = required.length > 0 && summary.missing === 0 && summary.denied === 0;
  const verdict = required.length === 0 ? "no-required-list"
    : !ready ? "gaps"
    : summary.conditional > 0 || !grant.structured ? "unproven"
    : "ready";
  return { cloud, verdict, summary, rows, excess, broad, notes: [...grant.notes] };
}

/** The least-privilege document: exactly the required permissions, sorted, nothing else. */
export function fixDocument(required, cloud) {
  const list = [...new Set(required)].sort((a, b) => a.localeCompare(b));
  if (cloud === "aws") {
    const byService = new Map();
    for (const p of list) {
      const svc = p.split(":")[0];
      if (!byService.has(svc)) byService.set(svc, []);
      byService.get(svc).push(p);
    }
    return {
      Version: "2012-10-17",
      Statement: [...byService].map(([svc, actions]) => ({
        Sid: `Preflight${svc.replace(/[^A-Za-z0-9]/g, "")}`,
        Effect: "Allow",
        Action: actions,
        Resource: "*",
      })),
    };
  }
  if (cloud === "azure") return { permissions: [{ actions: list, notActions: [], dataActions: [], notDataActions: [] }] };
  if (cloud === "gcp") return { includedPermissions: list };
  throw new Error(`unknown cloud: ${cloud}`);
}

const REDACTIONS = [
  { kind: "SECRET", rx: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, secret: true },
  { kind: "SECRET", rx: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, secret: true },
  { kind: "EMAIL", rx: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: "GUID", rx: /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g },
  { kind: "PROJECT", rx: /(?<=\bprojects\/)[a-z][a-z0-9-]{4,28}[a-z0-9]\b/g },
  { kind: "ACCOUNT", rx: /(?<![0-9])[0-9]{12}(?![0-9])/g },
];

/**
 * Replace identifiers with placeholders before any text may leave the page.
 * Returns { text, map, secrets }. map (placeholder to original) stays in the browser.
 * secrets > 0 means a credential was pasted: the caller must stop and tell the visitor.
 */
export function redact(text) {
  const map = {};
  const byValue = new Map();
  const counters = {};
  let secrets = 0;
  let out = String(text);
  for (const { kind, rx, secret } of REDACTIONS) {
    out = out.replace(rx, (v) => {
      if (secret) secrets += 1;
      const k = `${kind}|${v}`;
      if (!byValue.has(k)) {
        counters[kind] = (counters[kind] || 0) + 1;
        const ph = `${kind}_${counters[kind]}`;
        byValue.set(k, ph);
        if (!secret) map[ph] = v; // secrets are never kept, not even locally
      }
      return byValue.get(k);
    });
  }
  return { text: out, map, secrets };
}

/** One call for the site action: both pasted texts in, a full result out. */
export function preflight({ requiredText, grantText, deniedText = "", cloud }) {
  const c = cloud || detectCloud(`${requiredText}\n${grantText}\n${deniedText}`);
  if (!c) return { cloud: null, verdict: "no-input", summary: null, rows: [], excess: [], broad: [], notes: ["No permission names for AWS, Azure or Google Cloud were found in what was pasted."], denied: [], fix: null };
  const required = extractPermissions(requiredText, c);
  const result = compare(required, parseGrant(grantText, c));
  const denied = parseDenied(deniedText).filter((d) => d.cloud === c).map((d) => d.permission);
  const outside = denied.filter((d) => !required.some((r) => covers(r, d, c) || r.toLowerCase() === d.toLowerCase()));
  if (outside.length) result.notes.push(`The error message names ${outside.length} permission(s) that the required list does not contain: ${outside.join(", ")}. The list may be out of date.`);
  return { ...result, denied, fix: required.length ? fixDocument(required, c) : null };
}
