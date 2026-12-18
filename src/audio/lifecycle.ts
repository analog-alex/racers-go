export type AudioLifecycleState = "idle" | "running" | "paused" | "hushed" | "disposed";

/**
 * Pure state machine governing race audio lifecycle transitions so double
 * pauses, tab visibility changes, finishes, failures, and rapid restarts
 * cannot leave stuck drones or throw.
 */
export class AudioLifecycle {
  private state: AudioLifecycleState = "idle";
  private hidden = false;
  private paused = false;

  get current(): AudioLifecycleState {
    return this.state;
  }

  get isAudible(): boolean {
    return this.state === "running" && !this.hidden;
  }

  attach(): AudioLifecycleState {
    if (this.state === "disposed") return this.state;
    this.paused = false;
    this.state = "running";
    return this.state;
  }

  setPaused(paused: boolean): AudioLifecycleState {
    if (this.state === "disposed" || this.state === "idle" || this.state === "hushed") {
      return this.state;
    }
    this.paused = paused;
    this.state = paused ? "paused" : "running";
    return this.state;
  }

  setHidden(hidden: boolean): AudioLifecycleState {
    this.hidden = hidden;
    return this.state;
  }

  hush(): AudioLifecycleState {
    if (this.state === "disposed" || this.state === "idle") return this.state;
    this.paused = false;
    this.state = "hushed";
    return this.state;
  }

  detach(): AudioLifecycleState {
    if (this.state === "disposed") return this.state;
    this.paused = false;
    this.state = "idle";
    return this.state;
  }

  dispose(): AudioLifecycleState {
    this.paused = false;
    this.state = "disposed";
    return this.state;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isHidden(): boolean {
    return this.hidden;
  }
}
