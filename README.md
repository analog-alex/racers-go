# Racers, Go!

**Racers, Go!** is a browser-based driving game built with TypeScript, Three.js, and Vite. Choose your F1 machine, pick a high-speed formula circuit, then chase a clean, faster lap.

## Play

Choose from five single-seaters.

- **Retro Force** — a modern single-seater tuned for precision.
- **E-Modern** — a black-and-yellow retro-modern Grand Prix car.
- **Rosso Corsa** — a scarlet Italian-style racer with yellow stripes over the nose and sidepods.
- **Silver Arc** — a satin gray racer with mint pinstripes and gunmetal wheels.
- **Blue Shift** — a dark navy racer with cobalt stripes and silver wheels.

The game currently includes two circuits:

- **Silverstone** — a 5.9 km formula circuit with high-speed steering, braking, aero load, and live-style telemetry.
- **Suzuka GP** — a 5.8 km technical formula circuit with Esses, Spoon, 130R, and a flowing figure-eight rhythm.

Each stage has split gates, progress tracking, a minimap, a countdown, failure recovery, and a finish screen with elapsed time, personal best, and delta comparison. Best times are stored locally in the browser for each circuit.

## Controls

Open **Settings** from the main menu or briefing, or **Control settings** while paused. Choose Keyboard or Controller and test the pedals and steering under **Live input**. Changes apply immediately and are saved in this browser.

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Accelerate | `W` / `↑` | RT / R2 |
| Steer | `A` / `←`, `D` / `→` | Left stick |
| Brake in either direction | `Space` | LT / L2 |
| Brake to a stop, then reverse | `S` / `↓` | Hold B / ○ and squeeze RT / R2 |
| Look left | Hold `Q` | Hold LB / L1 (Switch L) |
| Look right | Hold `E` | Hold RB / R1 (Switch R) |
| Look behind | Hold `Q` + `E` | Hold both bumpers |
| Open DRS when armed | Hold `Shift` | Hold X / □ (Switch Y) |
| Switch chase / T-cam | `C` | Y / △ |
| Pause / resume | `Esc` | Menu / Options |
| Navigate menus | Tab, Enter | D-pad, A / × |

Keyboard throttle builds over 300 ms. Open **Settings → Driving aids** to choose Simulation, Sport, Balanced or Beginner. **Balanced** gives Space a progressive 350 ms press and a 150 ms release. Tap to trim speed, hold for a hard stop, then lift before turning in. **Simulation** turns all five aids off and restores the original linear 600 ms press and instant release.

Each aid has Off, Low, Medium and High settings. **ABS** helps prevent wheel lock, **TC** reduces rear wheelspin and **ESC** helps catch slides. Their indicators light up during intervention. Cornering brake assist eases braking as you turn in. Steering assist softens keyboard turn-in and limits large steering inputs at speed. The finish screen compares the aid levels used on your lap with the circuit record. See [Driving aids](SIMULATION.md#driving-aids) for preset values and tuning.

Analog controller triggers apply independent pressure. The default 10% steering dead zone can be adjusted to prevent drift. Focus the game and press a controller button to let the browser detect it. Disconnecting during a lap pauses the game so you can reconnect or switch to keyboard. The `R` restart and `M` mute shortcuts remain available in either mode.

**Switch Pro and 8BitDo in Switch mode** — If the gamepad is missing in a browser with WebHID, open **Settings → Controller → Connect Switch Pro** on localhost or HTTPS. Select **Pro Controller**, move the left stick and check the live meters. The game reads input only and can reconnect to the approved pad when you restart a lap in the same tab. Choose **Disconnect Switch Pro** or **Keyboard** to close the direct connection.

Use ZR for throttle, ZL for braking, A + ZR for reverse, X for the camera, + for pause and B to select. The direct Switch connection reports ZL and ZR as on/off buttons.

T-cam is the default view in a new tab. Press **C** on the grid, during a lap or while paused to switch views. The briefing also has a camera button. Each car has a left-offset T-cam with working mirrors and steering-wheel telemetry. The camera follows the chassis while the helmet reacts to steering, acceleration, braking and surface vibration. The selection lasts for the browser tab, including restarts.

## Driving physics

The engine drives the rear wheels through an automatic clutch, eight-speed gearbox and open differential. Each tire can grip, slip or lock independently. Hard braking can lock the fronts and reduce steering authority. Release the brake to let them roll again. The yellow sidewall marks follow each wheel, so they stop blurring when that wheel locks.

Each tire shares its grip between acceleration, braking and cornering. Uneven grip can rotate the car under braking. Independent springs and dampers respond to load transfer, kerbs and changes in elevation.

The front wing, rear wing and floor press the car into the road as speed increases. Ride height and body roll change how much grip the floor provides. When DRS is **ARMED** above 203 km/h, hold **E** or the right shoulder button to reduce drag and rear downforce. Release it before turning in. Braking or leaving the track closes the flap.

Press **V** during a lap or choose **Simulation overlay** while paused to inspect the four tire forces, slip, load, brake torque, suspension travel, drag and aerodynamic balance. **F** holds or releases the readings while driving. See [SIMULATION.md](SIMULATION.md) for the force circles, the 240 Hz physics loop and verification.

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
public/models/  # five vehicles with independent wheels, cockpit and glove models
public/images/  # in-game captures used on the menu and track cards
tools/          # Blender source for the vehicle models
```

Each car has its own [bodywork](artwork/README.md#chassis-references) and powertrain settings. The five cars share the same driving simulation. `Stage` owns each sampled route, road surface, checkpoints, minimap geometry, and procedural scenery. The UI is regular HTML/CSS layered above the Three.js canvas, with live GLB-backed car previews in the garage.

## Vehicle and circuit art

The car GLBs are ready to use. To rebuild them after editing the meshes in
`tools/build_cars.py`, run this command from the project root on macOS.

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 --python tools/build_cars.py
bun test
```

Each car embeds its garage emblem from `public/images/teams/` and three sponsor
marks from `tools/sponsors/`. The `graphics` table in the exporter assigns the
nose emblem, sidepod sponsor, DRS flap sponsor and smaller partner shared by
the nose and engine cover. Rebuild the GLBs after changing the artwork.

The T-cam view uses one Baku glove model mirrored across the yoke. To rebuild
the glove from the project root, run the following in a fresh Baku session.

```sh
mkdir -p work
ba --session racers-glove script --root "$PWD" --params "{\"root\":\"$PWD\"}" tools/build_glove.js
ba --session racers-glove session.shutdown
```

This writes `public/models/glove.glb`, a Blender study in `work/glove.blend`
and a preview in `work/glove-study.png`. The glove uses the yoke's local
coordinates. Keep the four finger positions aligned with the grips in
`SteeringWheel.ts`. The cuff exports straight. `Glove.ts` bends it toward
the elbow at runtime and adds the fabric texture and car number.

To rebuild the halo, cockpit surround and helmet, run the following in a fresh Baku session.

```sh
mkdir -p work
ba --session racers-tcam script --root "$PWD" --params "{\"root\":\"$PWD\"}" tools/build_tcam.js
ba --session racers-tcam session.shutdown
```

This exports `public/models/tcam.glb` and saves a Blender study and preview in
`work/`. The `Halo` mesh is in chassis coordinates. The `Helmet` mesh has a
local pivot for independent movement. `src/scene/TCam.ts` controls the camera
mount, helmet motion and team graphics. `src/scene/Livery.ts` defines each team's colours.

The car exporter uses metres with +Y up, −Z forward and tyre contact at Y = 0.
Each car has a chassis, a separate exterior cockpit and four wheel nodes with radius metadata. The renderer
steers the front axles, spins the tyres and applies suspension motion to the body.
Unknown car IDs in saved URLs default to Retro Force.

`Stage.ts` defines the sampled paths, kerbs, crossover and driving boundaries.
`Venue.ts` builds trackside scenery in spatial batches. `Light.ts` creates the
sky and reflection maps. Both tracks are stylized interpretations of the venues.
Their menu distances refer to the real circuits, not measured in-game lengths.

## CI and deployment

Pull requests run the workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml), which installs the frozen Bun lockfile and runs the production build.

Pushes to `master` run [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml), build the Vite app, upload `dist/` as a Pages artifact, and deploy it through GitHub Pages. The Vite configuration uses a relative base path so the game works from a repository Pages URL.

## License

No license has been selected for this project yet.
