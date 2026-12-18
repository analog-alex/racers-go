export interface NoiseBank {
  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
}

const cache = new WeakMap<BaseAudioContext, NoiseBank>();

/**
 * Generates and caches seeded 2-second loopable white, pink (Paul Kellet
 * 7-tap filter), and brown noise buffers per AudioContext. Ends are
 * crossfaded over 256 samples so loops never click.
 */
export function getNoiseBank(ctx: BaseAudioContext): NoiseBank {
  const existing = cache.get(ctx);
  if (existing) return existing;

  const length = Math.max(4096, Math.round(ctx.sampleRate * 2));
  const white = ctx.createBuffer(1, length, ctx.sampleRate);
  const pink = ctx.createBuffer(1, length, ctx.sampleRate);
  const brown = ctx.createBuffer(1, length, ctx.sampleRate);

  const wData = white.getChannelData(0);
  const pData = pink.getChannelData(0);
  const bData = brown.getChannelData(0);

  let state = 0x5a17f3c9;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1;
  };

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let brownAcc = 0;

  for (let i = 0; i < length; i += 1) {
    const w = next();
    wData[i] = w;

    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;

    brownAcc = (brownAcc + 0.02 * w) / 1.02;
    bData[i] = brownAcc * 3.2;
  }

  seamlessFade(wData);
  seamlessFade(pData);
  seamlessFade(bData);

  const bank: NoiseBank = { white, pink, brown };
  cache.set(ctx, bank);
  return bank;
}

function seamlessFade(data: Float32Array): void {
  const fade = Math.min(256, Math.floor(data.length / 8));
  for (let i = 0; i < fade; i += 1) {
    const t = i / fade;
    const endIdx = data.length - fade + i;
    data[endIdx] = data[endIdx] * (1 - t) + data[i] * t;
  }
}
