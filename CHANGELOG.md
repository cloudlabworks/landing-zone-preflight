# Changelog

## 2026-12-30

- First public release: agent manifest, one three-agent network, five read-only site actions, the comparison core and the reference runtime.
- Fixed: text around a pasted policy is no longer read as a grant. The page reads the policy document inside the paste.
- Fixed: text typed in the chat now has identifiers replaced with placeholders before any model sees it, and a pasted credential stops the message.
- Fixed: a pasted "not authorized" error is checked by site code before a model sees it.
- Added 20 injection, key-handling and chat cases. 38 tests in total.
