ORCH-8 done.
- Branch `ticket/orch-8` → merges `ff63594` (feature, 7b636c5) and `4a2f676` (fix, 210bbce) into `epic/orch-1`.
- Checks (Manager, main checkout): `heavy npm test` 55 files / 633 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; all 112 chunk names match the host regex; reload → `app.bundle` served (jsUrl, 1.39 MB app.js + mermaid chunks); command-center and tasks untouched.
- Decisions (user): mermaid dependency with dynamic import; separate nav panel Profiles; blocked edges drawn; role bodies as preformatted text; on load errors show errors only.
- Review: OK with one minor (`as View` cast) → fixed 7b636c5.
- Live regression found by Manager after the first merge: the host 0.51 silently dropped the frontend bundle (`bundle: null`, every orchestrator panel unavailable) because one chunk name `chunks/mermaid.core-HTYMODKH.js` failed the host check `^chunks/[A-Za-z0-9_-]+\.js$`. Fix 210bbce: dynamic import of a local `mermaidLoader` module. Verified live: bundle served, panels back.
- Acceptance: dashed back-edges test (test/profile-diagram.test.ts); broken Profiles.md → RPC errors + orch_start_run refusal; running run keeps its snapshot + UI shows current-file errors (test/profile-versions.test.ts); when.status and max rework from the engine description — live: "shipper → watcher when ok", "max rework 3", 4 Mermaid SVGs with dashed rework edges; screenshots attached (orch-8-profiles-roles.jpg, orch-8-profiles-chain.jpg).
- Not checked live: the tab with broken Profiles.md (tests only).
- Follow-up risk: no automated check for chunk names; a future dependency with a dot in a chunk name would silently break the UI again.
