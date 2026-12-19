import type { VehicleFrame } from "../core/FormulaDynamics";

const preference = "racers-go:simulation-overlay";
const degrees = 180 / Math.PI;
const decimal = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
const metrics = [
  ["Load", "N"], ["Slip", "%"], ["Angle", "°"], ["Forward", "N"],
  ["Side", "N"], ["Brake", "Nm"], ["Travel", "mm"],
];

/** Read the last completed physics tick. No DOM updates while hidden or held. */
export class SimulationOverlay {
  private readonly root = document.querySelector<HTMLElement>("#simulation")!;
  private readonly toggle = document.querySelector<HTMLButtonElement>("#simulation-toggle")!;
  private readonly hold: HTMLButtonElement;
  private readonly columns: HTMLElement[];
  private readonly values: HTMLElement[];
  private readonly chassis: HTMLElement[];
  private readonly aids: HTMLElement[];
  private readonly aero: HTMLElement[];
  private readonly contributions: HTMLElement[];
  private held = false;
  private remaining = 0;

  constructor() {
    this.root.innerHTML = `
      <header><strong>Wheel forces</strong><button type="button" aria-keyshortcuts="F">Hold · F</button>
        <button type="button" aria-keyshortcuts="V" aria-label="Close simulation overlay">×</button></header>
      <table>
        <thead><tr><th scope="col">Grip used</th>${["FL", "FR", "RL", "RR"].map(id =>
          `<th scope="col">${id}<i></i><b></b></th>`).join("")}</tr></thead>
        <tbody>${metrics.map(([label, unit]) =>
          `<tr><th scope="row">${label} <small>${unit}</small></th><td></td><td></td><td></td><td></td></tr>`).join("")}</tbody>
      </table>
      <section class="air-loads" aria-label="Aerodynamics">
        <div>${["Downforce N", "Drag N", "Front %", "DRS"].map(label =>
          `<span>${label}<b></b></span>`).join("")}</div>
        <div class="air-split" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="air-sources">${["Front wing", "Floor", "Rear wing"].map(label =>
          `<span>${label} <b></b></span>`).join("")}</div>
      </section>
      <div class="aid-readings" aria-label="Driving aid interventions">
        ${["TC cut", "Brake trim", "Steer trim", "ESC"].map(label =>
          `<span>${label}<b></b></span>`).join("")}
      </div>
      <footer>${["Yaw °/s", "Pitch °", "Roll °", "Brake %"].map(label =>
        `<span>${label}<b></b></span>`).join("")}</footer>`;
    this.columns = Array.from(this.root.querySelectorAll("thead th:not(:first-child)"));
    this.values = Array.from(this.root.querySelectorAll("td"));
    this.chassis = Array.from(this.root.querySelectorAll("footer b"));
    this.aids = Array.from(this.root.querySelectorAll(".aid-readings b"));
    this.aero = Array.from(this.root.querySelectorAll(".air-loads b"));
    this.contributions = Array.from(this.root.querySelectorAll(".air-split i"));
    this.hold = this.root.querySelector("button")!;
    this.hold.onclick = () => {
      this.freeze();
      // Keep Space available for braking after clicking the overlay.
      document.querySelector<HTMLCanvasElement>("#game")!.focus();
    };
    this.root.querySelector<HTMLButtonElement>("button:last-child")!.onclick = this.flip;
    this.toggle.addEventListener("click", this.flip);
    this.show(sessionStorage.getItem(preference) === "on");
  }

  private show(visible: boolean): void {
    this.root.hidden = !visible;
    this.toggle.setAttribute("aria-pressed", String(visible));
    this.toggle.querySelector("b")!.textContent = visible ? "On" : "Off";
    this.held = false;
    this.hold.textContent = "Hold · F";
    this.remaining = 0;
  }

  readonly flip = (): void => {
    this.show(this.root.hidden);
    sessionStorage.setItem(preference, this.root.hidden ? "off" : "on");
  };

  freeze(): void {
    if (this.root.hidden) return;
    this.held = !this.held;
    this.hold.textContent = this.held ? "Live · F" : "Hold · F";
    this.remaining = 0;
  }

  update(frame: VehicleFrame, dt: number): void {
    if (this.root.hidden || this.held) return;
    this.remaining -= dt;
    if (this.remaining > 0) return;
    this.remaining += 1 / 15;
    frame.wheels.forEach((w, i) => {
      const col = this.columns[i];
      const grip = w.gripLimit;
      const used = grip ? Math.hypot(w.contactForce, w.lateralForce) / grip : 0;
      const lock = w.slipRatio < -0.9 && frame.braking;
      col.dataset.state = !grip || lock ? "alert" : w.absActive || used > 0.94 ? "limit" : "normal";
      col.style.setProperty("--force-x", (grip ? 50 * w.lateralForce / grip : 0) + "%");
      col.style.setProperty("--force-y", (grip ? -50 * w.contactForce / grip : 0) + "%");
      col.querySelector("b")!.textContent = !grip ? "AIR" : lock ? "LOCK" : w.absActive ? "ABS" : Math.round(100 * used) + "%";
      const values = [w.normalLoad, w.slipRatio * 100, w.slipAngle * degrees, w.contactForce,
        w.lateralForce, Math.abs(w.brakeTorque), w.travel * 1000];
      values.forEach((value, row) => {
        this.values[row * 4 + i].textContent = row === 2 ? decimal(value) : String(Math.round(value));
      });
    });
    const a = frame.aero;
    this.aero[0].textContent = String(Math.round(a.downforce));
    this.aero[1].textContent = String(Math.round(Math.abs(a.axialForce)));
    this.aero[2].textContent = a.downforce > 1 ? decimal(100 * a.frontLoad / a.downforce) : "—";
    this.aero[3].textContent = a.flap > 0 ? Math.round(100 * a.flap) + "%" : a.drsArmed ? "ARMED" : "OFF";
    [a.frontWing, a.floor, a.rearWing].forEach((force, i) => {
      this.aero[4 + i].textContent = Math.round(force) + " N";
      this.contributions[i].style.width = (a.downforce > 1 ? 100 * force / a.downforce : 0) + "%";
    });
    [frame.tractionCut, frame.cornerBrakeReduction, frame.steeringReduction].forEach((value, i) => {
      this.aids[i].textContent = Math.round(100 * value) + "%";
    });
    const correction = frame.stabilityCorrection;
    this.aids[3].textContent = Math.abs(correction) < 0.01 ? "—" : correction > 0 ? "FR" : "FL";
    [frame.yawRate, frame.pitch, frame.roll, frame.brakePressure].forEach((value, i) => {
      this.chassis[i].textContent = i === 3 ? String(Math.round(value * 100)) : decimal(value * degrees);
    });
  }

  dispose(): void {
    this.toggle.removeEventListener("click", this.flip);
    this.root.replaceChildren();
  }
}
