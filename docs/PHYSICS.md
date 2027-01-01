# Physics

The equations, coefficients and reference cases used by AirFlow 3D. The numbers live in [config/physics.json](../config/physics.json); comments in the code refer to the section numbers below.

Values marked **[~]** are approximate or were not rechecked against the original source.

## 1. Flow: LBM D3Q19 + Smagorinsky + Boussinesq

- Lattice: D3Q19, cs² = 1/3, weights 1/3, 1/18, 1/36. The stored value is h_q = f_q − w_q (for f32 accuracy; a zero buffer is still air).
- One step: pull streaming → boundaries → rho = 1 + sum(h), u = (sum(c_q f_q) + F/2) / rho → LES → multi-rate collision + Guo forcing term.
- Collision: n_q = f_q − feq_q, with feq_q = w_q rho (1 + 3 cu + 4.5 cu² − 1.5 u²), is split into four parts: shear (traceless second moment) relaxes at 1 / tau, bulk (trace) at 1.5, odd third-order moments at 1.85, higher even moments at 1.4. The force enters each part as (1 − omega / 2) S_q (Guo). Method: d'Humières et al., Phil. Trans. R. Soc. A 360 (2002) 437. The last three rates were chosen from a linear stability analysis of this D3Q19 scheme (sheared flow, bounce-back wall, tau 0.501–0.52). BGK is unstable at low tau, and plain regularization (Latt, Chopard 2006) was unstable in the shear next to walls (13 % error in the cavity).
- LES (Smagorinsky, local): Pi_ab = sum(c_qa c_qb (f_q − feq_q)), |Pi| = sqrt(Pi_ab Pi_ab); tau = (tau0 + sqrt(tau0² + 18 sqrt(2) Cs² |Pi| / rho)) / 2, Cs = 0.17; nu_t = (tau − tau0) / 3.
- Boussinesq: F_y = rho g_lat beta (T − T_ref), beta = 1 / 293 K⁻¹, g = 9.81 m/s². T_ref is always the current mean room temperature (from the statistics, 4 Hz); the pressure of the outdoor air column is applied at the ports (section 4).

## 2. Temperature: finite-difference advection–diffusion

- Two f32 buffers (A–B), cell centered, explicit Euler, conservative (face flux) form.
- Advection: TVD with the van Leer limiter psi(r) = (r + |r|) / (1 + |r|). The numerical diffusion of plain upwind, u dx / 2 ≈ 0.01 m²/s, would be far too large. Face velocity = mean of the two neighboring cells.
- Diffusion: central difference, alpha = nu0 / Pr + nu_t / Pr_t, Pr = 0.71, Pr_t = 0.85. Stability: alpha_lat ≤ 1/6, CFL ≤ 0.3.
- Face to a solid cell: no advective flux; the heat flux is G (T_s − T_cell) + Q (section 4). Conservative form: dT = −sum(u_n (T_face − T_ref)) + diffusion + surface flux. (Without T_ref the T div u term produced 8 % artificial heat.)

## 3. Units (lattice ↔ SI)

- dt = Ma_u dx / U_ref, Ma_u = 0.1, u_lat = u dt / dx. U_ref = 1 m/s (the table is for this value). With an open port U_ref = max(1, 1.2 sqrt(2 g beta |T_in − T_out| h)), h = vertical extent of the ports (1.84 m/s for 25 K and 1.4 m); if U_ref grows, the run restarts.
- nu_lat = nu dt / dx², nu = 1.5e-5 m²/s; g_lat = g dt² / dx; T stays in °C.

| quality | dx, m | dt, s | steps / simulated second | nu_lat (air) | tau0 used | nu0 SI, m²/s | g_lat |
|---|---|---|---|---|---|---|---|
| low | 0.16 | 0.016 | 62.5 | 9.4e-6 | 0.5011 | 6e-4 | 0.0157 |
| medium | 0.08 | 0.008 | 125 | 1.9e-5 | 0.5023 | 6e-4 | 0.00785 |
| high | 0.04 | 0.004 | 250 | 3.8e-5 | 0.5045 | 6e-4 | 0.00392 |

- **Important:** the real viscosity of air is not resolved on these grids. The background viscosity is the same at every quality: nu0 = 6e-4 m²/s, tau0 = max(0.501, 0.5 + 3 nu0 dt / dx²). The value was chosen from the plume flow rate and jet reference cases (section 6) and lies in the range of Chen, Xu 1998 (nu_t = 0.03874 v l; v = 0.1 m/s, l = 0.16 m). The LES nu_t is added on top. "Ultra" quality uses a 2 cm cell.
- In the reference cases (section 6) tau0 follows from the real Re / Ra and LES is off (Cs = 0).

## 4. Boundaries

### Solid cells
Halfway bounce-back, the wall lies in the middle of the cell face. Moving wall (reference cases only): f_q = f_opp + 6 w_q (c_q · u_w).

### Devices with a fan
Air purifier, laptop, PC, air conditioner; Q = flowM3h / 3600, outlet speed limited to 1.5 m/s on the cell faces.

- The cells are divided into outlet and suction groups, each with a direction d. Purifier: blows up, draws sideways from 0.04–0.6 h. Laptop: blows back and up at 30° from the rear 40 %, draws from the top. PC: front to back. Air conditioner: draws from the top, blows forward and down at 35° from below.
- The face itself is a solid wall (bounce-back); the flow is a source or sink in the neighboring cell: r = Q_lat / N per face, Q_lat = Q dt / dx³. Suction: f → f (1 − r / rho). Blowing: f_q += w_q r (1 + 3 c_q · u_j), where u_j = d × the real outlet speed Q / A_slot (A in m²: air conditioner 0.05, purifier 0.05, PC 0.012, laptop 0.003, approximate; at most 4 m/s). Mass and momentum therefore do not depend on the grid. The time step follows from sqrt(u_face u_j) ≤ 0.15 lattice units. (An earlier moving-wall version kept only 37 % of the momentum.)
- Air passes only through faces with d · n > 0.3 (outlet) or < −0.3 (suction). Temperature of the outgoing air = suction probe + P / (1206 Q) (−P for an air conditioner while the thermostat asks for cooling, 0 for a purifier). Dust = (1 − eta) c_ref (eta = 1 for the purifier, 0 for the others). If the flow is blocked, the power is given to the surfaces of the device. The outlet speed is added to U_ref.

### Room ventilation (natural draft)
- Driving pressure dp_j = rho g H_j (T_in − T_out) / T_out, H_j = duct height + height of the opening, T_in = temperature at the opening.
- Every element follows dp = zeta rho v² / 2. Inlets are parallel: the gap under a door, open windows and doors (Cd = 0.6, zeta = 1 / Cd²). Duct: zeta = 0.5 (inlet) + 1 (outlet) + 2 (grille) + 0.035 H_duct / d. The room pressure p is found by bisection from sum Cd A_k sqrt(−2 p / rho) = sum (A_j / sqrt(zeta_j)) sqrt(2 (dp_j + p) / rho). Q is updated with T_in during the run. zeta and lambda are textbook values, approximate.
- Wind: outer pressure Cp rho v² / 2 with Cp = 0.7 cos on the windward side, 0.3 cos (negative) on the leeward side and −0.5 at the duct mouth (approximate). The flow has a sign: with reversed pressure air comes in through the duct with the outdoor temperature and dust. The same wind pressure is applied at open windows and doors (density addition 3 (p / rho) dt² / dx²), limited by |p / rho| ≤ 1.5² / 2 m²/s².
- Air entering under a door comes from the neighboring room (initial temperature, P_inf c_out) or from outside (T_out, c_out).
- Range hood: draws from below above the hob and sends the air outside. The forced flow Q_v (≤ 1.5 m/s at the suction face) sets the room pressure through sum Q_in = Q_v; the underpressure is limited to 50 Pa, otherwise Q_v is reduced (0 if there is no way in). Without a port Q_v equals exactly the flow entering through the gaps.
- Attic: a vent opening (default) and a hood that is off (d = 0.15 m, zeta = 0.5 + 1 + 2 + 5 for the filter) open straight into an unheated attic: mouth at ceiling + 0.3 m, T = T_out, no wind pressure. With a roof outlet the duct height counts and Cp = −0.5.
- The hob gives its power from its top faces, the fridge 50 W from its whole surface, q = P / N.

### Open windows and doors (ports)
- Pressure boundary by anti-bounce-back: f_q = −f_opp + 2 w_q rho_w (1 + 4.5 (c_q · u_b)² − 1.5 u_b²), u_b = velocity of the boundary cell.
- rho_w = 1 + 3 g_lat beta (T_out − T_ref)(y − y_ref) − 1.5 zeta s |s|, s = c_q · u_b, y_ref = mean height of the port cells. The first term is the hydrostatic pressure of the outdoor column, the second the loss in the opening: zeta = 1 / Cd² − 1, Cd = 0.6 (sharp-edged opening).
- Port temperature = T_out: inflow brings the outdoor temperature, outflow carries the room's own.
- The closed part is a wall (glass or door leaf). Open part of a door = width × opening. Windows have one sash per 0.9 m; every other sash opens.

### Walls, glass, doors, floor, ceiling, furniture
- Every solid face has a surface layer and two inner layers (1D conduction, 1 s step): C1 dT_s/dt = h_c (T_air − T_s) + h_r (T_mean − T_s) + light + K12 (T2 − T_s); the last layer loses K3 (T_out − T3), 1 / K3 = d3 / (2 lambda) + R_se.
- h_c (ISO 6946) = 2.5 sideways, 5 for heat going up, 0.7 for heat going down; h_r = 4 eps sigma T³ = 5.1 (eps 0.9); T_mean = area mean of all surfaces.
- Layer 1 = sqrt(a · 240 s), layer 2 = five times that, layer 3 = the rest (≤ 5 % from the exact solution).
- rho c, MJ/(m³ K), textbook values: brick 1.8, concrete 2.4, plasterboard 0.9, wood 0.8, glass 1.875, fabric 0.07. Floor and ceiling: 10 cm concrete, insulated at the back. Furniture: 18 mm wood; upholstery 5 cm (approximate). The start is a steady state at the initial temperature. rho cp of air = 1206 J/(m³ K).
- Steady state: U = 1 / (R_si + d / lambda + R_se), R_si = 0.13, R_se = 0.04 m² K/W (ISO 6946). lambda, W/(m K), from the ISO 10456 range: brick 0.77, concrete 2.3, plasterboard 0.25, wood 0.13.
- Glass Ug, W/(m² K): single 5.8, double 2.8, triple 1.8. Window Uw = 0.7 Ug + 0.3 Uf (d_nom / d) (simplified ISO 10077), Uf = 3.0 / 2.2 / 2.0 / 1.6 / 1.3 and d_nom = 45 / 58 / 60 / 70 / 80 mm for 1…5 chambers. Closed door: 1 / (R_si + d / 0.13 + R_se), 2.0 if no thickness is given.

### Heaters
- Q = (1 − s) P dt / (rho cp dx³ N) on the N faces that touch air. The radiant share s goes to all surfaces by area: electric heater, TV and people 0.5 (Overby, Steen-Thode 1990), radiator 0.3, lamp 0.6 (approximate), devices with a fan 0. A baseboard heater also warms the wall up to 0.6 m above it. Floor heating gives its power to the floor surface.
- Guard: above 90 °C in the air next to a face Q falls linearly and is 0 at 110 °C (approximate). Thermostat: 0.5 m from the heater, y = 1.1 m, 0.5 K hysteresis.

### Sun
- Declination d = 23.45 sin(2 pi (284 + n) / 365), sin h = sin phi sin d + cos phi cos d cos H, H = 15 (hour − 12) (Duffie, Beckman).
- Direct light I = 1353 × 0.7^(AM^0.678), AM = 1 / sin h (Meinel), × (1 − cloud cover).
- Through a window P = I cos(incidence) A g; g: single 0.85, double 0.75, triple 0.65, open part 1, curtain × 0.6 (approximate). The rays go to the first solid cell and warm its surface; diffuse light and reflections are not modeled indoors.

### Air leakage
- Window joints: A = b L (1 − opening), L = 2 width + (sashes + 1) height, b = 1.2 / 0.5 / 0.25 / 0.08 / 0 mm for 1…5 chambers (5 = airtight), lower and upper half separately.
- Wall cracks: A = 3 cm²/m² × ((0.5 − d) / 0.4)², zero for walls of 0.5 m and more, in three layers by height.
- Both are part of the ventilation network: Q = Cd A sqrt(2 |dx|), outer pressure x_j = Cp w² / 2 − g y_j (T_in − T_out) / T_out; cold air enters below, warm air leaves above, sum Q = 0. The flow is given to the cells at the frame edge or under the crack line, so mass is exact.
- Gap under an inner door: the neighboring room has the outdoor pressure at half its height (neutral level). A curtain adds zeta = 20 to its window. The values of b, 3 cm²/m², 0.5 m, the neutral level and 20 are approximate.

## 5. Buffers, memory, stability

- Distributions: 2 × 19 × f32, SoA, h[q n + i], i = x + nx (y + ny z) = 152 B per cell. With `shader-f16` they are stored in 16 bits (76 B per cell) and calculated in f32; `?f16=0` turns this off. Temperature 8 B, flags 4 B, macro (u, nu_t) 16 B.
- Surface table: up to 4096 records of 64 B. Layer temperatures use the solid cells of existing buffers, so they need no extra memory.
- The largest room has 59 670 / 429 260 / 3 264 408 cells at low / medium / high quality.
- Stability: tau0 ≥ 0.501; |u_lat| ≤ 0.1 (target; 0.15 next to outlets); above 0.2 the app shows a warning; alpha_lat ≤ 1/6.
- NaN guard: the statistics pass counts cells with rho outside 0.5…2 or T outside −100…200 °C. If there are any, the solver returns to the last good state.
- Convergence: R = max(|d T_mean| / 1 K, |d E_k| / E_k) per simulated second; R < 1e-3 ten times in a row.

## 6. Reference cases

Run them with `?selftest=verify` in the address of the dev server.

- GPU against CPU: 16³ cells, 50 steps, flow + temperature + buoyancy. Limits: max |d h_q| ≤ 1e-5, max |d T| ≤ 1e-4 K; with 16-bit storage 2e-5 and 1e-3 K.
- Lid-driven cavity, Re = 1000, quasi-2D, 128 × 128 × 4, u_lid = 0.1, tau0 = 0.5384. Reference: Ghia, Ghia, Shin, J. Comput. Phys. 48 (1982) 387: u_min = −0.38289 (y = 0.1719), v_max = 0.37095 (x = 0.1563), v_min = −0.51550 (x = 0.9063). Limit: 3 % for each value; measured errors 2.4 / 2.6 / 1.5 %.
- Differentially heated cube, Ra = 1e5, Pr = 0.71, 64³ cells, adiabatic side walls. Reference: Tric, Labrosse, Betrouni, IJHMT 43 (2000) 4043: Nu = 4.337; Fusegi et al., IJHMT 34 (1991) 1543: Nu = 4.361. Limit: 10 %; the solver gives Nu = 4.330.
- Jet (0.32 m opening, 1 m/s): 0.77–0.94 of the momentum is kept at 8 cm.
- Plume above 200 W: Q(z) = 0.005 P^(1/3) (z + z0)^(5/3) gives 46 l/s at 1 m; the solver gives 101 / 63 / 43 l/s at 16 / 8 / 4 cm.
- Energy balance (air + walls + outside): limit 5 %, measured 1.8 %.
- Method: Krüger et al., The Lattice Boltzmann Method (2017); Guo, Zheng, Shi, PRE 65 (2002) 046308; Hou et al. (1996, LES); Lilly 1967 (Cs = 0.17).

These cases check the solver against published solutions. The results have **not** been compared with measurements in a real room.

## 7. Dust

- Passive scalar with two classes, µg/m³: fine F = PM2.5 (represented by 1 µm), coarse C = PM10 − PM2.5 (6 µm). No resuspension.
- Settling (Stokes): v_s = rho_p d² g Cc / (18 mu), rho_p = 1000 kg/m³, mu = 1.81e-5 Pa s, Cc = 1 + 2.52 · 0.066 µm / d (Hinds, Aerosol Technology, 1999): F 3.5e-5 m/s, C 1.11e-3 m/s.
- dc/dt = −div(u c) + div(D grad c) + d(v_s c)/dy + source, D = (nu0 + nu_t) / Sc_t, Sc_t = 0.7. One dust step per 2 flow steps. Advection is conservative relative to the room mean. Initial c = P_inf c_out.
- Flux to a solid face J = v_d c_cell. Faces looking up: v_d = v_s + k_s v_t. Vertical faces and ceilings: v_d = k_s v_t f, f = clamp(|u| / 0.05 m/s, 0.2, 5) (approximate). v_t = 1e-5 m/s (from the range in Lai, Nazaroff, J. Aerosol Sci. 31 (2000) 463). k_s: smooth 1, fabric 3, carpet 5.
- Thermophoresis (Talbot et al., J. Fluid Mech. 101 (1980) 737): v_th = K_th Pr q / (rho cp T), q = convective flux from the air to the surface; K_th = 2 Cs (kr + Ct Kn) Cc / ((1 + 3 Cm Kn)(1 + 2 kr + 2 Ct Kn)), Cs 1.17, Ct 2.18, Cm 1.14, Kn = 2 lambda / d, kr = 0.1 (approximate): F 0.41, C 0.26.
- Electrostatics (Hinds 1999): v_e = Z E, Z = n e Cc / (3 pi mu d), n = mean |charge| in Boltzmann equilibrium (F 2.36, C 5.79); bipolar charge: v_d = (max(0, v_0 + v_e) + max(0, v_0 − v_e)) / 2. E = 5 kV/m on fabric and carpet, 0 elsewhere (an assumption without a source).
- Check in an empty 4 × 5 × 2.7 m room: loss rate about 0.1 1/h for F and 1.5 1/h for C (literature: 0.1–0.4 and 1–3 1/h).
- Inlet: air through an open port carries P_port c_out (with a curtain F 0.9, C 0.7, otherwise 1); air through gaps carries P_inf c_out, P_inf: F 0.8, C 0.4 (from the range in Chen, Zhao, Atmos. Environ. 45 (2011) 275).
- Indoor source: spread evenly over the lowest 0.5 m, half F and half C.
- Mass balance error |M(t) − M(0) − (in + source − settled − cleaned)| / max(M(0), in + source): limit 2 %, measured 0.002 %.
- Breathing zone = mean F at y = 0.75–1.7 m. k_s, v_t, P_port, P_inf and the source shares are approximate.

## 8. Comfort (ISO 7730:2005, EN 16798-1:2019, category II / B)

- Averages of |u|, |u|² and T in every cell with a 30 s time constant of simulated time. v = <|u|>, SD = sqrt(<|u|²> − v²), Tu = 100 SD / v, %. Only fluctuations resolved by the grid are counted, so Tu is underestimated.
- Draft: DR = (34 − T)(v − 0.05)^0.62 (0.37 v Tu + 3.14), %. Marked where DR > 20 % at y = 0.1–1.8 m.
- Head to ankle: dT = <T>(1.1 m) − <T>(0.1 m) (sitting person). Marked where dT > 3 K.
- Cold floor: surface temperature of the floor below 19 °C (recommended range 19–29 °C). Heat loss to the ground is not modeled.

## 9. CO₂, oxygen and age of air

- Two passive scalars: x = CO₂ above outdoor air (ppm), tau = age of air (s since it came in from outside). Same transport as dust, no settling; the source of tau is 1 s per second. Air entering through ports and gaps has x = 0 and tau = 0; air from a modeled neighboring room carries that room's values. Devices with a fan return the mean of what they draw in (a purifier does not remove CO₂).
- A person gives 20 l/h of CO₂ standing or sitting and 13.6 l/h asleep (EN 16798-1 [~]), released 0.25 m in front of the mouth, and 85 / 75 / 50 W of heat [~]. Oxygen O₂ = 20.95 − x / 0.85 / 10⁴, % (respiratory quotient 0.85); outdoor CO₂ is 420 ppm. Inhaled air = mean of the cells 0.15–0.6 m from the mouth.
- Levels at y = 0.1–1.8 m, 1 stuffy / 2 harmful: CO₂ > 1220 / 1770 ppm (EN 16798-1 category II / III: outdoors +800 / +1350 [~]); tau > 120 / 240 min (0.5 air changes per hour = 120 min [~]; age is a sign, not harm itself); PM2.5 > 37.5 / 75 µg/m³ (WHO 2021 interim targets). The level is the worst of the three.
- Forecast (hour / day / week per second): mixed-room solution for the extra time B: M' = M e^(−kB) + G (1 − e^(−kB)) / k, the same for tau with G = 1. The exchange k comes from the run: k = (G − dM/dt) / M, smoothed over 60 s and kept within 0.05–2 times the ACH. Growth is shared in proportion to the local age of air. x ≤ 40 000 ppm.
- Not modeled: carbon monoxide, natural gas, humidity, odors.

## 10. Tree shade, sun-warmed walls and outdoor coolness

- Crown = ellipsoid measured from the model (radii 1.13 × 1.30 × 1.88 m at a height of 4.53 m, 27.8 m² of leaves, 6 m² of branches). Beer–Lambert: tau = exp(−e s), s = path in the crown, e = (0.5 A_leaf b + 0.25 A_branch) / V; leaf share b: winter 0, spring 0.7, summer 1, autumn 0.6 [~].
- Sky: diffuse light = 10 % of direct [~]; clouds N: global × (1 − 0.75 N^3.4) (Kasten, Czeplak 1980 [~]); ground albedo 0.2, snow 0.7.
- Outer wall: sol-air temperature T_sa = T_out + alpha I / h_o, h_o = 25 W/(m² K); alpha: brick 0.63, concrete 0.65, white plasterboard 0.26 (ASHRAE), wood 0.6 [~]. Behind the wall: daily mean + exp(−d / delta)(current − mean), delta = sqrt(lambda P / (pi rho c)), P = 24 h; the time lag is not included. Doors, frames, the roof and gaps stay at T_out.
- Air in the shade: dT = 0.85 K × b × share of light held by the crown × min(1, GHI / 800) × growth (0 at 5 °C, 1 at 20 °C). 0.85 K is the value measured by Rahman et al. (2017) for street lime trees, an upper limit for a small tree. The tree does not block wind.
- Ground surface: (1 − albedo)(direct tau + diffuse × sky share) + long-wave = h (T_s − T) + evaporation (0.5 [~]) + into the soil (0.1 [~]), h = 5.7 + 3.8 U; sky temperature 0.0552 T^1.5 (Swinbank [~]).
- Felt (operative) temperature = (h_c T + h_r T_mrt) / (h_c + h_r) at 1.1 m, h_c = 8.3 v^0.6, h_r = 4.7; T_mrt for a standing person after VDI 3787. Color limits 9 / 26 / 38 °C follow the UTCI scale [~]. Humidity and clothing are not included, so this is neither UTCI nor PET.

## 11. Neighboring room and stairs

- The neighboring room (beside; above or below) is not calculated in 3D: it is two air layers of equal volume, each with T, PM2.5 and PM10, plus CO₂ and age of air for the whole room. rho c (V / 2) dT_k/dt = links + outer openings + heater − surfaces + exchange between the layers. Walls, size, heater and weather are the same as in the main room.
- Exchange between the layers: plume above a heater 5 Q^(1/3) (z + z0)^(5/3) l/s (63 % next to a wall); flow along walls 2.75 dT^0.4 z^1.2 l/s per meter (REHVA Guidebook 1 [~]); with cold air on top 0.055 sqrt(D⁵ g beta dT) (Epstein 1988 [~]).
- Link to the 3D run: the lower and upper half of the open door and the stair hole are ports with the temperature, dust and CO₂ of the neighboring layer, rho_w = 1 + 3 [g_lat beta (T_k − T_ref)(y − y_ref) + h_k]. The flow is collected from the 3D run by continuity every 2 steps and given to the neighboring room, so air and heat are conserved in both rooms.
- Pressure p of the neighboring room: net flow from outside = net flow passed to the main room, smoothed over 3 s; excess flow is stopped with the inertia I = 0.9 / sqrt(A). The initial p, the gap under a closed door and duct draft come from the ventilation network of section 4 (every room is a node).
- Stairs: straight 0.9 × 3.2 m, quarter-turn 2.4 × 2.4 m, spiral d = 1.6 m; the steps are solid cells, the hole is 2.0–3.1 m². Checks: a 0.8 × 2.1 m door passes 540 m³/h (two-layer formula: 580); the stair hole on an 8 cm grid passes 0.6–0.7 of Epstein's flow (the steps block part of it). Energy error of the neighboring room < 3 %.

## 12. Stay time and harm ("Conclusion")

Numbers: `config/physics.json` "stay", `config/editor.json` "report"; code: `src/report`. The stay time is the number of hours until the first of five effects reaches its limit, if the air stays as it is now. This is an estimate from standards, not medical advice, and it has not been tested on people.

- Cold / heat: ISO 7730 heat balance L (W/m²), PMV = (0.303 e^(−0.036 M) + 0.028) L. Mean radiant temperature comes from the surfaces around the body (96 rays). M = 1.2 / 1.0 / 0.7 met for standing / sitting / lying [~]. Clothing in winter 1 / 1 / 3 clo (with a blanket; Lin, Deng 2008: 0.9–4.9), in summer 0.5 / 0.5 / 1.5 [~], linear between 10 and 20 °C outdoors; humidity 40 % [~]. The body balances |PMV| ≤ 0.5 by itself [~]; the rest gives t = 40 W h/m² / (|L| − L_0.5), the heat debt limit of ISO 11079 (144 kJ/m²).
- Draft: t = 8 h × DR_limit / DR with DR_limit = 20 / 10 / 10 % [~]. No standard gives a limit in hours. DR is the largest of ankles, waist and neck (section 8).
- CO₂: x(t) = (x0 e^(−kt) + G (1 − e^(−kt)) / k) × local / mean age of air (kept within 0.5–2), limit 1220 ppm (section 9). G comes from the people in the room, or from one person if it is empty. k is the flow from outside divided by the volume; once the air has been renewed one time it comes from the means of the run (section 9).
- Dust: t = 15 µg/m³ × 16 m³ / (C × breathing rate), 0.72 / 0.258 / 0.276 m³/h (EPA 2011); 15 µg/m³ is the daily PM2.5 guideline of WHO 2021.
- Stages: 0.5 / 1 / 2 of a limit used up. Places are checked every 0.25 m and ranked by the sum of the shares after 8 hours.
- Hidden draft: DR 10–20 % (above 20 % it belongs to the draft zone of section 8). The source is found by following the flow backwards for up to 5 m [~]. The flow through gaps comes from the ventilation network of section 4.
- Check: PMV is within 0.1 of 18 published ISO 7730 / ASHRAE 55 values (`tests/stay.test.ts`).

## 13. Rating of the room, 10 points

Numbers: `config/physics.json` "rating"; code: `src/report/rating`. The rating is meant for comparing rooms and layouts with each other; it is not an official standard or an energy certificate. Weights and the limits of the words are our own choice [~].

- Total = (energy + air + dust) / 3, points = percent / 10. Every value = 100 × (0.7 × min(1, main part) + 0.3 × min(1, second part)). The space people use = air at y = 0.1–1.8 m. From 4 / 6 / 8 points: fair / good / excellent.
- **Energy efficiency.** Main part = H_norm / H with H = Σ(U A) + rho c V max(k, n_need) / 3600 in W/K for the outer walls, windows and doors (U from section 4). Shared walls, the floor and the ceiling are left out because the model has no loss through them. H_norm is the same room with U = 0.28 for walls, 1.3 for windows, 1.8 W/(m² K) for doors (reference building, Annex 1 of the German [GEG](https://www.gesetze-im-internet.de/geg/anlage_1.html)) and the needed fresh air. Second part = share of the space people use that is not more than 1 K colder than the room mean (warmer, if it is hotter outdoors); 1 K is the operative temperature band of ISO 7730 category A. Heat that stays under the ceiling or behind furniture lowers it.
- **Oxygen and air circulation.** Main part = k / n_need; k = exchange with outdoor air (section 12), n_need = max(0.5, G / (V × 800 ppm)) per hour (section 9: age of air 120 min, CO₂ +800 ppm; G from the people in the room). Second part = share of the space people use with a mean speed of at least 0.05 m/s, the lower limit in section 8; slower air counts as still [~].
- **Dust does not build up.** Main part = removed / (removed + settled): removed = (k V + purifier flow) × mean PM10, settled = deposition during the run made for the conclusion (section 7), both in mg/h. Second part = min(1, 15 / PM2.5) at breathing height (WHO 2021 daily guideline, µg/m³).
- Check: hand calculations in `tests/rating.test.ts`.
