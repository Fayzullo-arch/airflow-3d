# AirFlow 3D

A 3D simulator of how warm and cool air moves in a room, where dust travels and settles, and where the air gets stale. It runs in the browser; everything is calculated on the graphics card with WebGPU.

**Open it here: https://fayzullo-arch.github.io/airflow-3d/**

![Living room, one of the furnished rooms](docs/living-room.png)

## Features

- **Room:** shape, size, wall, floor and ceiling materials, windows and doors, a neighboring room and stairs.
- **Furnished rooms:** a living room, a bedroom and a kitchen to start from.
- **Equipment:** radiators, a heated floor, air conditioner, air purifier, ventilation, range hood, furniture.
- **Temperature:** hot and cold air clouds, section planes, flow arrows and particles.
- **Comfort:** drafts, head-to-ankle temperature difference, cold floor (ISO 7730).
- **Unhealthy air:** CO₂ from breathing, oxygen, stale air; the worst 10 % of the air is shown in 3D.
- **Dust:** how PM2.5 spreads and settles on furniture.
- **Outdoors:** four seasons, sun, wind, and a tree that gives shade.
- **Forecast:** one second can stand for an hour, a day or a week.
- **Languages:** English, Russian and Uzbek. Switch in the top bar; the choice is remembered.

| Hot air, cold air, comfort and stale air zones | Unhealthy air around people |
|---|---|
| ![Air zones](docs/fogs.png) | ![Unhealthy air](docs/unhealthy-air.png) |

| Choosing a furnished room | Shade of a tree in summer |
|---|---|
| ![Furnished rooms](docs/templates.png) | ![Tree shade](docs/tree-shade.png) |

## Requirements

- A computer with a recent version of Chrome or Edge (with WebGPU). The app is not adapted to phones.
- A dedicated graphics card is recommended; the app was tested on an RTX 3070 Laptop. On a Windows laptop: Settings → System → Display → Graphics → Chrome or Edge → "High performance".
- If it runs slowly, set "Quality" in the top bar to "low".

Your project is stored in your own browser and is not sent anywhere. The graphics card load (%) is shown only when the app runs on your own computer, not on the website.

## Running it locally

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:5173. On Windows you can also double-click `start.bat` after `npm install`. The local version opens in Uzbek at first; choose English in the top bar.

| Command | What it does |
|---|---|
| `npm run dev` | starts the app |
| `npm run check` | type check, ESLint and tests |
| `npm run build` | builds the website into `dist` |

## Accuracy

Air flow is calculated with the lattice Boltzmann method (LBM, D3Q19). The solver has been checked against reference cases from the literature, but **not against measurements in a real room**. The results are estimates: do not use them for ventilation design, medical conclusions or gas safety.

The equations, coefficients and reference cases are in [docs/PHYSICS.md](docs/PHYSICS.md).

## Code

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is organized
- [docs/PHYSICS.md](docs/PHYSICS.md): the physics behind it

TypeScript, React (interface only), Three.js, WebGPU / WGSL, Vite, Vitest. Textures, skies and the tree model are from [Poly Haven](https://polyhaven.com) (CC0).
