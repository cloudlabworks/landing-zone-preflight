# Changelog

## 2026-12-31

- Other agent sites can now call this network. An action bridge (`bridge/`) shares the five reads; the comparison still runs in this site's code.
- Added one partner link: an agent that can ask VerdictSLA about cloud outage credits, only when the visitor asks and only after the visitor agrees on a card. It has no page action, and policy text and identifiers are not sent to it.
- Fixed the same day: a live test showed the assistant could write an answer headed "From VerdictSLA" without contacting VerdictSLA. Site code now checks every answer that names the partner. It removes the answer when that site was not contacted, and says so when the visitor declined.
- Added 12 tests for the bridge, the partner link and that check. 50 tests in total.

## 2026-12-30

- First public release: agent manifest, one three-agent network, five read-only site actions, the comparison core and the reference runtime.
- Fixed: text around a pasted policy is no longer read as a grant. The page reads the policy document inside the paste.
- Fixed: text typed in the chat now has identifiers replaced with placeholders before any model sees it, and a pasted credential stops the message.
- Fixed: a pasted "not authorized" error is checked by site code before a model sees it.
- Added 20 injection, key-handling and chat cases. 38 tests in total.
