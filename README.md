# AirFlow 3D

A 3D simulator of how warm and cool air moves in a room, where dust travels and settles, and where the air gets stale. It runs in the browser; everything is calculated on the graphics card with WebGPU.

**Model the room you live in, check how the air circulates in it, and find the best places for your furniture and appliances.**

## What it is for

- **Checking the air circulation of a room:** where the air moves, where it stands still, where it is too cold or too warm, where drafts come from.
- **Placing furniture and equipment in the best spots:** move the sofa, the bed or the radiator and see at once what changes for the people in the room.
- **Designing an ideal room:** compare shapes, ceilings, walls, windows, heating and ventilation before anything is built. Every room gets a rating out of 10.

**Open it here: https://fayzullo-arch.github.io/airflow-3d/**

![Living room, one of the furnished rooms](docs/living-room.png)

## Features

- **Room:** shape, size, rounded corners, wall, floor and ceiling materials, windows and doors, a neighboring room and stairs.
- **Furnished rooms:** a living room, a bedroom, a kitchen and a T-shaped corridor to start from, and three rooms with a special shape (octagonal, with rounded corners, and with rounded corners under a dome).
- **Conclusion:** one button checks every place in the room for a person who stands, sits or lies there. It marks the best and the harmful places and hidden drafts in three pictures (harmful places as colored fog: pink for a draft, blue for cold, orange for heat, violet for stuffy air, light violet for dust), and tells how many hours you can stay and what affects you first (cold, draft, CO₂ or dust). The result can be saved as one picture. The times are estimates from standards, not medical advice.
- **Rating:** the conclusion gives the room a grade out of 10 from three values in percent: energy efficiency, oxygen and air circulation, and how well dust is kept from building up. It also says what would raise the grade most. The rating is for comparing rooms with each other; it is not an energy certificate.
- **Air flow in the pictures:** the pictures of the conclusion show the flow as lines with arrows, blue where the air is cooler and orange where it is warmer.
- **Values at a point:** click a wall, the floor or a section plane to read the temperature, air speed and dust there.
- **Equipment:** radiators, a heated floor, air conditioner, air purifier, ventilation, range hood, furniture.
- **Temperature:** hot and cold air clouds, section planes, flow arrows and particles.
- **Comfort:** drafts, head-to-ankle temperature difference, cold floor (ISO 7730).
- **Unhealthy air:** CO₂ from breathing, oxygen, stale air; the worst 10 % of the air is shown in 3D.
- **Dust:** how PM2.5 spreads and settles on furniture.
- **Outdoors:** four seasons, sun, wind, and a tree that gives shade.
- **Forecast:** one second can stand for an hour, a day or a week.
- **Phones and tablets:** a touch layout; one finger turns the view, two fingers zoom, tap an item to select it and then drag it.
- **Languages:** English, Russian and Uzbek. Switch in the top bar; the choice is remembered.

| Hot air, cold air, comfort and stale air zones | Unhealthy air around people |
|---|---|
| ![Air zones](docs/fogs.png) | ![Unhealthy air](docs/unhealthy-air.png) |

| Choosing a furnished room | Shade of a tree in summer |
|---|---|
| ![Furnished rooms](docs/templates.png) | ![Tree shade](docs/tree-shade.png) |

The conclusion for the living room, saved as one picture:

<img src="docs/conclusion.jpg" alt="Conclusion: rating, best places, harmful places and hidden drafts, with the air flow" width="720">

## Requirements

- A computer with a recent version of Chrome or Edge (with WebGPU).
- Or a phone or tablet with WebGPU: Android 12 with a recent Chrome, or iOS 26 and later. The touch layout was tested in phone emulation with typical phone graphics limits, not yet on a real phone; the calculation there is coarser and slower.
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
