# Vehicle simulation

All five cars use the same **240 Hz** road-following chassis model. Each wheel spins independently about its hub. The engine and brakes apply torque to the wheels, and tire contact transfers force to the chassis.

## What happens each tick

1. [Game](src/core/Game.ts) samples the controls and checks the surface under each hub. A car straddling grass and tarmac can have different grip on either side.
2. [Drivetrain](src/core/Drivetrain.ts) integrates crank RPM from engine torque, drag and clutch load. The automatic clutch lets the engine rev in neutral on the grid. Eight forward gears, reverse and the final drive determine the torque reaching the rear differential.
3. The open differential splits torque equally between the rear wheels. Their average angular speed feeds back to the clutch. A rear wheel on grass can spin faster than its partner.
4. [WheelDynamics](src/core/WheelDynamics.ts) compares each tire’s tread speed (`radius × angular velocity`) with road speed at the hub. It solves tire contact and brake friction together. Available grip depends on the surface, downforce and weight transfer.
5. [FormulaDynamics](src/core/FormulaDynamics.ts) combines tire forces, drag, rolling resistance and steering. The HUD, T-cam, [audio](AUDIO.md) and wheel animations read the resulting state. Discs and rear half-shafts rotate with their wheels. Calipers stay on the uprights.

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

- [Powertrains](src/core/Powertrains.ts) holds per-car torque, gear ratios, idle, redline and shift timing. Brake bias and the default 800 kg mass live in `FormulaDynamics`. The car models supply hub offsets and tire radii.
- Run `bun test` and `bun run build`. With `bun run dev` running, open `/tests/wheel-animation.html` to check wheel rotation, blur, brake hardware and lockup on all five cars.
- The chassis follows the road. Suspension travel, airborne chassis motion, yaw from uneven braking, ABS, traction control and brake fade remain outside this model.

See the [drivetrain plan and benchmarks](DRIVETRAIN_PLAN.md) for measured acceleration and stopping distances.
