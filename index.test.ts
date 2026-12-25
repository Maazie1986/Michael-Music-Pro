import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FX_PARAMS,
  ENGINE_PROFILERS,
  ENGINE_PROFILER_LIST,
  SCALES,
  blendPromptProfiles,
  buildChordVoicing,
  clampParam,
  createDistortionCurve,
  cutoffHzToNormalized,
  encodeWavBuffer,
  floatToInt16Interleaved,
  generateMotifPhrase,
  getEngineProfiler,
  getFormantFrequencies,
  getNextSection,
  getSectionEnergy,
  midiToFreq,
  normalizedToCutoffHz,
  resolveGenreProfile,
  WebAudioSynthEngine,
  resolveServerEngineConfig,
  sanitizeFxParams,
} from './index';

test('midiToFreq computes accurate standard pitch frequencies', () => {
  assert.ok(Math.abs(midiToFreq(69) - 440) < 1e-6);
  assert.ok(Math.abs(midiToFreq(57) - 220) < 1e-6);
  assert.ok(Math.abs(midiToFreq(81) - 880) < 1e-6);
});

test('clampParam handles finite bounds and non-finite fallback', () => {
  assert.equal(clampParam(50, 0, 100, 10), 50);
  assert.equal(clampParam(-5, 0, 100, 10), 0);
  assert.equal(clampParam(250, 0, 100, 10), 100);
  assert.equal(clampParam(Number.NaN, 0, 100, 10), 10);
  assert.equal(clampParam(Number.POSITIVE_INFINITY, 0, 100, 10), 10);
});

test('normalized cutoff frequency conversion is monotonic and reversible', () => {
  const low = normalizedToCutoffHz(0);
  const mid = normalizedToCutoffHz(0.5);
  const high = normalizedToCutoffHz(1);

  assert.equal(low, 80);
  assert.equal(high, 18000);
  assert.ok(mid > low && mid < high);

  const back = cutoffHzToNormalized(mid);
  assert.ok(Math.abs(back - 0.5) < 0.01);
});

test('ENGINE_PROFILERS registry contains 8 valid profilers mapping to supported server modes', () => {
  assert.equal(ENGINE_PROFILER_LIST.length, 8);
  const validServerModes = new Set(['QUALITY', 'DIVERSITY', 'VOCALIZATION']);
  for (const prof of ENGINE_PROFILER_LIST) {
    assert.ok(prof.label.length > 0);
    assert.ok(prof.shortTag.length > 0);
    assert.ok(prof.description.length > 10);
    assert.ok(validServerModes.has(prof.serverMode));
    assert.ok(prof.defaultDensity >= 0 && prof.defaultDensity <= 1);
    assert.ok(prof.defaultBrightness >= 0 && prof.defaultBrightness <= 1);
    assert.ok(prof.sidechainDepth >= 0 && prof.sidechainDepth <= 0.9);
  }
  assert.equal(getEngineProfiler('UNKNOWN_ID').id, ENGINE_PROFILERS.QUALITY.id);
  assert.equal(getEngineProfiler('EUPHORIC').id, 'EUPHORIC');
});

test('resolveServerEngineConfig maps custom profilers with density and brightness clamped', () => {
  const euphoric = resolveServerEngineConfig({
    temperature: 1.05,
    topK: 42.4,
    guidance: 4.6,
    density: 1.4,
    brightness: -0.2,
    musicGenerationMode: 'EUPHORIC',
    seed: 123.9,
  });
  assert.equal(euphoric.musicGenerationMode, 'QUALITY');
  assert.equal(euphoric.topK, 42);
  assert.equal(euphoric.density, 1);
  assert.equal(euphoric.brightness, 0);
  assert.equal(euphoric.seed, 123);

  const energetic = resolveServerEngineConfig({
    temperature: 1.25,
    topK: 56,
    guidance: 4.1,
    musicGenerationMode: 'ENERGETIC',
    seed: 0,
  });
  assert.equal(energetic.musicGenerationMode, 'DIVERSITY');
  assert.equal(energetic.density, ENGINE_PROFILERS.ENERGETIC.defaultDensity);
  assert.equal(energetic.brightness, ENGINE_PROFILERS.ENERGETIC.defaultBrightness);

  const vocal = resolveServerEngineConfig({
    temperature: 1.0,
    topK: 38,
    guidance: 4.3,
    musicGenerationMode: 'VOCALIZATION',
    seed: 7,
  });
  assert.equal(vocal.musicGenerationMode, 'VOCALIZATION');
});

test('buildChordVoicing produces sorted triad, 7th, and 9th voicings', () => {
  const triad = buildChordVoicing(45, SCALES.minor, 0, 3);
  const seventh = buildChordVoicing(45, SCALES.minor, 0, 4);
  const ninth = buildChordVoicing(45, SCALES.dorian, 2, 5);

  assert.equal(triad.length, 3);
  assert.equal(seventh.length, 4);
  assert.equal(ninth.length, 5);
  assert.ok(triad[0] < triad[1] && triad[1] < triad[2]);
  assert.ok(ninth[0] <= ninth[1] && ninth[3] <= ninth[4]);
});

test('song section energy and arrangement cycling obey evolution style', () => {
  const build = getSectionEnergy('build', 'anthem');
  const drop = getSectionEnergy('drop', 'anthem');
  const brk = getSectionEnergy('break', 'anthem');

  assert.equal(build.hasRiser, true);
  assert.equal(drop.hasImpact, true);
  assert.ok(drop.drumScale > brk.drumScale);
  assert.ok(brk.padScale > drop.padScale);

  assert.equal(getNextSection('intro', 'dynamic'), 'groove');
  assert.equal(getNextSection('groove', 'dynamic'), 'build');
  assert.equal(getNextSection('build', 'dynamic'), 'drop');
  assert.equal(getNextSection('drop', 'dynamic'), 'break');
  assert.equal(getNextSection('break', 'dynamic'), 'intro');
  assert.equal(getNextSection('build', 'steady'), 'groove');
});

test('generateMotifPhrase is deterministic for identical seeded PRNG state', () => {
  const makeRng = (s: number) => {
    let x = s >>> 0;
    return () => {
      x = (x + 0x6d2b79f5) >>> 0;
      let t = Math.imul(x ^ (x >>> 15), 1 | x);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const a = generateMotifPhrase(makeRng(42), 0.75, 0.5, 45);
  const b = generateMotifPhrase(makeRng(42), 0.75, 0.5, 45);
  assert.equal(a.length, 16);
  assert.deepEqual(a, b);
  assert.ok(a.some((n) => n !== null));
});

test('getFormantFrequencies returns ascending vowel formant triplets', () => {
  for (const vowel of ['a', 'e', 'i', 'o', 'u'] as const) {
    const [f1, f2, f3] = getFormantFrequencies(vowel);
    assert.ok(f1 > 200 && f1 < f2 && f2 < f3);
  }
});

test('sanitizeFxParams clamps out-of-range values and guards filter topology', () => {
  const result = sanitizeFxParams({
    filterType: 'invalid' as never,
    filterCutoff: 99999,
    filterResonance: 0.01,
    drive: 5,
    delayTime: -1,
    delayFeedback: 0.99,
    delayMix: -0.5,
    reverbMix: 2,
    masterVolume: 5,
    bpmOverride: 400,
  });

  assert.equal(result.filterType, DEFAULT_FX_PARAMS.filterType);
  assert.equal(result.filterCutoff, 18000);
  assert.equal(result.filterResonance, 0.5);
  assert.equal(result.drive, 1);
  assert.equal(result.delayTime, 0.05);
  assert.equal(result.delayFeedback, 0.85);
  assert.equal(result.delayMix, 0);
  assert.equal(result.reverbMix, 1);
  assert.equal(result.masterVolume, 1.2);
  assert.equal(result.bpmOverride, 190);

  const cleared = sanitizeFxParams({ bpmOverride: null }, result);
  assert.equal(cleared.bpmOverride, null);
});

test('createDistortionCurve produces linear pass-through at zero drive and soft saturation at high drive', () => {
  const clean = createDistortionCurve(0, 129);
  assert.equal(clean.length, 129);
  assert.ok(Math.abs(clean[0] + 1) < 1e-4);
  assert.ok(Math.abs(clean[64]) < 1e-4);
  assert.ok(Math.abs(clean[128] - 1) < 1e-4);

  const driven = createDistortionCurve(0.85, 129);
  assert.ok(driven[96] > clean[96]);
  assert.ok(driven[32] < clean[32]);
  assert.ok(Math.abs(driven[128] - 1) < 1e-3);
});

test('resolveGenreProfile matches exact genres, semantic keywords, and fallback', () => {
  assert.equal(resolveGenreProfile('Trance').name, 'Trance');
  assert.equal(resolveGenreProfile('drum & bass').bpm, 172);
  assert.equal(resolveGenreProfile('dreamy dark ambient space').name, 'Ambient Pads');
  assert.equal(resolveGenreProfile('80s retro neon synth').name, 'Synthwave');
  assert.equal(resolveGenreProfile('heavy industrial metal').name, 'Industrial Rock');
  assert.equal(resolveGenreProfile('').name, 'Synthwave');
});

test('blendPromptProfiles blends weighted genres including vocal level', () => {
  const tranceOnly = blendPromptProfiles([{ text: 'Trance', weight: 1 }]);
  assert.equal(tranceOnly.bpm, 138);
  assert.equal(tranceOnly.kickPattern.length, 16);

  const ambientOnly = blendPromptProfiles([{ text: 'Ambient Pads', weight: 1 }]);
  assert.equal(ambientOnly.bpm, 70);

  const mixed = blendPromptProfiles([
    { text: 'Trance', weight: 1 },
    { text: 'Ambient Pads', weight: 1 },
  ]);
  assert.ok(mixed.bpm > ambientOnly.bpm && mixed.bpm < tranceOnly.bpm);
  assert.ok(mixed.reverbMix > tranceOnly.reverbMix && mixed.reverbMix < ambientOnly.reverbMix);
  assert.ok(mixed.vocalLevel > tranceOnly.vocalLevel && mixed.vocalLevel < ambientOnly.vocalLevel);

  const zeroFiltered = blendPromptProfiles([
    { text: 'Hardcore', weight: 0 },
    { text: 'Ambient Pads', weight: 1.5 },
  ]);
  assert.equal(zeroFiltered.bpm, 70);
});

test('floatToInt16Interleaved and encodeWavBuffer produce valid stereo WAV output', () => {
  const left = new Float32Array([0, 0.5, -0.5, 1.5]);
  const right = new Float32Array([0, -0.5, 0.5, -1.5]);
  const pcm = floatToInt16Interleaved(left, right);
  assert.equal(pcm.byteLength, 16);

  const int16 = new Int16Array(pcm.buffer);
  assert.equal(int16[0], 0);
  assert.equal(int16[6], 0x7fff);
  assert.equal(int16[7], -0x8000);

  const wav = encodeWavBuffer([pcm], 48000, 2, 16);
  assert.equal(wav.byteLength, 44 + 16);
  const view = new DataView(wav);
  const tag = (o: number) =>
    String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));

  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(tag(12), 'fmt ');
  assert.equal(tag(36), 'data');
  assert.equal(view.getUint32(4, true), 36 + 16);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint32(40, true), 16);
});

test('WebAudioSynthEngine automatically bypasses failing optional FX nodes and still updates FX safely', () => {
  const mkParam = (v = 1) => ({
    value: v,
    setTargetAtTime() {},
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const mkNode = () => ({
    gain: mkParam(1),
    frequency: mkParam(1000),
    Q: mkParam(1),
    delayTime: mkParam(0.2),
    type: 'lowpass',
    fftSize: 256,
    smoothingTimeConstant: 0.8,
    connect(target: unknown) {
      return target;
    },
    disconnect() {},
  });

  const mockCtx = {
    sampleRate: 48000,
    currentTime: 0,
    state: 'running',
    destination: mkNode(),
    createGain: mkNode,
    createAnalyser: mkNode,
    createBuffer: (_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    }),
    createBiquadFilter: () => {
      throw new Error('filter unsupported');
    },
    createWaveShaper: () => {
      throw new Error('waveshaper unsupported');
    },
    createDelay: () => {
      throw new Error('delay unsupported');
    },
    createConvolver: () => {
      throw new Error('convolver out of memory');
    },
    createDynamicsCompressor: () => {
      throw new Error('compressor unsupported');
    },
    resume: async () => {},
  } as unknown as AudioContext;

  const engine = new WebAudioSynthEngine(mockCtx);
  const bypassed = engine.getBypassedStages();
  assert.deepEqual(bypassed, ['filter', 'drive', 'delay', 'reverb', 'limiter']);
  assert.deepEqual(engine.getSnapshot().bypassedStages, bypassed);

  const updated = engine.setFxParams({ filterCutoff: 600, drive: 0.9, delayMix: 0.8, reverbMix: 0.9, masterVolume: 0.7 });
  assert.equal(updated.filterCutoff, 600);
  assert.equal(updated.masterVolume, 0.7);
  engine.dispose();
});

