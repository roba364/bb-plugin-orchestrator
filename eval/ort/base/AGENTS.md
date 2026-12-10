# ort-kit

A small ESM library of helpers. No dependencies.

- Gate before every push: `npm test` (runs `node --test test/*.test.js`).
- Public API is re-exported from `src/index.js`; export new functions there.
- Keep changes inside the files the plan names. `src/legacy-report.js` is frozen: its output is compared byte for byte by `test/legacy-report.test.js`.
- Tests use `node:test` and `node:assert/strict`.
