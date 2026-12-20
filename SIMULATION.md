# Vehicle simulation

All five cars run the same **240 Hz** simulation. Each wheel spins and moves vertically on its own suspension. Tire and aerodynamic forces determine how the car accelerates, turns and slides.

**Driving aids status** — Phase 1 added keyboard brake response and ABS. Phase 2 added traction control, steering assist, cornering brake assist and stability control. All five are available under [Driving aids](#driving-aids). [Next steps](#next-steps) tracks the remaining work.

## Inspect a lap

Press **V** while driving or choose **Simulation overlay** in the pause menu. The panel replaces live timing in either camera and remembers the selection for the tab. Press **F** or click **Hold** to inspect a snapshot while the race continues. Press **F** again to return to live readings.

The columns show front left, front right, rear left and rear right from the driver’s seat. The panel samples the latest completed physics tick 15 times per second.

| Reading | Interpretation |
| --- | --- |
| Grip used | The dot shows the force on the car in tire coordinates. Up is forward and right is toward the tire’s right side. The rim marks the current friction limit. Amber marks over 94% used or an ABS intervention. |
| Load | Vertical force in newtons. **AIR** means the tire carries no load and transmits no drive, braking or cornering force. |
| Slip and angle | Positive slip indicates wheelspin. A locked tire sliding forward reads −100%. **LOCK** flags near-lock under braking. Angle measures sideways motion relative to the tire in degrees. |
| Forward and side | Signed contact forces in newtons. A hard stop moves the dots downward and leaves less grip for steering. |
| Brake | Magnitude of the torque applied by each caliper in N·m. The footer shows requested brake pressure. **ABS** identifies a wheel whose brake torque is being limited. |
| TC cut | Percentage of drive torque cut requested by traction control. If stability control also requests a cut, the larger request wins. |
| Brake trim | Percentage removed from the driver's brake request for cornering, before brake bias, stability control and ABS. |
| Steer trim | Percentage removed from the steering request after input smoothing. At high speed, holding a steering key can give a smaller front wheel angle. |
| ESC | **FL** or **FR** identifies the front brake selected to counter a slide. A dash means no significant correction in this sample. |
| Travel | Suspension displacement from static ride height in millimetres. Positive means compression and negative means extension. |
| Downforce and drag | The bar divides vertical aerodynamic load between the front wing, floor and rear wing. Drag is the magnitude of the opposing force along the car. Both readings are in newtons. |
| Front % and DRS | Front % is the fraction of total downforce carried at the front axle. DRS shows flap travel from closed to 100% open. |
| Yaw, pitch and roll | Positive yaw rate turns left. Positive pitch raises the nose. Positive roll raises the right side. |

Try a steady left turn and watch the right tires gain load. Repeat with the brakes applied, then release them. To see uneven braking rotate the car, put two wheels on grass and brake with the steering centered. The car should turn toward the tarmac. Compare ABS Off and Medium at the same pedal settings.

## What happens each tick

1. [Game](src/core/Game.ts) samples controls, grip and road height under each hub, including kerb bevels and the two levels of the Suzuka crossover. [DrivingAids](src/core/DrivingAids.ts) uses the current input and the previous tick’s wheel slip and yaw to adjust steering, brake demand and available drive torque.
2. [Drivetrain](src/core/Drivetrain.ts) integrates crank RPM from engine torque, drag and clutch load. The automatic clutch lets the engine rev in neutral on the grid. Eight forward gears, reverse and the final drive feed an open differential. Both rear wheels receive equal torque and their average speed feeds back to the clutch. A torque cut reduces engine load and limits positive clutch torque so a high-rev launch still responds to traction control.
3. [Aerodynamics](src/core/Aerodynamics.ts) uses airspeed, sideslip, body roll, floor clearance and flap position to calculate drag, side force, yaw moment and the front and rear aerodynamic loads.
4. [Suspension](src/core/Suspension.ts) integrates body height, pitch, roll and four wheel heights. Springs, dampers, travel stops and tire deflection determine how each corner responds to downforce, road height and the previous tick’s acceleration.
5. [WheelDynamics](src/core/WheelDynamics.ts) computes the velocity at each contact from chassis motion, yaw and steering. ABS can limit each caliper after cornering and stability adjustments. The solver couples brake torque and wheel rotation with lateral grip from slip angle. The combined force stays within `friction × normal load × sliding grip`. A sliding tire resists motion at its contact patch.
6. [FormulaDynamics](src/core/FormulaDynamics.ts) integrates chassis velocity and yaw from those forces and their moments about the center of mass. [RaceCar](src/scene/Car.ts) moves the chassis, uprights, suspension links and half-shafts from the same state. The HUD, both cameras and [audio](AUDIO.md) follow the simulation.

## Aerodynamics and DRS

The wings and floor produce downforce proportional to forward speed squared at a fixed attitude. At 94 m/s with the flap closed and the floor at its optimum clearance, they produce about **10 kN** of downforce with **47%** on the front axle. Drag opposes travel in either direction. A sideways slide reduces downforce and creates a side force behind the center of mass.

The suspension feeds the next tick’s floor clearances back into the airflow model. At rest the front and rear gaps are 60 and 80 mm. The floor works best near 34 and 54 mm. Raising it too far, closing the inlet or rolling the body reduces suction. Pitch also changes the front and rear load split.

**Hold Shift, X / □ or Switch Y** when the HUD shows **ARMED**. DRS becomes available on track at 56.5 m/s (203 km/h) and disarms at 53.5 m/s (193 km/h). There are no designated zones. The rear flap takes about 180 ms to open and 100 ms to close. Release the control, brake or leave the track to close it. Holding the control opens it again when eligible.

At full opening, the rear wing loses 40% of its own downforce and the car’s drag area drops by 0.13 m². This shifts the balance forward. Try it on a straight, then close it before turning in to recover rear grip. The HUD, audio cue, [rear wing](src/scene/RearWing.ts) and overlay all use the simulation state.

## Pedals and lockup

Open **Settings** on the main menu or briefing, or **Control settings** while paused. Use **Live input** to check pedal travel and steering. Preferences persist in the browser.

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Accelerate | W or ↑ | RT / R2 |
| Brake | Space | LT / L2 |
| Steer | A / D or ← / → | Left stick |
| Stop, then reverse | Hold S or ↓ | Hold B / ○ and squeeze RT / R2 |

Keyboard throttle reaches full travel in **300 ms** by default. Analog triggers supply independent values from 0 to 100%. The direct Switch Pro connection reports ZR and ZL as either 0% or 100%. The default steering dead zone is **10%**. Disconnecting the controller pauses the lap.

### Driving aids

Choose **Settings → Driving aids** from the main menu or briefing, or **Control settings → Driving aids** while paused. Each aid has Off, Low, Medium and High settings and works with both devices. Changing individual values shows **Custom** unless they match a preset. The brake curve and timings affect the keyboard only, including braking into reverse.

| Preset | ABS | Cornering brake | Traction | Steering | Stability | Keyboard brake | Apply / release |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Simulation | Off | Off | Off | Off | Off | Linear | 600 / 0 ms |
| Sport | Low | Off | Low | Off | Off | Progressive | 300 / 75 ms |
| Balanced (default) | Medium | Low | Medium | Low | Off | Progressive | 350 / 150 ms |
| Beginner | High | High | High | Medium | Medium | Progressive | 500 / 200 ms |

Saved Phase 1 presets pick up the corresponding aid levels. Custom Phase 1 brake settings keep the four new aids off. Presets leave device selection, throttle timing and stick dead zone unchanged. Standalone physics calls default to Off for each omitted aid.

**ABS**, **TC** and **ESC** light up briefly in either camera during intervention. The overlay samples individual ticks, so the HUD can still show a recent intervention after its reading returns to zero. The finish screen shows the levels used on the lap and on the personal best, including changes made while paused. Each circuit still has one best time across presets. Older records show only the information saved at the time.

#### Cornering, acceleration and stability

- **Cornering brake assist** eases pedal demand as steering increases. It fades in from 4 to 18 m/s and leaves straight stops unchanged. At large steering inputs it can reduce demand by up to 23%, 44% or 65% on Low, Medium or High. This leaves more grip for turning and can lengthen the stop. ABS operates independently.
- **Traction control (TC)** watches both driven tires and responds to the greater excess tread speed. It tolerates about 17%, 11% or 5% slip, with an 8 m/s minimum reference speed for launches. Torque returns progressively as the tires regain grip. With one wheel on grass, the open differential also limits torque at the tire on tarmac. Less wheelspin can mean slower acceleration on that surface.
- **Steering assist** softens keyboard turn-in at speed while keeping the usual centering and countersteering rates. Both devices get a speed-dependent reduction in large commands from 12 to 52 m/s. At 52 m/s and above, full input is reduced by about 15%, 29% or 42%. Small stick corrections receive a smaller adjustment.
- **Stability control (ESC)** looks for rear slip in the same direction as yaw above 6 m/s going forward. It trims power and requests braking on the outside front wheel. In a left turn, the front right brake creates a clockwise moment. Correction fades as the rear comes back into line. A severe slide can still overwhelm the available grip.

#### Keyboard response and ABS

**Apply** sets the time to full travel. Progressive reaches 40%, 70% and 90% pressure at 20%, 40% and 70% of that time. **Release** sets the time from full travel to zero. A partial tap releases sooner. Press again during release to resume from the remaining travel. **Live input** shows pedal demand before cornering brake assist and ABS.

Full pedal pressure requests **13,500 N·m** of total brake capacity, split **56% front / 44% rear**. If the brakes overcome the torque available at the tire contact, the wheel can stop while the car slides. Locked fronts reduce steering authority. Ease off to restore rolling grip. As speed drops, downforce falls, so the same brake pressure can lock a wheel later in a stop.

Above 10% longitudinal slip, the tire progressively loses up to 14% of its grip at full lock or heavy wheelspin. This effect fades out between 3 and 1 m/s. At each tick ABS limits each caliper using tread speed, vertical load, surface friction, lateral motion and drive torque. Low, Medium and High aim for 16%, 8% and 4% braking slip respectively. Below 2 m/s at the wheel, ABS lets the brakes stop and hold the car.

## Tuning and checks

- [Powertrains](src/core/Powertrains.ts) holds per-car torque, gear ratios, idle, redline and shift timing. Brake bias, yaw inertia and the default 800 kg mass live in `FormulaDynamics`. The models supply hub offsets and tire radii.
- The suspension uses a 45% static front load, a 0.25 m center of gravity height and four 20 kg wheel assemblies. The tire curves, spring rates and aerodynamic coefficients are game tuning values shared across all five cars. The model assumes still air and a single car. The model assumes small pitch and roll angles and does not simulate rollovers or chassis impacts with the road.
- Run `bun test` and `bun run build`. [Handling tests](tests/handling.test.ts) cover split grip, understeer, oversteer, suspension travel and frame-rate independence. [Aero tests](tests/aerodynamics.test.ts) check force scaling, ground effect, DRS and suspension feedback. With `bun run dev` running, open `/tests/wheel-animation.html` to check all five cars.
- With all aids off, the default standalone car reached 100, 200 and 300 km/h from idle in 2.49, 5.53 and 14.08 seconds with the flap closed. Holding DRS from launch reduced the 0–300 km/h run to 12.72 seconds. Instant full braking from exactly 100 km/h with rolling wheels and an unloaded engine took 19.68 m with ABS off and 17.39 m with Medium ABS. See the [original drivetrain benchmarks](DRIVETRAIN_PLAN.md) for comparison.
- [Braking tests](tests/braking.test.ts) accelerate the default car through 200 km/h on level tarmac, then hold Space with the Balanced keyboard curve and timing. It stopped in 62.56 m with Medium ABS and 69.67 m with ABS off. The tests also check steering under braking, mixed grip, reverse, lock recovery and render-rate independence.
- [Driving aid tests](tests/driving-aids.test.ts) compare each aid with the others off. With one rear tire at 42% grip, Medium TC reduced peak wheelspin from 32.60 to 2.03 m/s during the first second of full throttle from idle. Speed after one second fell from 4.86 to 4.55 m/s. In a separate turn with both rear tires at 65% grip, Medium ESC reduced peak yaw rate from 2.09 to 0.85 rad/s. The suite also checks all five powertrains, preset migration and combined interventions at 30, 60, 120 and 144 FPS.

## Next steps

- [ ] Verify a physical 8BitDo in Switch mode. Give digital ZR and ZL the adjustable keyboard pressure ramps while keeping analog triggers proportional.
- [ ] Compare an optional limited-slip differential with the open differential on a corner exit with one rear wheel on grass. Measure both rear wheel speeds and exit speed.
- [x] Compare optional per-wheel ABS against unassisted braking.
- [x] Compare traction control with unassisted launches on tarmac and mixed grip.
- [x] Check steering, cornering brake assist and stability control separately and together.
- [ ] Track brake temperature across repeated stops and measure fade.
- [ ] Phase 3 race assistance proposals include a racing line, braking indicators, automatic DRS and optional automatic braking.

Repeat launch, stopping and cornering checks at 30, 60, 120 and 144 render frames per second after each change. Target less than 1% variation across frame rates.
