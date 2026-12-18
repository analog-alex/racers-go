# Physical drivetrain and brakes

**Status — All four phases implemented.** The driver can lock a wheel, see it stop while the car slides, then see it spin back up when the brake is released. That single maneuver tests the entire path from input through physics to rendering.

## Simulation scope

Use rear-wheel drive, an automatic clutch, the existing eight forward gears, reverse, an open rear differential and four independent disc brakes. These are the defaults for all five cars. The sketch describes how the parts interact. The car models determine where they sit.

```text
Throttle → engine ⇄ clutch ⇄ gearbox ⇄ final drive ⇄ differential
                                                     ├─ left half-shaft  ⇄ rear left wheel
                                                     └─ right half-shaft ⇄ rear right wheel

Brake pedal → front/rear bias → four calipers, each acting on its own wheel

Each wheel ⇄ tire contact ⇄ moving chassis
```

Give each wheel one physical degree of freedom about its hub. A scalar angular velocity and rotational inertia capture the motion allowed by that joint. Use the existing road-following chassis and steering model for the first release. This keeps the work in TypeScript without adding a general-purpose 3D physics engine. The tradeoff is that suspension travel, airborne motion over actual crests and yaw from unequal left/right braking remain separate work.

## Implementation sequence

### 1. Prove tire contact and braking in isolation

- [x] Add a pure wheel solver in `src/core/WheelDynamics.ts` and a straight-line test rig in `tests/wheel-dynamics.test.ts`. Track radius, inertia, signed angular velocity, accumulated angle, normal load, applied torques, slip and contact force per wheel. Use SI units and positive rotation for forward rolling.
- [x] Start with a prescribed drive torque and a shared chassis mass. Run at a fixed 240 Hz. Compare wheel surface speed `radius × angularVelocity` with local road speed at the hub. Solve for the impulse that would bring the two into rolling contact, accounting for both wheel inertia and chassis mass. Limit it to the available grip `μ × normalLoad × dt`. Apply the impulse to the car and the opposite angular impulse to the wheel.
- [x] Model the brake as a bounded friction torque between the hub and rotating disc. Start with adjustable 56% front bias, divided equally left/right. Solve brake and road impulses together with a few iterations per tick, capping their **accumulated** impulses. A stopped wheel stays locked only while brake capacity can resist drive and road torque. Braking alone must never reverse rotation. Allow throttle and brake together.

**Pass when** a free wheel rolls up to road speed, excess drive causes wheelspin, excess braking causes a skid, and releasing the brake restores rolling. Verify forward and reverse stops, holding at rest, and zero normal load. With all contact disabled, throttle and braking must change wheel speed without changing chassis speed in the drag-free rig.

### 2. Connect the engine and axle

- [x] Extract the mechanical settings and shift logic from `src/audio/params.ts` and `src/audio/Drivetrain.ts` into core. Keep the existing per-car ratios, idle, redline and shift timing as starting points. Leave sound synthesis in audio.
- [x] Build a black-box engine with a throttle/RPM torque curve, crank inertia, idle control, overrun drag and rev limiter. Integrate crank speed from net torque. The clutch transmits bounded torque based on the speed difference across it and loads the engine in return. Open it on the grid, during shifts and near a stop to prevent stalling.
- [x] Apply the signed gear and final-drive ratios once. Split differential output torque equally. Derive carrier speed from the mean rear wheel speed and each half-shaft angle from its wheel. Feed carrier speed back through the ratios to the clutch. Front wheels roll freely under road contact.

**Pass when** the engine can rev in neutral, bog under load, cut torque during shifts and spin a low-grip rear wheel faster than its partner. Check that engaging reverse changes drive direction and that increasing chassis mass reduces acceleration.

### 3. Drive the race car with contact forces

- [x] In `Game.ts`, advance physics and position together in fixed ticks with a bounded accumulator. Retain the current frame-time cap, clear accumulated time on pause/restart and deliver shift events once per event even when several ticks precede a render.
- [x] Read the four hub offsets and radii at load time. Use `Stage.nearestInto` and `surfaceGrip` per contact with the current track index as a hint, including at the Suzuka crossover. Compute local rolling speeds from chassis velocity, yaw rate and steering. Estimate normal loads from static balance, aero load and longitudinal weight transfer.
- [x] In `FormulaDynamics.ts`, replace direct throttle acceleration, brake deceleration and speed clamps with tire forces, rolling resistance and aerodynamic drag. Use gearing and the limiter to tune top speed. Keep existing lateral handling, reducing steering authority when the front tires lock. Preserve barrier response and allow wheels to regain rolling contact after an impact.
- [x] Keep W/↑ for throttle and Space for braking in both directions. S/↓ brakes to a stop before selecting reverse. Space always prevents a shift into reverse. Keep grid revving, pause and restart behavior.

**Pass when** the car can launch, stop, reverse and recover from grass on both tracks. Compare the same scripted run at 30, 60 and 120 render frames per second. Target less than 1% variation in acceleration time and stopping distance.

### 4. Show and hear the simulated motion

- [x] Publish one physics snapshot with RPM, gear, load, shift events, shaft angles and all four wheel states. Feed the HUD, T-cam and engine sound from it. Use measured slip for squeal and lockup in `src/audio/surfaces.ts`. Keep road speed for wind and track noise.
- [x] Update `src/scene/Car.ts` and `Wheels.ts` to use each wheel's angle and angular speed for rotation and blur. Keep front steering separate. Drive brake lights from brake demand. Preserve the stationary garage preview.
- [x] As a separate visual pass, fit optional rear half-shafts and hub connections to the existing suspension. Discs spin with the wheels. Calipers follow steering and stay fixed relative to the uprights. Check clearances on all five cars before changing any GLBs.

**Pass when** a locked wheel has no rotational blur while the car slides, the two dashboards agree with the audible shifts, and the garage, chase camera and T-cam still work. Extend `tests/wheel-animation.html`, update drivetrain and surface tests, then run `bun test` and `bun run build`.

## Tuning references

The original straight-line model was measured at 60 Hz on tarmac. These values guided the tuning.

| Measurement | Original result |
| --- | ---: |
| 0–100 km/h | 2.23 s |
| 0–200 km/h | 5.45 s |
| 0–300 km/h | 12.75 s |
| Speed after 120 seconds | 93.00 m/s |
| 100–0 km/h | 16.99 m |
| 200–0 km/h | 58.07 m |

Preserve the existing default-car performance test of over 92 and at most 94 m/s. The garage labels advertise lower speeds, so treat those separately from this physics change. The GLBs use 0.354 m front and 0.374 m rear radii. The previous audio model assumed a 2.262 m rear circumference. Using the actual 2.350 m circumference puts the V12 just under its limiter at 94 m/s.

Defer ABS, traction control, limited-slip differentials, brake heat and fade until unassisted braking and wheelspin are predictable and tested.

## Verification

The default car reached 100, 200 and 300 km/h in 2.38, 5.41 and 13.99 seconds from idle. After 120 seconds it reached 93.81 m/s. Applying full brakes immediately after crossing 100 and 200 km/h took 17.92 m and 58.38 m to stop. A rolling start at exactly 100 km/h with an unloaded engine stopped in 16.97 m. Clutch load and crank momentum affect stopping distance.

- Run `bun test` for the wheel solver, engine, controls, sound, handling and timing checks. The scripted launch and stop gave identical results at 30, 60, 120 and 144 Hz.
- Run `bun run dev` and open `/tests/wheel-animation.html` to check the five cars for disc and half-shaft fit, independent tire blur, lockup and release.
- In Chrome, scripted low-speed laps passed every checkpoint on Silverstone and Suzuka. Separate checks covered the two camera views, grass recovery, both crossover decks, reverse and pause/resume.
