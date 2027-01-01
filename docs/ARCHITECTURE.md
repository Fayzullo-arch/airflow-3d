# Architecture

Where things are and how they work together. The physics is described in [PHYSICS.md](PHYSICS.md).

## Overview

```
UI (React, src/ui)  <->  UiBridge (src/contracts.ts)  <->  store (src/project)
                                                             |
                                        src/main.ts connects |
                         +------------------+----------------+-----------------+
                         |                  |                                  |
                 voxelizer (Worker)   solver (WebGPU, src/solver)    3D view (Three.js, src/render)
```

- `src/contracts.ts` is the frozen contract between the engine and the UI: project format, actions, statistics, limits. It changes only together with `CONTRACT_VERSION`; the version history is at the top of the file.
- `src/main.ts` connects the parts: store → `mountUi` → 3D view + voxel client + simulation.
- The solver and the 3D view share one `GPUDevice`.
- All numbers are in `config/`: `physics.json` (air, LBM, reference cases), `editor.json` (editor defaults, rendering, fields; `start` = the room and the buttons that are on when the app opens), `templates.json` (furnished rooms), `colormaps.json`.

## Folders

| Folder | Contents |
|---|---|
| `src/geometry` | room shapes, rounded corners (`outlineOf`, `roomWalls`) and ceilings, openings, objects, collisions, `validateProject` |
| `src/project` | pure edits, the store (undo, history, clock, scale, probe), file format and CSV report |
| `src/templates` | builds the furnished rooms from `config/templates.json` |
| `src/placement` | size variants of furniture, snapping to walls, corners and tables |
| `src/corners` | setting corner radii: moves furniture out of the corner, limits the radius; the small plan for the panel |
| `src/kitchen` | kitchen units: layout and fitting them to a wall |
| `src/people` | body size, mouth position, heat, seats on furniture |
| `src/annex`, `src/zones` | neighboring room and stairs: placement, two-layer air balance, CO₂ and age of air |
| `src/leaks` | window joints, wall cracks, U values |
| `src/solar`, `src/tree` | sun position and window light; crown shade, outer wall temperature |
| `src/catalog` | catalog, window profiles, search (Latin / Cyrillic, typos, three languages) |
| `src/voxel` | voxelizer (pure), its Web Worker and client |
| `src/solver/lbm` | WGSL shaders, dust, `LbmSolver` (buffers, steps, statistics) |
| `src/solver/core` | types, CPU reference, reference cases, `buildRoom` |
| `src/solver/sim` | controller, GPU reader (sections, cells, coarse volume), self tests |
| `src/solver/{walls,fans,zone,air,comfort,carry}` | wall layers; fans and the ventilation network; link to the neighboring room; CO₂ and age; ISO 7730 averages; moving the state to a new grid |
| `src/air`, `src/comfort` | fog zones and labels for unhealthy air and discomfort |
| `src/report` | the "Conclusion" button: `calc` (stay time, scan of the places, hidden drafts; pure), `fog` (colored fog of the harmful places: `harm.ts` pure, `puffs.ts` soft clouds, `worker.ts` does the whole judgement in a Web Worker), `rating` (energy, air and dust in percent, points out of 10; pure), `flow` (`streams.ts` traces lines along the air flow, `ribbons.ts` draws them as arrows), `legend` (strip below a picture), `draw` (marks in the 3D view, texts, the picture to save), `report.ts` (runs the calculation long enough, reads the fields, takes three pictures) |
| `src/recover` | after a failure of the graphics driver: loads the page again once and finishes an interrupted conclusion |
| `src/app` | section and volume refresh, automatic quality, volume Worker (marching cubes) |
| `src/render` | scene, models, materials, light, weather, camera, picking, field layers, post-processing |
| `src/ui` | React panels: shell, inspectors, catalog, layers, simulation, outdoor panel, room panel, templates, `report` (conclusion window), `phone` (layout for narrow touch screens) |
| `src/i18n` | `t()`, number formats and the three dictionaries (English, Russian, Uzbek) |
| `src/dev` | mock bridge and WebGPU probe pages |
| `scripts` | asset preparation, test browser, graphics card load for the dev server |
| `tests` | Vitest: geometry, editing, voxels, CPU solver, texts |

## Import rules (ESLint + `tests/boundaries.test.ts`)

- `src/ui` must not import Three.js, WebGPU, the solver or the renderer.
- `src/solver` and `src/render` must not import React or the UI.
- `geometry`, `project`, `voxel` and `solver/core` are plain TypeScript and are tested without a browser.

## Languages

- `t('key')` returns the text in the current language; `num`, `dec` and `toNumber` format and read numbers.
- The published site opens in English, the dev server in Uzbek (`lang` in `config/editor.json`); the choice made in the top bar is saved in `localStorage`.
- Changing the language rebuilds the React tree and refreshes the labels in the 3D view; the simulation goes on.
- `tests/i18n.test.ts` checks that all dictionaries have the same keys and parameters.

## Geometry and editing

- A plan point is [x, z], counterclockwise seen from above; Y is up. The back wall is z = 0.
- `Opening.offset` runs along the wall from its start. The position of an object is the center of its base; rotations are 0 / 90 / 180 / 270°.
- Furniture made of parts (tables, chairs, sofas, beds, shelves) is voxelized part by part, so there is air under a table and between shelves.
- `UiActions` → pure edits → `validateProject` → a valid project replaces the old one and goes on the undo list (50 steps), otherwise a notice is shown. One drag is one undo step.

## Voxel grid

- Inner volume plus one boundary cell; index i + nx (j + ny k).
- Types: FLUID, SOLID, HEATER, WALL, GLASS, PORT (open part of a window or door), PURIFIER, DOOR, VENT, GAP (row under a door).
- A real gap next to furniture of at least dx / 2 keeps at least one fluid cell.
- The Worker starts 300 ms after the last edit.

## Solver

- `SimSetup = { dims, flags, surf, params, t0, dt }`. `flags`: lowest three bits FLUID / SOLID / PORT, the 4th bit marks a port to the neighboring room, the rest is the surface index. `surf`: 16 f32 per surface.
- One step: FLOW (streaming, boundaries, LES, multi-rate collision, forcing) → TEMP (TVD advection, diffusion, surface fluxes) → DUST every second step. Workgroups of 8 × 8 × 4.
- Extra passes are attached to the solver: wall layers (once per second), comfort averages, CO₂ and age of air, flux to the neighboring room.
- Statistics are reduced on the GPU and read at most 4 times per second (≤ 64 numbers).
- The CPU reference (`core/reference.ts`) and the WGSL code use the same algorithm. `?selftest=verify` compares them; the other cases are `cavity`, `dhc`, `balance`, `dust`, `carry`, `fill` and `nan`.

## Controller

- States: idle, running, paused, converged, error. Convergence is only a notice; the run goes on until it is paused.
- The number of steps per submit adapts to about 16 ms. The measured time also holds the drawing of a frame, so between 16 and 34 ms the number grows slowly, it shrinks by 10 % when the frame rate drops below 29 and halves above 50 ms (`run` in `config/physics.json`); the next submit waits for `onSubmittedWorkDone`.
- A bad cell (NaN) restores the last good copy, which is saved every 5 simulated seconds.
- Changing the quality carries temperature, velocity and dust over to the new grid. Moving a person changes only the affected cells; the run goes on.
- A hidden window pauses the simulation. If the estimated memory is above 3 GB, the solver is not created.

## Rendering

- Frames are drawn only when something changes, at most 30 per second (15 in Eco mode).
- Walls between the camera and the room are hidden; invisible copies still cast sun shadows and appear in the floor reflection.
- Section: GPU → `mapAsync` → texture with a color map. Arrows and particles move with the measured velocity.
- Fogs: the volume is averaged to at most 250 000 cells, a Worker runs marching cubes. Fog materials are light in the middle and denser at the edge so that the room stays visible.
- Settled dust is drawn on the real surfaces of the models, as a map or as a coating.
- An old scene is freed only after the new one has been drawn, so shared shaders are not compiled again.
