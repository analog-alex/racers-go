import "./style.css";
import { getAudioEngine } from "./audio/AudioEngine";
import { AudioUI } from "./audio/AudioUI";
import { Game } from "./core/Game";
import { Input, connectedPad } from "./core/Input";
import { ControlMenu } from "./ui/ControlMenu";
import { getCircuit, type CircuitDefinition } from "./core/Circuit";
import { getCar, type CarDefinition } from "./core/Cars";
import { CarPreview } from "./scene/CarPreview";

const audio = getAudioEngine();
const audioUI = new AudioUI();
const input = new Input();
const controls = new ControlMenu(input);

const canvas = document.querySelector<HTMLCanvasElement>("#game");
const mainMenu = document.querySelector<HTMLElement>("#main-menu");
const mainStartButton = document.querySelector<HTMLButtonElement>("#main-start-button");
const carScreen = document.querySelector<HTMLElement>("#car-screen");
const circuitScreen = document.querySelector<HTMLElement>("#circuit-screen");
const startButton = document.querySelector<HTMLButtonElement>("#start-button");
const circuitMenuButton = document.querySelector<HTMLButtonElement>("#circuit-menu-button");
const circuitMainMenuButton = document.querySelector<HTMLButtonElement>("#circuit-main-menu-button");
const carCircuitButton = document.querySelector<HTMLButtonElement>("#car-circuit-button");
const briefingCarButton = document.querySelector<HTMLButtonElement>("#briefing-car-button");
const startScreen = document.querySelector<HTMLElement>("#start-screen");
const loading = document.querySelector<HTMLElement>("#loading");
const resumeButton = document.querySelector<HTMLButtonElement>("#resume-button");
const restartButton = document.querySelector<HTMLButtonElement>("#restart-button");
const mainMenuButton = document.querySelector<HTMLButtonElement>("#main-menu-button");
const failureRestartButton = document.querySelector<HTMLButtonElement>("#failure-restart-button");

if (!canvas || !mainMenu || !mainStartButton || !carScreen || !circuitScreen || !circuitMenuButton || !circuitMainMenuButton || !carCircuitButton || !briefingCarButton || !startButton || !startScreen || !loading || !resumeButton || !restartButton || !mainMenuButton || !failureRestartButton) {
  throw new Error("Game shell is incomplete");
}

const params = new URLSearchParams(location.search);
const selectedCarFromUrl = params.get("car");
const selectedCircuitFromUrl = params.get("circuit");
const selectedCarId = getCar(selectedCarFromUrl).id;
let selectedCircuit: CircuitDefinition | null = null;
let selectedCar: CarDefinition | null = null;
let game: Game | null = null;
let previewInstances: CarPreview[] = [];
let previewsCreated = false;
let previewLoadGeneration = 0;

const ensurePreviews = (): void => {
  if (previewsCreated) return;
  previewsCreated = true;
  const generation = ++previewLoadGeneration;
  previewInstances = [...document.querySelectorAll<HTMLCanvasElement>("[data-car-preview]")].map((previewCanvas) => {
    const preview = new CarPreview(previewCanvas, getCar(previewCanvas.dataset.carPreview ?? null));
    void preview.load().then(() => {
      if (generation === previewLoadGeneration && carScreen.classList.contains("visible") && document.visibilityState !== "hidden") {
        preview.start();
      }
    }).catch(() => {
      const label = previewCanvas.nextElementSibling;
      if (label) label.textContent = "Preview unavailable";
    });
    return preview;
  });
};

const stopPreviews = (): void => {
  previewLoadGeneration += 1;
  for (const preview of previewInstances) preview.stop();
};

const disposePreviews = (): void => {
  previewLoadGeneration += 1;
  for (const preview of previewInstances) preview.dispose();
  previewInstances = [];
  previewsCreated = false;
};

const setText = (selector: string, value: string): void => {
  const node = document.querySelector<HTMLElement>(selector);
  if (node) node.textContent = value;
};

const syncUrl = (): void => {
  const next = new URLSearchParams();
  if (selectedCar) next.set("car", selectedCar.id);
  if (selectedCircuit) next.set("circuit", selectedCircuit.id);
  const query = next.toString();
  history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}`);
};

const disposeGame = (): void => {
  game?.dispose();
  game = null;
};

const showScreen = (screen: HTMLElement): void => {
  for (const candidate of [mainMenu, carScreen, circuitScreen, startScreen]) {
    const isVisible = candidate === screen;
    candidate.classList.toggle("visible", isVisible);
    if (candidate === mainMenu) candidate.setAttribute("aria-hidden", String(!isVisible));
  }
  if (screen === carScreen) {
    ensurePreviews();
    if (document.visibilityState !== "hidden") for (const preview of previewInstances) preview.start();
    audio.garagePreview();
  } else {
    stopPreviews();
  }
};

const openMainMenu = (): void => {
  disposeGame();
  selectedCar = null;
  selectedCircuit = null;
  document.body.dataset.car = "";
  document.body.dataset.circuit = "";
  syncUrl();
  showScreen(mainMenu);
};

const openCircuitSelection = (): void => {
  disposeGame();
  selectedCar = null;
  selectedCircuit = null;
  document.body.dataset.car = "";
  document.body.dataset.circuit = "";
  syncUrl();
  showScreen(circuitScreen);
};

const openCarSelection = (circuit: CircuitDefinition | null = selectedCircuit): void => {
  if (!circuit) {
    openCircuitSelection();
    return;
  }
  disposeGame();
  selectedCar = null;
  selectedCircuit = circuit;
  document.body.dataset.car = "";
  document.body.dataset.circuit = circuit.id;
  syncUrl();
  setText("#garage-track", circuit.name);
  showScreen(carScreen);
};

const openStage = (circuit: CircuitDefinition): void => {
  const car = selectedCar ?? getCar("formula");
  selectedCar = car;
  selectedCircuit = circuit;
  syncUrl();
  document.body.dataset.car = car.id;
  document.body.dataset.circuit = circuit.id;
  startScreen.dataset.car = car.id;
  startScreen.dataset.circuit = circuit.id;
  setText("#selected-car-label", `${car.name} / ${car.category}`);
  setText("#start-kicker", `Racers / ${circuit.code} — ${circuit.discipline}`);
  setText("#hero-title", circuit.title);
  setText("#hero-accent", circuit.titleAccent);
  setText("#hero-tagline", circuit.tagline);
  setText("#stamp-code", circuit.code);
  setText("#stamp-region", circuit.region.toUpperCase());
  setText("#stamp-meta", `${circuit.distance} · ${circuit.surface} · ${circuit.condition}`);
  setText("#secondary-control-label", "Brake");
  setText("#control-tip-label", "Brake");
  showScreen(startScreen);
  loading.classList.add("visible");
  stopPreviews();
  disposeGame();
  const nextGame = new Game(canvas, circuit, car, input);
  game = nextGame;
  startButton.disabled = true;
  void nextGame.load().then(() => {
    if (game === nextGame) startButton.disabled = false;
  }).catch((error) => {
    if (game !== nextGame) return;
    console.error("Unable to load race assets.", error);
    setText("#hero-tagline", "Couldn't load the race. Choose a car to try again.");
  }).finally(() => {
    if (game === nextGame) loading.classList.remove("visible");
  });
};

document.querySelectorAll<HTMLButtonElement>("[data-car]").forEach((button) => {
  button.addEventListener("click", () => {
    audio.unlock();
    audio.uiSelect();
    const car = getCar(button.dataset.car ?? null);
    if (selectedCircuit) {
      selectedCar = car;
      openStage(selectedCircuit);
    }
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-circuit]").forEach((button) => {
  button.addEventListener("click", () => {
    audio.unlock();
    audio.uiSelect();
    openCarSelection(getCircuit(button.dataset.circuit ?? null));
  });
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") stopPreviews();
  else if (carScreen.classList.contains("visible")) {
    for (const preview of previewInstances) preview.start();
  }
});
globalThis.addEventListener("pagehide", () => {
  disposeGame();
  disposePreviews();
  audioUI.dispose();
  controls.dispose();
  input.dispose();
  audio.shutdown();
}, { once: true });

if (selectedCircuitFromUrl) {
  selectedCar = getCar(selectedCarId);
  openStage(getCircuit(selectedCircuitFromUrl));
} else if (selectedCarFromUrl) {
  openCircuitSelection();
}

mainStartButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiSelect();
  openCircuitSelection();
});
globalThis.addEventListener("keydown", (event) => {
  if (controls.dialog.open || (event.target as HTMLElement)?.closest("button")) return;
  if (event.key === "Enter" && mainMenu.classList.contains("visible")) {
    event.preventDefault();
    audio.unlock();
    audio.uiSelect();
    openCircuitSelection();
  }
});
startButton.addEventListener("click", () => {
  if (!game) return;
  if (input.settings.device === "controller" && !connectedPad()) {
    controls.open();
    return;
  }
  audio.unlock();
  audio.uiLaunch();
  startScreen.classList.add("leaving");
  globalThis.setTimeout(() => startScreen.classList.remove("visible", "leaving"), 650);
  game.start();
});

circuitMenuButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiBack();
  openCircuitSelection();
});
circuitMainMenuButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiBack();
  openMainMenu();
});
carCircuitButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiBack();
  openCircuitSelection();
});
briefingCarButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiBack();
  openCarSelection();
});

resumeButton.addEventListener("click", () => game?.resume());
restartButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiReset();
  if (selectedCircuit && selectedCar) location.assign(`${location.pathname}?car=${selectedCar.id}&circuit=${selectedCircuit.id}`);
});
mainMenuButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiBack();
  location.assign(location.pathname);
});
failureRestartButton.addEventListener("click", () => {
  audio.unlock();
  audio.uiReset();
  if (selectedCircuit && selectedCar) location.assign(`${location.pathname}?car=${selectedCar.id}&circuit=${selectedCircuit.id}`);
});
