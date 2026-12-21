# Task T00: Remove Vite 8 `__dirname` deprecation warning in `vite.config.ts`

## Goal
Eliminate the Vite 8 `configLoader: 'native'` warning about `__dirname` in `vite.config.ts` by replacing all occurrences of `__dirname` with `import.meta.dirname`.

## Target File
- `vite.config.ts`

## Requirements
1. Replace `__dirname` with `import.meta.dirname` on every line where it is used inside `vite.config.ts` (inside `closeBundle` and `resolve.alias`).
2. Do NOT change any other logic, formatting, plugins, or comments.
3. Verify that `npm run verify` passes cleanly and that `vite build` no longer prints the `__dirname` warning.
