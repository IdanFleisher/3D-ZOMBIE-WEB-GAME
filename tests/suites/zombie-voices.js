// Distant screeches and close groans produce a clean signal in both worlds and
// under the Blood Moon, and never play while suspended or after the ambient stops.
import {
  check, frame, game, hideZombies, pause, press, resume, run, sleep, startGame,
  state, theme, until, waitFor,
} from "/__lib/harness.js";

const { audio } = game;

// Only the zombie voices use a wave shaper, so counting them counts voices.
let voices = 0;
const createWaveShaper = BaseAudioContext.prototype.createWaveShaper;
BaseAudioContext.prototype.createWaveShaper = function count() {
  voices += 1;
  return createWaveShaper.call(this);
};

// Listen to whatever reaches the speakers.
let context;
let analyser;
const connect = AudioNode.prototype.connect;
AudioNode.prototype.connect = function tap(target, ...rest) {
  if (target === this.context.destination) {
    context = this.context;
    analyser = context.createAnalyser();
    connect.call(this, analyser);
  }
  return connect.call(this, target, ...rest);
};

// Screeches are 3 to 22 seconds apart; shorten the wait.
const nativeSetTimeout = window.setTimeout;
window.setTimeout = (callback, delay, ...args) => (
  nativeSetTimeout(callback, delay >= 3000 && delay <= 22000 ? 400 : delay, ...args)
);

async function voicesPlay(label, count) {
  const before = voices;
  const samples = new Float32Array(analyser.fftSize);
  let peak = 0;
  let finite = true;
  const played = await until(() => {
    analyser.getFloatTimeDomainData(samples);
    samples.forEach((sample) => {
      if (!Number.isFinite(sample)) finite = false;
      peak = Math.max(peak, Math.abs(sample));
    });
    return voices - before >= count && peak > 0.001;
  }, 60000);
  check(`${label}: voices play`, played, { voices: voices - before, peak });
  check(`${label}: the signal is valid`, finite);
}

async function voicesSilent(label) {
  const before = voices;
  await sleep(2600);
  check(label, voices === before, voices - before);
}

run(async () => {
  await startGame();
  hideZombies();
  await waitFor(() => context?.state === "running", "audio to run");
  await voicesPlay("maze screeches", 30);

  await pause();
  await waitFor(() => context.state === "suspended", "audio to suspend");
  await voicesSilent("no screeches while paused");
  await resume();
  await waitFor(() => context.state === "running", "audio to resume");
  await voicesPlay("screeches after resuming", 5);

  for (let index = 0; index < 10; index += 1) audio.play("groan", { pan: 0.5, vol: 0.7 });
  audio.play("groan");
  await voicesPlay("groans", 1);

  await pause();
  theme("forest");
  await resume();
  hideZombies();
  await waitFor(() => context.state === "running", "audio to resume in the forest");
  await voicesPlay("forest screeches", 30);

  const altar = state.altars[0];
  state.player.set(altar.group.position.x + 0.8, 1.45, altar.group.position.z);
  await waitFor(() => state.nearbyAltar, "altar prompt");
  press("KeyE");
  hideZombies();
  await frame();
  check("Blood Moon is active", state.bloodMoon.active);
  await voicesPlay("Blood Moon screeches", 30);

  hideZombies();
  audio.stopAmbient();
  await voicesSilent("no screeches or answers after the ambient stops");
  audio.startAmbient("maze");
  await voicesPlay("screeches after restarting the ambient", 5);
});
