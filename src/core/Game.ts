import {
  ACESFilmicToneMapping,
  AmbientLight,
  Clock,
  PCFSoftShadowMap,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  MathUtils,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { daylight } from "../scene/Light";
import type { Pad } from "./Controller";
import type { Input } from "./Input";
import { FormulaDynamics } from "./FormulaDynamics";
import { onboardFov } from "../scene/TCam";
import { Onboard } from "../scene/Onboard";
import { RaceCar } from "../scene/Car";
import { SpeedEffect } from "../scene/SpeedEffect";
import { Stage } from "../scene/Stage";
import type { NearestTrackResult } from "../scene/Stage";
import { SimulationOverlay } from "../ui/SimulationOverlay";
import { HUD, type HUDTelemetry } from "../ui/HUD";
import { AeroState, type AeroInput } from "../audio/aero";
import { AmbienceState, type AmbienceInput } from "../audio/ambience";
import { getAudioEngine } from "../audio/AudioEngine";
import { STEP } from "./WheelDynamics";
import { AID_KEYS, NO_AIDS, steeringRate, type AidLevel } from "./DrivingAids";
import { OffCourseDirector, StartLightDirector, type StartCue } from "../audio/events";
import { POWERTRAINS } from "./Powertrains";
import { SurfaceState, type SurfaceInput } from "../audio/surfaces";
import type { CircuitDefinition } from "./Circuit";
import type { CarDefinition } from "./Cars";

const FORM_CONTROL_SELECTOR = "input, textarea, select, [contenteditable], [role='slider']";

const required = <T extends Element>(selector: string): T => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing interface element: ${selector}`);
  return node;
};

export class Game {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(62, 1, 0.1, 2400);
  private readonly controlsDialog = required<HTMLDialogElement>("#control-settings");
  private pad: Pad | null = null;
  private lookYaw = 0;
  private readonly viewDirection = new Vector3();
  private cameraHeld = false;
  private pauseHeld = false;
  private readonly stage: Stage;
  private readonly car: RaceCar;
  private readonly sun = new DirectionalLight(0xfff0db, 3.38);
  private readonly speedEffect: SpeedEffect;
  private readonly cameraButton = required<HTMLButtonElement>("#camera-button");
  private onboard?: Onboard;
  private onboardSelected = sessionStorage.getItem("racers-go-camera") === "onboard";
  private readonly hud: HUD;
  private readonly overlay = new SimulationOverlay();
  private readonly carId: CarDefinition["id"];
  private readonly audio = getAudioEngine();
  private readonly surfaceState: SurfaceState;
  private readonly aeroState: AeroState;
  private readonly ambienceState: AmbienceState;
  private readonly ambienceInput: AmbienceInput = {
    carX: 0,
    carY: 0,
    carZ: 0,
    speed: 0,
    topSpeed: 94,
    progress: 0,
    raceStarted: false,
  };
  private readonly surfaceInput: SurfaceInput = {
    speed: 0,
    topSpeed: 94,
    steering: 0,
    braking: false,
    aeroLoad: 0,
    lateralG: 0,
    longitudinalG: 0,
    slipAngle: 0,
    index: 0,
    side: 0,
    along: 0,
    dt: 0,
  };
  private readonly aeroInput: AeroInput = {
    speed: 0,
    topSpeed: 94,
    aeroLoad: 0,
    lateralG: 0,
    longitudinalG: 0,
    slipAngle: 0,
    drive: 0,
    braking: false,
    offroad: false,
    raceStarted: false,
    elapsed: 0,
    dt: 0,
  };
  private readonly startLights = new StartLightDirector();
  private readonly offCourseDirector = new OffCourseDirector();
  private readonly startCues: StartCue[] = [];
  private readonly clock = new Clock();
  private readonly right = new Vector3();
  private readonly forward = new Vector3();
  private readonly cameraGoal = new Vector3();
  private readonly lookGoal = new Vector3();
  private readonly startPose: { position: Vector3; heading: number };
  private readonly previousCarPosition: Vector3;
  private readonly cameraTravel = new Vector3();
  private readonly topSpeed = 94;
  private readonly formulaDynamics: FormulaDynamics;
  private readonly lapAids = AID_KEYS.map(() => new Set<AidLevel>());
  private absIndicatorTime = 0;
  private tractionIndicatorTime = 0;
  private stabilityIndicatorTime = 0;
  private readonly hubPosition = new Vector3();
  private readonly hubNearest = { index: 0, distance: 0, side: 0 };
  private readonly dynamicsInput = {
    dt: STEP,
    started: false,
    drs: false,
    grip: [1, 1, 1, 1],
    roadHeights: [0, 0, 0, 0],
    drive: 0,
    steering: 0,
    braking: 0,
    ...NO_AIDS,
    offroad: false,
    topSpeed: 0,
  };
  private readonly hudTelemetry: HUDTelemetry = {
    absActive: false,
    tractionActive: false,
    stabilityActive: false,
    speed: 0,
    elapsed: 0,
    progress: 0,
    offroad: false,
    checkpoint: 0,
    turn: 0,
    gearLabel: "N",
    revRatio: 0,
  };
  private readonly nearest = { index: 0, distance: 0, side: 0 } as NearestTrackResult;
  private readonly updatedNearest = { index: 0, distance: 0, side: 0 } as NearestTrackResult;
  private heading: number;
  private speed = 0;
  private steering = 0;
  private steeringRequest = 0;
  private longitudinalG = 0;
  private lateralG = 0;
  private slipAngle = 0;
  private aeroLoad = 0;
  private elapsed = 0;
  private raceStarted = false;
  private ready = false;
  private running = false;
  private paused = false;
  private disposed = false;
  private progressIndex = 0;
  private lapTravelIndex = 0;
  private nearestIndex = 0;
  private currentSlope = 0;
  private checkpoint = 0;
  private countdown = 3.8;
  private offCourseTime = 0;
  private stuckTime = 0;
  private lastFov = 62;

  constructor(canvas: HTMLCanvasElement, circuit: CircuitDefinition, carDefinition: CarDefinition, private readonly input: Input) {
    this.stage = new Stage(circuit);
    this.carId = carDefinition.id;
    this.formulaDynamics = new FormulaDynamics(POWERTRAINS[this.carId]);
    this.surfaceState = new SurfaceState(this.stage.surface);
    const reducedMotion =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.aeroState = new AeroState(reducedMotion);
    this.ambienceState = new AmbienceState(this.stage.crossover);
    this.hud = new HUD(this.stage, () => this.audio.sector());
    this.startPose = this.stage.startPose();
    this.previousCarPosition = this.startPose.position.clone();
    this.car = new RaceCar(carDefinition);
    this.heading = this.startPose.heading;
    this.forward.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    // The main view is antialiased in SpeedEffect's colour/depth target.
    this.renderer = new WebGLRenderer({ canvas, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.speedEffect = new SpeedEffect(this.renderer);

    this.scene.environment = this.scene.background = daylight(circuit.id === "suzuka");
    this.scene.environmentIntensity = .68;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.scene.fog = new FogExp2(0xbfd2db, circuit.id === "suzuka" ? 0.00105 : 0.00176);
    this.scene.add(this.stage.root, this.car.root);
    this.car.root.position.copy(this.startPose.position);
    this.car.root.rotation.y = this.heading;

    this.scene.add(new HemisphereLight(0xdceeff, 0x665d4a, 1.12));
    this.scene.add(new AmbientLight(0xffffff, 0.14));
    const sun = this.sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -45;
    sun.shadow.camera.right = 45;
    sun.shadow.camera.top = 45;
    sun.shadow.camera.bottom = -45;
    sun.shadow.camera.far = 600;
    sun.shadow.bias = -0.0001;
    sun.shadow.normalBias = 0.014;
    sun.shadow.radius = 2;
    this.scene.add(sun, sun.target);
    this.updateSun();
    this.car.align(.075, 0, 0);

    this.briefingCamera();
    this.cameraButton.addEventListener("click", this.toggleCamera);
    this.updateCameraLabel();
    this.resize();
    globalThis.addEventListener("resize", this.resize);
    globalThis.addEventListener("keydown", this.onGlobalKey);
  }

  private briefingCamera(): void {
    this.right.set(-this.forward.z, 0, this.forward.x);
    this.camera.position.copy(this.car.root.position).addScaledVector(this.forward, 4.65).addScaledVector(this.right, -4.35);
    this.camera.position.y += 1.24;
    this.lookGoal.copy(this.car.root.position).addScaledVector(this.right, 3.37);
    this.lookGoal.y += .42;
    this.camera.lookAt(this.lookGoal);
  }

  async load(): Promise<void> {
    const [, glove, cockpit] = await Promise.all([
      this.car.load(),
      new GLTFLoader().loadAsync("./models/glove.glb"),
      new GLTFLoader().loadAsync("./models/tcam.glb"),
    ]);
    if (this.disposed) return;
    this.formulaDynamics.configureHubs(this.car.hubs);
    this.onboard = new Onboard(this.car, this.carId, glove.scene, cockpit.scene);
    // Compile and render behind the loading screen so model uploads and the
    // first shadow pass cannot hitch the first visible race frame.
    await this.speedEffect.compile(this.scene, this.camera);
    if (this.disposed) return;
    this.ready = true;
    this.applyCamera();
  }

  private updateCameraLabel(): void {
    this.cameraButton.setAttribute("aria-pressed", String(this.onboardSelected));
    this.cameraButton.querySelector("span")!.textContent = this.onboardSelected ? "T-cam" : "Chase";
    document.body.classList.toggle("onboard", this.onboardSelected);
  }

  private readonly toggleCamera = (): void => {
    if (!this.ready || this.disposed || (!this.running && !required("#start-screen").classList.contains("visible"))) return;
    this.onboardSelected = !this.onboardSelected;
    sessionStorage.setItem("racers-go-camera", this.onboardSelected ? "onboard" : "chase");
    this.updateCameraLabel();
    this.applyCamera();
    this.audio.setOnboard(this.onboardSelected, true);
  };

  private applyCamera(): void {
    if (!this.onboard) return;
    this.onboard.active = this.onboardSelected;
    this.previousCarPosition.copy(this.car.root.position);
    this.camera.near = this.onboardSelected ? .035 : .1;
    this.lastFov = this.camera.fov = this.onboardSelected ? onboardFov(this.camera.aspect) : this.running ? 55 : 62;
    this.camera.updateProjectionMatrix();
    if (this.onboardSelected || this.running) this.updateCamera(0, false, true);
    else this.briefingCamera();
    this.render();
  }

  private render(dt = 0): void {
    if (this.onboardSelected) this.onboard?.renderMirrors(this.renderer, this.scene, this.elapsed);
    this.speedEffect.render(this.scene, this.camera, this.speed / this.topSpeed, dt, this.onboardSelected);
  }

  private updateSun(): void {
    this.sun.target.position.copy(this.car.root.position);
    this.sun.position.copy(this.sun.target.position);
    this.sun.position.x += 130;
    this.sun.position.y += 174;
    this.sun.position.z -= 162;
  }

  start(): void {
    if (this.disposed || this.running) return;
    this.running = true;
    this.input.clear();
    this.input.active = true;
    required<HTMLCanvasElement>("#game").focus();
    this.formulaDynamics.resetClock();
    this.surfaceState.reset();
    this.aeroState.reset();
    this.ambienceState.reset();
    this.startLights.reset();
    this.offCourseDirector.reset();
    this.audio.unlock();
    this.audio.attachRace(this.carId, this.stage.id, this.onboardSelected);
    this.applyCamera();
    this.hud.show();
    this.clock.start();
    this.renderer.setAnimationLoop(this.frame);
  }

  private readonly frame = (): void => {
    if (this.disposed || !this.running) return;
    // Use the same simulation interval for camera travel and shutter speed.
    const dt = Math.min(0.04, this.clock.getDelta());
    this.pollController();
    if (!this.paused) this.update(dt);
    this.render(this.paused ? 0 : dt);
  };

  private pollController(): void {
    this.pad = this.input.settings.device === "controller" ? this.input.controller.current() : null;
    const camera = this.pad?.buttons[3]?.pressed ?? false;
    const pause = this.pad?.buttons[9]?.pressed ?? false;
    if (!this.controlsDialog.open) {
      if (!this.pad && this.input.settings.device === "controller" && !this.paused) {
        this.pause();
        required<HTMLButtonElement>("#pause-controls").click();
      } else if (pause && !this.pauseHeld) {
        if (this.paused) this.resume();
        else this.pause();
      } else if (camera && !this.cameraHeld) this.toggleCamera();
    }
    this.cameraHeld = camera;
    this.pauseHeld = pause;
  }

  private update(dt: number): void {
    if (this.countdown > 0) {
      this.countdown -= dt;
      for (let i=0;i<this.stage.startLights.length;i++) {
        this.stage.startLights[i].emissiveIntensity = this.countdown>.8 && this.countdown<=3.8-i*.57 ? 4 : 0;
      }
      const display = this.countdown > 2.8 ? "3" : this.countdown > 1.8 ? "2" : this.countdown > 0.8 ? "1" : "GO";
      this.hud.setCountdown(display);
      if (this.countdown <= 0) {
        this.hud.setCountdown("");
        this.raceStarted = true;
      }
    }
    const cues = this.startLights.update(this.countdown, this.raceStarted, this.stage.startLights.length, this.startCues);
    for (let i = 0; i < cues.length; i += 1) {
      const cue = cues[i];
      if (cue.type === "start-light") this.audio.startLight(cue.index);
      else if (cue.type === "lights-out") this.audio.lightsOut();
      else this.audio.launch();
    }

    for (let i = 0; i < AID_KEYS.length; i++) {
      const key = AID_KEYS[i];
      this.dynamicsInput[key] = this.input.settings[key];
      if (this.raceStarted) this.lapAids[i].add(this.input.settings[key]);
    }
    for (let ticks = this.formulaDynamics.beginFrame(dt); ticks > 0; ticks--) {
      const controls = this.input.sample(STEP, this.speed, this.pad);
      this.physicsTick(controls.drive, this.raceStarted ? controls.steering : 0, controls.brake, controls.drs);
    }
    const motion = this.formulaDynamics.result;
    const offroad = this.dynamicsInput.offroad;
    const sampleCount = this.stage.samples.length - 1;
    const surface = this.stage.roadSurfaceAt(this.car.root.position, this.nearestIndex);
    this.currentSlope = surface.slope;
    this.car.root.position.y = surface.height + 0.345;
    this.car.root.rotation.y = this.heading;
    this.updateSun();
    this.car.align(
      surface.height,
      surface.slope,
      this.heading - Math.atan2(-surface.tangent.x, -surface.tangent.z),
    );
    this.car.update(this.speed, this.steering, dt, this.elapsed, motion);
    this.onboard?.helmet.update(dt, this.elapsed, this.steering, motion, offroad);

    if (this.raceStarted) this.elapsed += dt;
    const progress = this.progressIndex / sampleCount;
    this.updateCheckpoints();
    const lookStep = this.stage.uniformSpacing ? 10 : 22;
    const lookAhead = (this.updatedNearest.index + lookStep) % sampleCount;
    const lookTangent = this.stage.tangent(lookAhead);
    const currentTangent = this.stage.tangent(this.updatedNearest.index);
    const turn = lookTangent.z * currentTangent.x - lookTangent.x * currentTangent.z;
    const drivetrainFrame = motion.drivetrain;
    const origin = this.stage.samples[this.updatedNearest.index];
    const along =
      (this.car.root.position.x - origin.x) * currentTangent.x +
      (this.car.root.position.z - origin.z) * currentTangent.z;
    const sIn = this.surfaceInput;
    sIn.speed = this.speed;
    sIn.topSpeed = this.topSpeed;
    sIn.steering = this.steering;
    sIn.braking = motion.braking;
    sIn.spin = motion.spin;
    sIn.lockup = motion.lockup;
    sIn.wheelHz = Math.abs(drivetrainFrame.carrierOmega) / (2 * Math.PI);
    sIn.aeroLoad = this.aeroLoad;
    sIn.lateralG = this.lateralG;
    sIn.longitudinalG = this.longitudinalG;
    sIn.slipAngle = this.slipAngle;
    sIn.index = this.updatedNearest.index;
    sIn.side = this.updatedNearest.side;
    sIn.along = along;
    sIn.dt = dt;
    const surfaceFrame = this.surfaceState.update(sIn);

    const aIn = this.aeroInput;
    aIn.speed = this.speed;
    aIn.topSpeed = this.topSpeed;
    aIn.aeroLoad = this.aeroLoad;
    aIn.drsArmed = motion.aero.drsArmed;
    aIn.lateralG = this.lateralG;
    aIn.longitudinalG = this.longitudinalG;
    aIn.slipAngle = this.slipAngle;
    aIn.drive = this.dynamicsInput.drive;
    aIn.braking = motion.braking;
    aIn.offroad = offroad;
    aIn.raceStarted = this.raceStarted;
    aIn.elapsed = this.elapsed;
    aIn.dt = dt;
    const aeroFrame = this.aeroState.update(aIn);

    const ambIn = this.ambienceInput;
    ambIn.carX = this.car.root.position.x;
    ambIn.carY = this.car.root.position.y;
    ambIn.carZ = this.car.root.position.z;
    ambIn.speed = this.speed;
    ambIn.topSpeed = this.topSpeed;
    ambIn.progress = progress;
    ambIn.raceStarted = this.raceStarted;
    const ambienceFrame = this.ambienceState.update(ambIn);

    this.audio.update(
      drivetrainFrame,
      surfaceFrame,
      aeroFrame,
      ambienceFrame,
      Math.abs(this.speed),
      motion.braking,
      dt,
    );

    this.hudTelemetry.speed = this.speed;
    this.hudTelemetry.elapsed = this.elapsed;
    this.hudTelemetry.progress = progress;
    this.hudTelemetry.offroad = offroad;
    this.hudTelemetry.checkpoint = this.checkpoint;
    this.hudTelemetry.turn = turn;
    this.hudTelemetry.drs = motion.aero.flap > 0 ? "OPEN" : motion.aero.drsArmed ? "ARMED" : "OFF";
    this.hudTelemetry.absActive = this.absIndicatorTime > 0;
    this.hudTelemetry.tractionActive = this.tractionIndicatorTime > 0;
    this.hudTelemetry.stabilityActive = this.stabilityIndicatorTime > 0;
    this.hudTelemetry.gearLabel = drivetrainFrame.gearLabel;
    this.hudTelemetry.revRatio = drivetrainFrame.rpmNorm;
    this.hud.update(this.hudTelemetry);
    this.overlay.update(motion, dt);

    this.updateCamera(dt, motion.braking || this.dynamicsInput.drive < 0);
    if (this.checkpoint === this.stage.checkpointIndices.length && this.raceStarted) {
      this.finish();
      return;
    }
    this.checkFailure(dt, this.updatedNearest.distance, progress);
  }

  private physicsTick(throttle: number, steerTarget: number, braking: number, drs = false): void {
    this.stage.nearestInto(this.car.root.position, this.nearestIndex, this.nearest);
    const offroad = this.stage.surfaceGrip(this.nearest.index, this.nearest.side) < 0.7;
    // Rotate local hub offsets into the road plane. The center hint keeps
    // both decks of the Suzuka crossover on the correct section of track.
    this.right.set(-this.forward.z, 0, this.forward.x);
    for (let i = 0; i < this.formulaDynamics.wheels.length; i++) {
      const { hub } = this.formulaDynamics.wheels[i];
      this.hubPosition.copy(this.car.root.position)
        .addScaledVector(this.right, hub.x).addScaledVector(this.forward, -hub.z);
      this.stage.nearestInto(this.hubPosition, this.nearest.index, this.hubNearest);
      this.dynamicsInput.roadHeights[i] = this.stage.contactHeight(this.hubPosition, this.hubNearest.index, this.hubNearest.side);
      this.dynamicsInput.grip[i] = this.stage.surfaceGrip(this.hubNearest.index, this.hubNearest.side);
    }
    const steerRate = steeringRate(this.steeringRequest, steerTarget, this.speed, !!braking, !!this.pad,
      this.dynamicsInput.steeringAssist);
    this.steeringRequest += (steerTarget - this.steeringRequest) * (1 - Math.exp(-steerRate * STEP));
    this.dynamicsInput.started = this.raceStarted;
    this.dynamicsInput.drs = drs;
    this.dynamicsInput.drive = this.raceStarted ? throttle : Math.max(0, throttle);
    this.dynamicsInput.steering = this.raceStarted ? this.steeringRequest : 0;
    this.dynamicsInput.braking = braking;
    this.dynamicsInput.offroad = offroad;
    this.dynamicsInput.topSpeed = this.topSpeed;
    const motion = this.formulaDynamics.step(this.heading, this.dynamicsInput);
    this.steering = motion.steering;
    // Keep brief interventions visible even when several ticks share a frame.
    this.absIndicatorTime = motion.absActive ? 0.1 : motion.braking && this.dynamicsInput.abs !== "off"
      ? Math.max(0, this.absIndicatorTime - STEP) : 0;
    this.tractionIndicatorTime = motion.tractionCut > 0.01 ? 0.1 : Math.max(0, this.tractionIndicatorTime - STEP);
    this.stabilityIndicatorTime = Math.abs(motion.stabilityCorrection) > 0.01
      ? 0.1 : Math.max(0, this.stabilityIndicatorTime - STEP);
    this.heading = motion.heading;
    this.speed = motion.speed;
    this.longitudinalG = motion.longitudinalG;
    this.lateralG = motion.lateralG;
    this.slipAngle = motion.slipAngle;
    this.aeroLoad = motion.aeroLoad;
    // Integrate at the center of mass, then rotate the model origin around it.
    const centerZ = this.formulaDynamics.centerZ;
    this.car.root.position.addScaledVector(this.forward, -centerZ);
    this.forward.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    this.car.root.position.addScaledVector(this.formulaDynamics.velocity, STEP).addScaledVector(this.forward, centerZ);

    const prevIndex = this.nearestIndex;
    this.stage.nearestInto(this.car.root.position, this.nearest.index, this.updatedNearest);
    // Keep the car physically contained inside the perimeter walls and bridge rails.
    const wallLimit = this.stage.barrierOffset(this.updatedNearest.index, this.updatedNearest.side) - 1.15;
    if (Math.abs(this.updatedNearest.side) > wallLimit) {
      const sideSign = Math.sign(this.updatedNearest.side);
      const clampedSide = sideSign * wallLimit;
      const push = clampedSide - this.updatedNearest.side;
      const normal = this.stage.normal(this.updatedNearest.index);
      this.car.root.position.x += normal.x * push;
      this.car.root.position.z += normal.z * push;
      const outward = this.formulaDynamics.velocity.x * normal.x * sideSign + this.formulaDynamics.velocity.z * normal.z * sideSign;
      if (outward > 0) {
        this.formulaDynamics.velocity.x -= normal.x * sideSign * outward;
        this.formulaDynamics.velocity.z -= normal.z * sideSign * outward;
      }
      this.formulaDynamics.velocity.multiplyScalar(Math.pow(0.92, STEP * 60));
      motion.speed = this.speed = this.formulaDynamics.velocity.dot(this.forward);
      this.updatedNearest.side = clampedSide;
      this.updatedNearest.distance = wallLimit;
    }

    const sampleCount = this.stage.samples.length - 1;
    let indexDelta = this.updatedNearest.index - prevIndex;
    if (indexDelta > sampleCount / 2) indexDelta -= sampleCount;
    else if (indexDelta < -sampleCount / 2) indexDelta += sampleCount;
    this.nearestIndex = this.updatedNearest.index;
    this.lapTravelIndex = Math.max(0, this.lapTravelIndex + indexDelta);
    this.progressIndex = Math.min(sampleCount, Math.max(this.progressIndex, Math.round(this.lapTravelIndex)));
  }

  private updateCheckpoints(): void {
    const targetIndex = this.stage.checkpointIndices[this.checkpoint];
    const target = this.stage.checkpoints[this.checkpoint];
    if (targetIndex === undefined || !target) return;
    const isFinish = this.checkpoint === this.stage.checkpointIndices.length - 1;
    if (isFinish) {
      const sampleCount = this.stage.samples.length - 1;
      const finishTangent = this.stage.tangent(0);
      const alongFinish =
        (this.car.root.position.x - target.x) * finishTangent.x +
        (this.car.root.position.z - target.z) * finishTangent.z;
      if (this.lapTravelIndex >= sampleCount - 2 && alongFinish >= 0) {
        this.checkpoint += 1;
      }
      return;
    }
    if (this.lapTravelIndex >= targetIndex && Math.abs(this.updatedNearest.side) <= this.stage.roadWidth + 24) {
      this.checkpoint += 1;
      this.audio.split(this.checkpoint);
    }
  }

  private checkFailure(dt: number, distanceFromCourse: number, progress: number): void {
    if (!this.raceStarted) return;

    const position = this.car.root.position;
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || !Number.isFinite(position.z)) {
      this.fail("Vehicle telemetry was lost.", progress);
      return;
    }

    const beyondRecoveryArea = distanceFromCourse > this.stage.roadWidth + 25;
    const strandedOffCourse = distanceFromCourse > this.stage.roadWidth + 9 && Math.abs(this.speed) < 1.2;
    this.offCourseTime = beyondRecoveryArea ? this.offCourseTime + dt : Math.max(0, this.offCourseTime - dt * 2);
    this.stuckTime = strandedOffCourse ? this.stuckTime + dt : 0;
    const warningCue = this.offCourseDirector.update(this.offCourseTime, this.elapsed);
    if (warningCue) {
      if (warningCue.type === "pulse") this.audio.offCoursePulse(warningCue.urgency);
      else this.audio.offCourseClear();
    }

    if (distanceFromCourse > 105) {
      this.fail("Stage boundary crossed.", progress);
    } else if (this.offCourseTime >= 2.8) {
      this.fail("Unable to return to the course.", progress);
    } else if (this.stuckTime >= 10) {
      this.fail("Car stranded off-course.", progress);
    }
  }

  private fail(reason: string, progress: number): void {
    this.raceStarted = false;
    this.running = false;
    this.input.active = false;
    this.input.clear();
    this.renderer.setAnimationLoop(null);
    this.audio.hush();
    this.audio.fail();
    this.hud.hide();
    required<HTMLElement>("#failure-reason").textContent = reason;
    required<HTMLElement>("#failure-time").textContent = HUD.formatTime(this.elapsed);
    required<HTMLElement>("#failure-progress").textContent = `${Math.floor(progress * 100)}%`;
    required<HTMLElement>("#game-over-screen").classList.add("visible");
    required<HTMLButtonElement>("#failure-restart-button").focus();
  }

  private updateCamera(dt: number, braking: boolean, snap = false): void {
    const yaw = this.input.controls.lookYaw;
    if (yaw !== this.lookYaw) {
      this.lookYaw = yaw;
      snap = true;
      this.speedEffect.resetMotion();
    }
    if (this.onboardSelected) {
      this.onboard?.update(
        this.camera,
        yaw,
        this.speed,
        this.steering,
        this.formulaDynamics.result.drivetrain.gearLabel,
        this.formulaDynamics.result.drivetrain.rpmNorm,
      );
      return;
    }
    // Carry the camera through the car's translation before smoothing its
    // orientation. Without this feed-forward step, lerp lag grows with speed
    // and makes the car appear progressively smaller.
    this.cameraTravel.copy(this.car.root.position).sub(this.previousCarPosition);
    this.camera.position.add(this.cameraTravel);
    this.previousCarPosition.copy(this.car.root.position);

    const speedEffect = MathUtils.smoothstep(Math.abs(this.speed), 32, this.topSpeed);
    const chaseDistance = 6.95 + speedEffect * .85 - Math.max(0, -this.longitudinalG) * 0.08;
    this.viewDirection.copy(this.forward).applyAxisAngle(this.camera.up, yaw);
    this.cameraGoal.copy(this.car.root.position).addScaledVector(this.viewDirection, -chaseDistance);
    this.cameraGoal.y += 2.65;
    if (!yaw) {
      this.right.set(-this.forward.z, 0, this.forward.x);
      this.cameraGoal.addScaledVector(this.right, -this.slipAngle * 1.4);
    }
    const follow = snap ? 1 : 1 - Math.exp(-(braking ? 5.2 : 8.4) * dt);
    this.camera.position.lerp(this.cameraGoal, follow);
    this.lookGoal.copy(this.car.root.position).addScaledVector(this.viewDirection, 10.5);
    this.lookGoal.y += Math.sin(this.currentSlope) * Math.cos(yaw) * 6.5 - 1.07;
    this.camera.lookAt(this.lookGoal);
    this.camera.rotateZ(-this.lateralG * 0.0035);
    const targetFov = 55 + speedEffect * 9;
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * Math.min(1, dt * 3);
    if (Math.abs(nextFov - this.lastFov) > 0.001) {
      this.camera.fov = nextFov;
      this.lastFov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private finish(): void {
    this.raceStarted = false;
    this.running = false;
    this.input.active = false;
    this.renderer.setAnimationLoop(null);
    const result = this.hud.finish(this.elapsed, this.lapAids);
    this.audio.hush();
    this.audio.finish(result.isBest, result.delta === null);
    this.hud.hide();
    required<HTMLElement>("#finish-title").textContent = result.isBest ? "Record!" : "Finished";
    required<HTMLElement>("#final-time").textContent = HUD.formatTime(this.elapsed);
    required<HTMLElement>("#final-best").textContent = HUD.formatTime(result.best);
    const delta = required<HTMLElement>("#finish-delta");
    if (result.delta === null) {
      delta.textContent = "First run";
      delta.className = "gain";
    } else {
      const sign = result.delta <= 0 ? "−" : "+";
      delta.textContent = `${result.delta <= 0 ? "↑" : "↓"} ${sign}${Math.abs(result.delta).toFixed(3)}`;
      delta.className = result.delta <= 0 ? "gain" : "loss";
    }
    required<HTMLElement>("#finish-screen").classList.add("visible");
    required<HTMLButtonElement>("#main-menu-button").focus();
  }

  private readonly onGlobalKey = (event: KeyboardEvent): void => {
    if (event.repeat || this.controlsDialog.open) return;
    const target = event.target as HTMLElement | null;
    if (event.code !== "Escape" && target?.closest(FORM_CONTROL_SELECTOR)) return;
    if (this.running && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.code === "KeyV") this.overlay.flip();
      if (event.code === "KeyF") this.overlay.freeze();
    }
    if (event.code === "KeyC" && !event.ctrlKey && !event.metaKey && !event.altKey) {
      this.toggleCamera();
      return;
    }
    if (event.code === "KeyR") {
      // Carry the car through the reload: restarting keeps the chosen car,
      // exactly as the Retry and Restart stage buttons do.
      location.assign(`${location.pathname}?car=${this.carId}&circuit=${this.stage.id}`);
      return;
    }
    if (event.code === "Escape" && this.running) {
      if (this.paused) this.resume();
      else this.pause();
    }
  };

  private pause(): void {
    this.paused = true;
    this.formulaDynamics.resetClock();
    this.input.active = false;
    this.input.clear();
    this.clock.getDelta();
    this.audio.setPaused(true);
    required<HTMLElement>("#pause-screen").classList.add("visible");
    required<HTMLButtonElement>("#resume-button").focus();
  }

  resume(): void {
    if (!this.paused || this.disposed || this.controlsDialog.open) return;
    if (this.input.settings.device === "controller" && !this.input.controller.current()) {
      required<HTMLButtonElement>("#pause-controls").click();
      return;
    }
    this.paused = false;
    this.input.clear();
    this.input.active = true;
    this.clock.getDelta();
    this.audio.setPaused(false);
    required<HTMLElement>("#pause-screen").classList.remove("visible");
    required<HTMLCanvasElement>("#game").focus();
  }

  private readonly resize = (): void => {
    this.camera.aspect = innerWidth / innerHeight;
    if (this.onboardSelected) this.camera.fov = onboardFov(this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.speedEffect.resize();
    if (this.ready && !this.running) this.render();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    this.input.active = false;
    this.paused = false;
    this.renderer.setAnimationLoop(null);
    this.audio.detachRace();
    this.hud.hide();
    globalThis.removeEventListener("resize", this.resize);
    globalThis.removeEventListener("keydown", this.onGlobalKey);
    this.input.clear();
    this.cameraButton.removeEventListener("click", this.toggleCamera);
    document.body.classList.remove("onboard");
    this.overlay.dispose();
    this.onboard?.dispose();
    this.car.dispose();
    this.speedEffect.dispose();
    this.stage.dispose();
    this.sun.shadow.dispose();
    this.scene.environment?.dispose();
    // The next circuit reuses this canvas. CanvasTexture uploads leave flipY
    // enabled, which prevents WebGL from initializing its 3D textures.
    const gl = this.renderer.getContext();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.renderer.dispose();
  }
}
