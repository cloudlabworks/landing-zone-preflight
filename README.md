# Landing Zone Preflight

An agentified website for the Open Agentic Web hackathon. Paste the permissions a deployment
needs and the cloud policy or role you have. The page shows what is missing and what is extra,
and writes a corrected least-privilege document.

Live site: https://cloudlabworks.github.io/landing-zone-preflight/

## How it works

- **Code decides, the model explains.** The comparison is plain JavaScript in `core/preflight.mjs`.
  It runs in the browser and gives the same answer every time.
- **Three agents, one network.** `preflight_desk` is the front agent. `policy_reader` and
  `fix_writer` work behind it. The network is in `landing_zone_preflight.network.json`.
- **Five site actions, all read-only.** The agents call them through the page. None of them
  changes anything outside the page, so none is marked irreversible.
- **Pasted text is untrusted.** Account numbers, subscription IDs, project IDs, email addresses
  and access key IDs are replaced with placeholders before any text may leave the page. That
  covers what the page actions return and what a visitor types in the chat.
- **Bring your own key.** The site holds no model key and pays for no inference. A visitor who
  wants the agents supplies a key in the page. This site has no server to send it to.

## Files

| Path | What it is |
|---|---|
| `agent-manifest.json`, `links.json` | The published agent manifest and links |
| `landing_zone_preflight.network.json` | The agent network |
| `core/` | Comparison logic and its tests |
| `site-actions.js`, `page-state.js`, `page.js`, `index.html`, `styles.css` | The page and its actions |
| `chat-guard.js` | What the chat may send to a model: identifiers replaced, credentials stopped, pasted errors checked by site code first |
| `runtime/`, `assistant.css`, `site.js` | Reference runtime from the spec repository, see below |

## Run it

```shell
node --test core/
python3 -m http.server 8080
```

Then open `http://localhost:8080/`. Tests need Node.js 22 or newer and no packages.

## Conformance

Checked with `conformance/check_site.mjs` from
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) at commit `a5efcf5`.
The check with a real model key (P2) has not been run yet.

## Third-party files

`runtime/`, `assistant.css` and `site.js` come from the spec repository above, Apache License 2.0.
Details are in `RUNTIME-SOURCE.md`. Everything else is original to this project and is also
released under the Apache License 2.0 (`LICENSE`).

## Calling this network from another agent site

Add `https://cloudlabworks.github.io/landing-zone-preflight/landing_zone_preflight` to the `tools` of your calling
agent and `https://cloudlabworks.github.io` to `allowed_peers` in your manifest. Your visitor is asked first. The
five reads run in this site's code in a hidden frame on this site's origin; pass the required list and the grant as
text. Nothing is stored and no cloud account is touched.

This site calls one partner, VerdictSLA, for questions about cloud outage credits. It is asked only when the visitor
asks, and only after the visitor agrees on a card. Policy text and identifiers are not sent to it, and its answer
never changes a preflight result.
