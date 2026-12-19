# Vendored fallout1-ce sources

`src/` of [fallout1-ce](https://github.com/alexbatalov/fallout1-ce) (LICENSE.md), commit
`0609bcfd0ec40ff0571d0f57fab2821eb461dc8b` (2025-01-15): the ground truth for DH1, the Fallout 1
profile (`wiki/dh1_plan.md`, `wiki/fallout1.md`), as `raw/fallout2-ce` is for DH2.

Vendored 2026-12-14 the way `raw/fallout2-ce` is trimmed (cleanup_audit CA27): the platform ports
(`os/`), `third_party/`, the CMake build and upstream's CI are left out; they are upstream.
Unlike fallout2-ce, upstream keeps the engine in `src/game/`, `src/int/` and `src/plib/`.
