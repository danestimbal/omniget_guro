let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, length: number, volume = 0.25, type: OscillatorType = "sine") {
  const ac = audio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t = ac.currentTime + start;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + length + 0.05);
}

/** Time is up: three rising bells. */
export function playAlarm() {
  [0, 0.35, 0.7].forEach((at, i) => tone(660 + i * 220, at, 0.6, 0.3, "triangle"));
  [1.3, 1.65, 2].forEach((at, i) => tone(660 + i * 220, at, 0.6, 0.3, "triangle"));
}

/** A short tick, for the spinning wheel and the name picker. */
export function playTick() {
  tone(1200, 0, 0.04, 0.08, "square");
}

/** A happy two-note sound for a winner. */
export function playWin() {
  tone(784, 0, 0.25, 0.25, "triangle");
  tone(1046, 0.18, 0.45, 0.25, "triangle");
}

/** A gentle warning for the noise meter. */
export function playShush() {
  tone(440, 0, 0.5, 0.2, "sine");
  tone(330, 0.3, 0.6, 0.2, "sine");
}
