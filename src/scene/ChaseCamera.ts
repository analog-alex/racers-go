import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { VehicleFrame } from "../core/FormulaDynamics";

type ChaseMotion = Pick<VehicleFrame, "speed" | "yawRate" | "lateralG" | "longitudinalG">;

export class ChaseCamera {
  private readonly direction = new Vector3();
  private readonly right = new Vector3();
  private readonly target = new Vector3();
  private boomHeading = 0;
  private turn = 0;
  private lateralLoad = 0;
  private longitudinalLoad = 0;
  private grade = 0;
  private pace = 0;

  update(
    camera: PerspectiveCamera, position: Vector3, heading: number, glance: number,
    roadGrade: number, motion: ChaseMotion, dt: number, snap: boolean,
  ): void {
    const directionBlend = snap ? 1 : -Math.expm1(-7 * dt);
    const loadBlend = snap ? 1 : -Math.expm1(-5 * dt);
    // Let the boom trail the car's rotation without lagging behind its travel.
    const headingDelta = heading - this.boomHeading;
    const trail = Math.atan2(Math.sin(headingDelta), Math.cos(headingDelta)) * (1 - directionBlend);
    this.boomHeading = heading - MathUtils.clamp(trail, -0.28, 0.28);
    this.turn = MathUtils.lerp(this.turn, Math.tanh(motion.yawRate * 1.8), loadBlend);
    this.lateralLoad = MathUtils.lerp(this.lateralLoad, Math.tanh(motion.lateralG / 2.4), loadBlend);
    this.longitudinalLoad = MathUtils.lerp(this.longitudinalLoad, Math.tanh(motion.longitudinalG / 2.1), loadBlend);
    this.grade = MathUtils.lerp(this.grade, roadGrade, directionBlend);
    this.pace = MathUtils.lerp(this.pace, MathUtils.smoothstep(Math.abs(motion.speed), 16, 86), loadBlend);

    const viewingAngle = glance ? heading + glance : this.boomHeading;
    this.direction.set(-Math.sin(viewingAngle), 0, -Math.cos(viewingAngle));
    this.right.set(-this.direction.z, 0, this.direction.x);
    const slope = this.grade * Math.cos(glance);
    const sway = glance ? 0 : this.lateralLoad;
    const portraitRoom = MathUtils.clamp((1 - camera.aspect) * 2.8, 0, 1.65);
    const distance = glance ? 6.1 : 5.85 + portraitRoom + 0.25 * this.pace + 0.22 * this.longitudinalLoad;
    camera.position.copy(position).addScaledVector(this.direction, -distance).addScaledVector(this.right, -0.32 * sway);
    // Keep the eye above the rear wing so the road ahead stays visible.
    camera.position.y += (glance ? 1.55 : 1.72) - slope * distance - 0.06 * this.longitudinalLoad;

    const lookAhead = glance ? 8 : 9;
    this.target.copy(position).addScaledVector(this.direction, lookAhead);
    this.target.y += slope * lookAhead + (glance ? 0.18 : -0.8);
    if (!glance) this.target.addScaledVector(this.right, -1.15 * this.turn);
    camera.lookAt(this.target);
    if (!glance) camera.rotateZ(-0.049 * sway);
    this.updateProjection(camera, glance);
  }

  updateProjection(camera: PerspectiveCamera, glance: number): void {
    const narrowFov = 2 * Math.atan(0.47 / camera.aspect) * MathUtils.RAD2DEG;
    const fov = Math.min(82, Math.max(glance ? 55 : 48 + 3 * this.pace, narrowFov));
    if (camera.fov === fov) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}
