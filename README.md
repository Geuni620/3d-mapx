# 3d-mapx

English · [한국어](docs/readme-ko.md) · [Live Map](https://map.geuni.me)

3d-mapx is a 3D map of the buses and trains of the Seoul Capital Area, and a tool for seeing how planned railways will change a journey. Follow a bus on its route, look beneath a subway interchange, or compare the same trip in 2026, 2030, 2035 and 2040.

Open the live map directly at [map.geuni.me](https://map.geuni.me).

![Seoul’s bus and rail network on both sides of the Han River](docs/transit-motion/wide-day.webp)

| Beneath Dongdaemun History & Culture Park | A weekday morning commute in 2040 |
| --- | --- |
| ![Trains and tunnels on Lines 2, 4 and 5, with Line 2 at a recorded depth of 15.1 metres](docs/transit-motion/overview-night.webp) | ![The map estimates 30 minutes from Sanggye to Samseong via Line 4 and GTX-C in the 2040 scenario](docs/transit-motion/timeline-2040.webp) |

### Signature Scene: Underground Interchange X-Ray

Open **보기** (View), turn on **지하 X-ray**, and select **동대문** (Dongdaemun History & Culture Park) from the bottom dock (**전체 · 동대문 · 종로3가 · 왕십리 · 고속터미널**) to watch the surface street map fade into a subterranean cross-section. **Lines 2 (B2, 15.1 m rail depth), 4 (B3, 22.36 m), and 5 (B5, 30.39 m)** stack at their recorded rail elevations inside translucent 3D tunnel tubes, while timetable-driven and live-corrected 3D trains run through all three levels simultaneously in the same WebGL2 depth buffer.

## Demo

See the map in motion, from buses and trains above ground to the tunnels below a transfer station. You can also replay the Sanggye–Samseong commute across scenarios directly at [https://map.geuni.me/?timeline=play](https://map.geuni.me/?timeline=play).

<details>
<summary>Play the 32-second map walkthrough</summary>

![Recorded app walkthrough showing bus and train movements, a future commute and an underground train](docs/transit-motion/map-walkthrough.webp)

</details>

[Watch the original MP4](https://github.com/Geuni620/x-media/blob/main/2026-12/3d-mapx-viral.mp4)

## Cheat Sheet

The map controls are in Korean. These labels will help you find each view.

| To… | Use these controls |
| --- | --- |
| Follow a bus | Open **보기** (View), turn on **버스 운행**, zoom in and select a bus. Its route and stops appear for the selected direction. |
| Look inside an interchange | Open **보기 → 지하 X-ray**, then pick **동대문** (Dongdaemun History & Culture Park) from the bottom dock (**전체 · 동대문 · 종로3가 · 왕십리 · 고속터미널**) to see the tunnels for Lines 2, 4 and 5. Press **Esc** or close the dock to return to the surface. |
| Compare a commute | Open **소요시간**, select your origin and destination, then switch between 2026, 2030, 2035 and 2040. **계산 근거** explains the estimate for your route. |
| Follow a train & cab view | Click any train to see its 60 fps progress path and remaining stops, then select **열차 따라가기** (or **지하 X-ray 따라가기** underground) for the telemetry HUD and **운전실** (cab) view. |
| Filter lines & search | Use the **노선** (Lines) legend on the left to filter the 24 capital-area lines, or click the search icon (or press **`/`**) to search stations and planned railways. |
| Theme, location & drone mode | Cycle the top theme button between Day (**낮**), Night (**밤**), and Auto (**자동**, Seoul sunrise/sunset), use the location button to jump to nearby stations, or press **`Shift+F`** for drone flight mode (**`Esc`** to exit). |

## How a Frame Is Made

3d-mapx renders vector basemaps, 3D transit corridors, translucent tunnels, moving vehicles, and optional cinematic lighting in a **single shared WebGL2 context and depth buffer**, backed by a separate low-resolution sky canvas when the horizon is visible.

### 1. Single-Context Layer Composition

```text
[Background Canvas]  Three.js WebGPU + TSL procedural sky & clouds (horizon band only)
                     src/components/map-sky.tsx · src/app/cloud-sky.ts
         │
         ▼  Shared WebGL2 Context & Depth Buffer (MapLibre GL Canvas)
┌──────────────────────────────────────────────────────────────────────────────┐
│ 1. MapLibre GL Base   Terrain-free surface tiles, roads, 3D building         │
│    & X-Ray Surface    extrusions; faded over 1.5 s in X-ray mode             │
│                       src/components/seoul-subway-map.tsx                    │
│                       src/features/subway/xray/xray-surface.ts                 │
├──────────────────────────────────────────────────────────────────────────────┤
│ 2. Interleaved        MapboxOverlay({ interleaved: true }) renders 1–8 rail  │
│    deck.gl Layers     paths, station circles & platforms with                │
│                       depthCompare: "less-equal", depthWriteEnabled: false,  │
│                       and underground far-plane clamping                     │
│                       src/features/subway/subway-paths.ts                    │
├──────────────────────────────────────────────────────────────────────────────┤
│ 3. Three.js Custom    Shared WebGLRenderer (autoClear: false, resetState):   │
│    3D Layers          • X-ray tunnel tubes (before trains, depthWrite: off)  │
│                         src/features/subway/xray/tunnel-tube-layer.ts        │
│                       • 3D subway trains (prerender lowers tunnel floor)     │
│                         src/features/subway/subway-train-custom-layer.ts     │
│                       • Scheduled buses (GPU points < z15, 3D fleet ≥ z15)   │
│                         src/features/travel-time/bus-motion-layer.ts         │
│                       • Optional cinematic pass (PBR, PCF shadows, haze, AO) │
│                         src/features/cinematic/cinematic-layer.tsx           │
├──────────────────────────────────────────────────────────────────────────────┤
│ 4. MapLibre Labels    Station & line symbols re-ordered above all custom and │
│                       fill-extrusion layers for pitched-camera readability   │
│                       src/features/subway/station-labels.ts                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

During underground rendering, [`createSubwayTrainCustomLayer`](src/features/subway/subway-train-custom-layer.ts) temporarily lowers MapLibre's `minElevationForCurrentTile` to `MIN_SUBWAY_RAIL_ALTITUDE - 2` in `prerender` (restoring it on `render`) so MapLibre's automatic near/far plane calculation includes deep tunnels without clipping. [`attachTunnelTubeLayer`](src/features/subway/xray/tunnel-tube-layer.ts) places translucent tunnels directly before the train layer with `depthWrite: false` so trains remain crisp inside the tubes.

### 2. Map-Scale Precision (Mercator RTC)

Web Mercator world coordinates sit in `[0, 1]`, where 32-bit floats on the GPU lose centimeter precision at street-level zoom (`z16+`). Every custom 3D layer applies **Relative-to-Center (RTC)** subtraction in Float64 before uploading to the GPU:

- **Subway trains** ([`subway-train-custom-layer.ts`](src/features/subway/subway-train-custom-layer.ts)): anchors a Mercator `origin` in `localToMercator` and stores each car at `(coord.x - origin.x, origin.y - coord.y, coord.z - origin.z)`.
- **Tunnel tubes** ([`tunnel-tube-geometry.ts`](src/features/subway/xray/tunnel-tube-geometry.ts)): builds 16-sided tube vertices in meters relative to `SEOUL_CENTER` and folds `tunnelToMercator` into the projection matrix on the CPU.
- **Bus fleet** ([`bus-motion.ts`](src/features/travel-time/bus-motion.ts), [`bus-motion-layer.ts`](src/features/travel-time/bus-motion-layer.ts)): stores road polylines in meters around `[127, 37.5]`, then applies a second per-viewport camera-center RTC shift at `zoom >= 15` (`localCamera`) to keep detailed bus bodies and destination boards jitter-free.
- **Cinematic lighting** ([`cinematic-layer.tsx`](src/features/cinematic/cinematic-layer.tsx)): re-bases registered Three.js scenes into MapLibre's meter-scale local frame (`getMatrixForModel(center, 0)`) and remaps MapLibre's narrowed `DEPTH_RANGE` into the projection matrix so Three.js shadow maps and AO depth buffers run in standard `[0, 1]` depth.

### 3. Custom GLSL Shaders & Post-Processing

| Effect | Technique | Source |
| --- | --- | --- |
| **X-ray translucent tunnels** | Fresnel rim (`pow(1 - abs(dot(N, V)), 2)`), screen-space derivative `fwidth` anti-aliased 12 m ring seams, 8 m portal fade, 600–1250 m distance fade, and order-independent `CustomBlending` (RGB screen + alpha union coverage) without per-frame triangle sorting. | [`tunnel-tube-layer.ts`](src/features/subway/xray/tunnel-tube-layer.ts) |
| **Contact shadows (SSAO)** | Half-resolution `DepthTexture` pass of solid models (`MeshDepthMaterial`), view-space normal reconstruction via `cross(dFdx(p), dFdy(p))`, 12 golden-angle spiral taps (`1.65 m` radius), composited with `gl_FragDepth = z` onto the shared depth buffer. | [`contact-shadows.ts`](src/features/cinematic/contact-shadows.ts) |
| **Height-based ground haze** | Single `InstancedMesh` drawing 9 exponential depth slices (`85 m × 1.5^k`), attenuating mist by world altitude (`exp(-y / 85)`) and Beer–Lambert optical depth against the shared MapLibre + Three.js depth buffer. | [`ground-haze.ts`](src/features/cinematic/ground-haze.ts) |
| **GPU bus point interpolation** | Packs all bus road vertices `(x, y, cumulativeMeters)` into a `FloatType` `DataTexture`; at `zoom < 15`, a single `Points` vertex shader runs a `texelFetch` binary search per scheduled departure slot with zero per-frame CPU vertex uploads. | [`bus-motion-layer.ts`](src/features/travel-time/bus-motion-layer.ts) |
| **Procedural sky & clouds** | Separate `WebGPURenderer` + Three.js TSL `SkyMesh` with `mx_fractal_noise_float` drifting clouds, synced via `camera.setViewOffset` to only the visible horizon band (`scale ≤ 0.75`) and paused when the horizon is off-screen. | [`cloud-sky.ts`](src/app/cloud-sky.ts) |

### 4. Performance, Assets & Data Rigor

- **Zoom-band lazy loading**: [`seoul-subway-map.tsx`](src/components/seoul-subway-map.tsx) quantizes React zoom updates to discrete visual thresholds (`10.75, 12.4, 13, 14.3, 14.5, 15.9, 16.65, 17`) and code-splits heavy subsystems directly via `React.lazy` (`Volumes`, `BusVehicles`, `RegionalTrains`, `MapTrains`, `TravelRoute`, `CinematicLayer`, `DroneMode`, etc.), with nested `React.lazy` boundaries for `XrayOverview` / `XrayInspection` (in [`map-trains.tsx`](src/components/map-trains.tsx)) and `TunnelTubes` (in [`xray-overview.tsx`](src/features/subway/xray/xray-overview.tsx) and [`xray-inspection.tsx`](src/features/subway/xray/xray-inspection.tsx)), plus conditional dynamic `import()` for `cloud-sky` in [`map-sky.tsx`](src/components/map-sky.tsx) only when the horizon is visible. 3D rolling stock and tunnels activate only at `zoom >= 15.9` (`DETAIL_START`), 3D buses at `zoom >= 15`, and station volumes at `zoom >= 14.3`.
- **Frustum, bounds & distance culling**: tunnel geometry is indexed into 480 m batches, lazily meshed on first view, and culled each frame by `Frustum.intersectsBox` and `1250 m` eye distance; trains use padded viewport bounds with 60 fps active / 1 fps idle repaint scheduling; buses cache per-viewport route schedules and cull each vehicle with `Frustum.intersectsSphere`.
- **GPU instancing & pooling**: Lines 1–8 GLB rolling stock (cabs, trailers, bogies, door indicator lamps) render via dynamic `InstancedMesh` batches ([`subway-rolling-stock.ts`](src/features/subway/subway-rolling-stock.ts)), Line 2 cars reuse a cloned `Group` pool, detailed 3D buses batch per body type via `InstancedMesh` ([`bus-model.ts`](src/features/travel-time/bus-model.ts)), and ground haze draws 9 slices in one instanced call.
- **Data rigor & provenance**: official rail depths, published timetables, and dated 2026 field photos are strictly separated from visual approximations (such as the 3.4 m-radius tunnel tube cross-section or bus speed estimates) and tracked per dataset with original licenses in [`docs/data-sources.md`](docs/data-sources.md) and [`docs/station-coverage-2026.md`](docs/station-coverage-2026.md).

## About Data

The map covers **24 rail lines and 800 station entries**, counting interchanges once per line. Rail movements use published timetables, with optional live station-level corrections on Line 2. Bus routes and stops come from Seoul and Gyeonggi public records. Moving bus positions are estimated from service intervals and average speeds. Streets and tracks use OpenStreetMap geometry. Future travel times depend on which planned lines open in each scenario.

Additional project and dataset documentation (all in Korean):

- [Data catalogue](docs/data-sources.md) — provider, edition, processing steps, terms of use and known gaps per dataset
- [Station coverage](docs/station-coverage-2026.md) — available 2026 field photos, official guides and platform records
- [Travel-time model](docs/travel-time-model.md) — yearly calculation formulas, planned-line opening criteria and limits
- [Rendering architecture](docs/rendering-architecture.md) — single-context frame composition, RTC precision and performance design
- [Station facilities](docs/station-facilities.md) — how stations, platforms, exits and 2026 field photos are modeled
- [Train & bus operations](docs/train-operations.md) — timetable replay, Line 2 live corrections and bus estimation boundaries
- [Project vision](VISION.md) — product direction, screen principles and roadmap

## How to Build

**Stack & browser**: React 19 · TypeScript · Vite · MapLibre GL · deck.gl · Three.js — WebGL2 required; WebGPU optional for the procedural cloud sky with automatic fallback.

Use Node.js 24 and pnpm 11.9.0. Because pnpm 11 blocks unapproved dependency build scripts (`strict-dep-builds`) by default, install with `pnpm_config_strict_dep_builds=false` and start the development server:

```sh
pnpm_config_strict_dep_builds=false pnpm install
pnpm dev
```

Open the local address printed in the terminal. Append `/?timeline=play` to replay the Sanggye–Samseong commute across the scenarios, or open [https://map.geuni.me/?timeline=play](https://map.geuni.me/?timeline=play) directly.

The base map and timetable replay work without any keys. Optional environment variables are listed in [`.env.example`](.env.example):

- `SEOUL_SUBWAY_API_KEY`: server-only [Seoul Open Data API key](docs/train-operations.md#2호선-실시간-위치-연동) for optional live position corrections on Line 2.
- `VITE_GA_MEASUREMENT_ID`: optional Google Analytics 4 measurement ID injected during production builds.

### Checks, Storybook & Production Build

```sh
pnpm exec tsc -b   # TypeScript type check
pnpm lint          # Oxlint (--deny-warnings)
pnpm knip          # Unused files, dependencies & exports
pnpm test          # Vitest unit tests
pnpm storybook     # Component explorer on port 6006
pnpm build         # Production bundle in dist/
pnpm preview       # Preview the production bundle locally
```

### Deployment

Production is hosted on **Vercel** (`icn1`, configured in [`vercel.json`](vercel.json)) alongside the [`/api/subway/position`](api/subway/position.ts) serverless proxy for Line 2 live data. Pushes to `main` are verified and deployed automatically via GitHub Actions ([`deploy.yml`](.github/workflows/deploy.yml)).

## License

You are welcome to fork 3d-mapx and use its code to build your own maps, analyses or commercial services. The project's original application code and data processing scripts are available under the [MIT License](LICENSE). Include the copyright and license notices when you distribute copies or substantial portions of the code.

To build with the data, start with the [data catalogue](docs/data-sources.md). For example, you can reuse the [Line 2 station and track data](src/features/subway/data/osm-subway-line-2.json) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (© OpenStreetMap contributors). The adapted train exteriors use [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Public agency datasets, station photos, photo-derived textures, other media and third-party libraries each retain their own terms.

[Train model credits](public/rolling-stock/credits.txt) · [Station photo credits](public/station-photos-2026/credits.txt) · [Station texture credits](public/station-surfaces-2026/credits.txt)
