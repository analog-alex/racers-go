# Vehicle simulation

All five cars run the same **240 Hz** simulation. Each wheel spins and moves vertically on its own suspension. Tire and aerodynamic forces determine how the car accelerates, turns and slides.

## Inspect a lap

Press **V** while driving or choose **Simulation overlay** in the pause menu. The panel replaces live timing in either camera and remembers the selection for the tab. Press **F** or click **Hold** to inspect a snapshot while the race continues. Press **F** again to return to live readings.

The columns show front left, front right, rear left and rear right from the driver’s seat. The panel samples the latest completed physics tick 15 times per second.

| Reading | Interpretation |
| --- | --- |
| Grip used | The dot shows the force on the car in tire coordinates. Up is forward and right is toward the tire’s right side. The rim marks the friction limit. Amber means over 94% used. |
| Load | Vertical force in newtons. **AIR** means the tire carries no load and transmits no drive, braking or cornering force. |
| Slip and angle | Positive slip indicates wheelspin. A locked tire sliding forward reads −100%. **LOCK** flags near-lock under braking. Angle measures sideways motion relative to the tire in degrees. |
| Forward and side | Signed contact forces in newtons. A hard stop moves the dots downward and leaves less grip for steering. |
| Brake | Magnitude of the torque applied by each caliper in N·m. The footer shows requested brake pressure. |
| Travel | Suspension displacement from static ride height in millimetres. Positive means compression and negative means extension. |
| Downforce and drag | The bar divides vertical aerodynamic load between the front wing, floor and rear wing. Drag is the magnitude of the opposing force along the car. Both readings are in newtons. |
| Front % and DRS | Front % is the fraction of total downforce carried at the front axle. DRS shows flap travel from closed to 100% open. |
| Yaw, pitch and roll | Positive yaw rate turns left. Positive pitch raises the nose. Positive roll raises the right side. |

Try a steady left turn and watch the right tires gain load. Repeat with the brakes applied, then release them. To see uneven braking rotate the car, put two wheels on grass and brake with the steering centered. The car should turn toward the tarmac.

## What happens each tick

1. [Game](src/core/Game.ts) samples grip and road height under each hub, including kerb bevels and the two levels of the Suzuka crossover.
2. [Drivetrain](src/core/Drivetrain.ts) integrates crank RPM from engine torque, drag and clutch load. The automatic clutch lets the engine rev in neutral on the grid. Eight forward gears, reverse and the final drive feed an open differential. Both rear wheels receive equal torque and their average speed feeds back to the clutch.
3. [Aerodynamics](src/core/Aerodynamics.ts) uses airspeed, sideslip, body roll, floor clearance and flap position to calculate drag, side force, yaw moment and the front and rear aerodynamic loads.
4. [Suspension](src/core/Suspension.ts) integrates body height, pitch, roll and four wheel heights. Springs, dampers, travel stops and tire deflection determine how each corner responds to downforce, road height and the previous tick’s acceleration.
5. [WheelDynamics](src/core/WheelDynamics.ts) computes the velocity at each contact from chassis motion, yaw and steering. The solver couples brake torque and wheel rotation with lateral grip from slip angle. The combined force stays within `friction × normal load`. A sliding tire resists motion at its contact patch.
6. [FormulaDynamics](src/core/FormulaDynamics.ts) integrates chassis velocity and yaw from those forces and their moments about the center of mass. [RaceCar](src/scene/Car.ts) moves the chassis, uprights, suspension links and half-shafts from the same state. The HUD, both cameras and [audio](AUDIO.md) follow the simulation.

## Aerodynamics and DRS

The wings and floor produce downforce proportional to forward speed squared at a fixed attitude. At 94 m/s with the flap closed and the floor at its optimum clearance, they produce about **10 kN** of downforce with **47%** on the front axle. Drag opposes travel in either direction. A sideways slide reduces downforce and creates a side force behind the center of mass.

The suspension feeds the next tick’s floor clearances back into the airflow model. At rest the front and rear gaps are 60 and 80 mm. The floor works best near 34 and 54 mm. Raising it too far, closing the inlet or rolling the body reduces suction. Pitch also changes the front and rear load split.

**Hold E, RB / R1 or Switch R** when the HUD shows **ARMED**. DRS becomes available on track at 56.5 m/s (203 km/h) and disarms at 53.5 m/s (193 km/h). There are no designated zones. The rear flap takes about 180 ms to open and 100 ms to close. Release the control, brake or leave the track to close it. Holding the control opens it again when eligible.

At full opening, the rear wing loses 40% of its own downforce and the car’s drag area drops by 0.13 m². This shifts the balance forward. Try it on a straight, then close it before turning in to recover rear grip. The HUD, audio cue, [rear wing](src/scene/RearWing.ts) and overlay all use the simulation state.

## Pedals and lockup

Open **Settings** on the main menu or briefing, or **Control settings** while paused. Use **Live input** to check pedal travel and steering. Preferences persist in the browser.

| Action | Keyboard | Standard controller |
| --- | --- | --- |
| Accelerate | W or ↑ | RT / R2 |
| Brake | Space | LT / L2 |
| Steer | A / D or ← / → | Left stick |
| Stop, then reverse | Hold S or ↓ | Hold B / ○ and squeeze RT / R2 |

Keyboard throttle reaches full travel in **300 ms** and braking in **600 ms** by default. Both times are adjustable. Analog triggers supply independent values from 0 to 100%. The direct Switch Pro connection reports ZR and ZL as either 0% or 100%. The default steering dead zone is **10%**. Disconnecting the controller pauses the lap.

Full pedal pressure requests **13,500 N·m** of total brake capacity, split **56% front / 44% rear**. If the brakes overcome the torque available at the tire contact, the wheel can stop while the car slides. Locked fronts reduce steering authority. Ease off to restore rolling grip. As speed drops, downforce falls, so the same brake pressure can lock a wheel later in a stop.

## Tuning and checks

- [Powertrains](src/core/Powertrains.ts) holds per-car torque, gear ratios, idle, redline and shift timing. Brake bias, yaw inertia and the default 800 kg mass live in `FormulaDynamics`. The models supply hub offsets and tire radii.
- The suspension uses a 45% static front load, a 0.25 m center of gravity height and four 20 kg wheel assemblies. The tire curves, spring rates and aerodynamic coefficients are game tuning values shared across all five cars. The model assumes still air and a single car. The model assumes small pitch and roll angles and does not simulate rollovers or chassis impacts with the road.
- Run `bun test` and `bun run build`. [Handling tests](tests/handling.test.ts) cover split grip, understeer, oversteer, suspension travel and frame-rate independence. [Aero tests](tests/aerodynamics.test.ts) check force scaling, ground effect, DRS and suspension feedback. With `bun run dev` running, open `/tests/wheel-animation.html` to check all five cars.
- The default standalone car reached 100, 200 and 300 km/h from idle in 2.37, 5.40 and 13.95 seconds with the flap closed. Holding DRS from launch reduced the 0–300 km/h run to 12.59 seconds. A full brake application from exactly 100 km/h with rolling wheels and an unloaded engine took 17.04 m to stop. See the [original drivetrain benchmarks](DRIVETRAIN_PLAN.md) for comparison.

## Next steps

- [ ] Verify a physical 8BitDo in Switch mode. Give digital ZR and ZL the adjustable keyboard pressure ramps while keeping analog triggers proportional.
- [ ] Compare an optional limited-slip differential with the open differential on a corner exit with one rear wheel on grass. Measure both rear wheel speeds and exit speed.
- [ ] Test optional ABS and traction control separately against the unassisted braking and wheelspin baselines. Then track brake temperature across repeated stops and measure fade.

Repeat launch, stopping and cornering checks at 30, 60, 120 and 144 render frames per second after each change. Target less than 1% variation across frame rates.
