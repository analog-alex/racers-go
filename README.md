# Racers, Go!

**Racers, Go!** is a browser-based driving game built with TypeScript, Three.js, and Vite. Choose your F1 machine, pick a high-speed formula circuit, then chase a clean, faster lap.

## Play

The garage includes three selectable cars:

- **Retro Force** — a modern single-seater tuned for precision.
- **E-Modern** — a black-and-yellow retro-modern Grand Prix car.
- **Tesla Model Y** — a silver crossover with road tyres and gentler acceleration.

The game currently includes two circuits:

- **Silverstone** — a 5.9 km formula circuit with high-speed steering, braking, aero load, and live-style telemetry.
- **Suzuka GP** — a 5.8 km technical formula circuit with Esses, Spoon, 130R, and a flowing figure-eight rhythm.

Each stage has split gates, progress tracking, a minimap, a countdown, failure recovery, and a finish screen with elapsed time, personal best, and delta comparison. Best times are stored locally in the browser for each circuit.

## Controls

| Action | Both circuits |
| --- | --- |
| Accelerate | `W` / `↑` |
| Steer | `A` / `←`, `D` / `→` |
| Brake | `Space` |
| Reset stage | `R` |
| Pause / resume | `Esc` |

## Local development

This project uses Bun and requires a current Node-compatible development environment.

```sh
bun install --frozen-lockfile
bun run dev
```

Open the local Vite URL printed in the terminal. The production build can be checked with:

```sh
bun run build
bun run preview
```

## Project structure

```text
src/
├── core/       # game loop, input, circuit definitions, vehicle dynamics
├── scene/      # Three.js stages, cars, materials, and scenery
└── ui/         # HUD and timing/result interfaces
public/models/  # three authored vehicles with independent wheels
public/images/  # in-game captures used on the menu and track cards
tools/          # Blender source for the three vehicle models
```

All three cars use FormulaDynamics, with separate road-car tuning for the Model Y. `Stage` owns each sampled route, road surface, checkpoints, minimap geometry, and procedural scenery. The UI is regular HTML/CSS layered above the Three.js canvas, with live GLB-backed car previews in the garage.

## Vehicle and circuit art

The three GLBs are ready to use. To rebuild them after editing the meshes in
`tools/build_cars.py`, run this command from the project root on macOS.

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 --python tools/build_cars.py
bun test
```

The exporter uses metres with +Y up, −Z forward and tyre contact at Y = 0.
Each car has a chassis and four wheel nodes with radius metadata. The renderer
steers the front axles, spins the tyres and applies suspension motion to the body.
The existing car IDs and filenames are retained for saved URLs.

`Stage.ts` defines the sampled paths, kerbs, crossover and driving boundaries.
`Venue.ts` builds trackside scenery in spatial batches. `Light.ts` creates the
sky and reflection maps. Both tracks are stylized interpretations of the venues.
Their menu distances refer to the real circuits, not measured in-game lengths.

## CI and deployment

Pull requests run the workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml), which installs the frozen Bun lockfile and runs the production build.

Pushes to `master` run [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml), build the Vite app, upload `dist/` as a Pages artifact, and deploy it through GitHub Pages. The Vite configuration uses a relative base path so the game works from a repository Pages URL.

## License

No license has been selected for this project yet.
