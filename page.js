// Manual form for Landing Zone Preflight. The form and the agents share page-state.js,
// so a check started by either one shows the same result. All output is written with
// textContent: pasted text is never inserted as markup.
import { state, onChange, setInputs, loadSample, runPreflight } from "./page-state.js";

const $ = (id) => document.getElementById(id);
const VERDICTS = {
  ready: "Ready. Every required permission is granted.",
  gaps: "Not ready. Some required permissions are missing or refused.",
  unproven: "Unproven. Nothing is missing, but conditions, resource limits or unreadable text mean this page cannot confirm it.",
  "no-required-list": "No required permissions were found in the first box.",
  "no-input": "No permission names for AWS, Azure or Google Cloud were found.",
};
const STATUS = { covered: "Granted", conditional: "Granted with a condition or resource limit", denied: "Refused by an explicit deny", missing: "Missing" };

function fill(list, items) {
  list.replaceChildren(...items.map((t) => { const li = document.createElement("li"); li.textContent = t; return li; }));
}

function render() {
  for (const [id, key] of [["cloud", "cloud"], ["required", "requiredText"], ["grant", "grantText"], ["denied", "deniedText"]]) {
    if ($(id).value !== state[key]) $(id).value = state[key];
  }
  $("sample-note").hidden = !state.sampleLoaded;
  const r = state.last;
  $("rows").hidden = !r || !r.rows.length;
  $("excess-wrap").hidden = !r || !r.excess.length;
  $("fix-wrap").hidden = !r || !r.fix;
  if (!r) { $("verdict").textContent = "Nothing checked yet."; $("verdict").dataset.verdict = ""; $("counts").textContent = ""; fill($("notes"), []); return; }
  $("verdict").textContent = VERDICTS[r.verdict] || r.verdict;
  $("verdict").dataset.verdict = r.verdict;
  const s = r.summary;
  $("counts").textContent = s ? `${s.required} required: ${s.covered} granted, ${s.conditional} conditional, ${s.denied} refused, ${s.missing} missing. ${s.excess} granted but not required.` : "";
  fill($("notes"), r.notes);
  const body = $("rows").tBodies[0];
  body.replaceChildren(...r.rows.map((row) => {
    const tr = document.createElement("tr");
    tr.dataset.status = row.status;
    for (const text of [row.permission, STATUS[row.status], (row.deniedBy.length ? row.deniedBy : row.by).join(", ") || "nothing"]) {
      const td = document.createElement("td"); td.textContent = text; tr.append(td);
    }
    return tr;
  }));
  fill($("excess"), r.excess);
  $("fix").textContent = r.fix ? JSON.stringify(r.fix, null, 2) : "";
}

function readForm() {
  setInputs({ cloud: $("cloud").value, requiredText: $("required").value, grantText: $("grant").value, deniedText: $("denied").value });
}

function start() {
  $("run").addEventListener("click", () => {
    readForm();
    const out = runPreflight();
    if (!out.ok) { $("verdict").textContent = out.message; $("verdict").dataset.verdict = "stopped"; }
  });
  $("sample").addEventListener("click", () => { loadSample(); runPreflight(); });
  $("clear").addEventListener("click", () => { setInputs({ cloud: "", requiredText: "", grantText: "", deniedText: "" }); state.last = null; render(); });
  $("copy").addEventListener("click", () => navigator.clipboard?.writeText($("fix").textContent));
  for (const id of ["cloud", "required", "grant", "denied"]) $(id).addEventListener("change", readForm);
  onChange(render);
  render();
}

if (typeof document !== "undefined") start();
