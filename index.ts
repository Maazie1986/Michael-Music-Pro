/**
 * Web Audio API Real-Time Synthesis, Filter & Effects Engine
 *
 * Provides:
 *  - Enhanced Active Engine Profiler registry (8 curated sonic profilers that shape
 *    both the local Web Audio synthesis engine and live Gemini Lyria stream configs).
 *  - Real-time multi-voice synthesizer with dynamic song-section arrangement
 *    (intro -> groove -> build -> drop -> break), kick-triggered sidechain ducking,
 *    stereo-spread 7th/9th pad voicings, motif-based melody generation, formant
 *    vocal/choir synthesis, acid bass sweeps, risers, and drum fills.
 *  - Master real-time signal processing rack:
 *      Input Bus (external stream + internal synth)
 *        -> Biquad Filter (lowpass / highpass / bandpass / notch) with smoothed automation
 *        -> Parallel Soft-Clip Saturation / Drive WaveShaper
 *        -> Stereo Ping-Pong Delay with damped feedback loop & wet/dry mix
 *        -> Algorithmic Convolution Reverb (procedural velvet-noise stereo IR) & wet/dry mix
 *        -> Master Gain
 *        -> Brickwall Dynamics Compressor / Limiter
 *        -> FFT AnalyserNode
 *        -> Destination (+ optional stereo PCM recorder tap)
 *  - Pure, framework-agnostic math, profiler mapping, harmony, arrangement, and WAV helpers.
 */

export type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'notch';
export type AudioSourceMode = 'auto' | 'synth' | 'stream';
export type ServerMusicMode = 'QUALITY' | 'DIVERSITY' | 'VOCALIZATION';
export type MusicMode =
  | 'QUALITY'
  | 'DIVERSITY'
  | 'CINEMATIC'
  | 'VOCALIZATION'
  | 'EUPHORIC'
  | 'HYPNOTIC'
  | 'LOFI_WARM'
  | 'ENERGETIC';
export type PlaybackStatus = 'stopped' | 'loading' | 'playing';
export type SongSection = 'intro' | 'groove' | 'build' | 'drop' | 'break';
export type EvolutionStyle = 'steady' | 'dynamic' | 'cinematic' | 'anthem' | 'hypnotic' | 'chaotic';
export type VowelName = 'a' | 'e' | 'i' | 'o' | 'u';

export interface EngineProfilerPreset {
  id: MusicMode;
  label: string;
  shortTag: string;
  description: string;
  /** Mapped enum value supported by server.ts / Lyria MusicGenerationMode */
  serverMode: ServerMusicMode;
  defaultTemperature: number;
  defaultGuidance: number;
  defaultTopK: number;
  defaultDensity: number;
  defaultBrightness: number;
  /** Kick-to-music sidechain ducking depth (0..0.9) */
  sidechainDepth: number;
  /** Multipliers applied to real-time synthesizer layers */
  drumMult: number;
  bassMult: number;
  padMult: number;
  arpMult: number;
  /** Formant vocal/choir layer gain multiplier (0..1.4) */
  vocalMult: number;
  /** Subtle tonal shaping biases applied relative to genre defaults */
  filterCutoffBias: number;
  resonanceBias: number;
  driveBias: number;
  delayBias: number;
  reverbBias: number;
  evolutionStyle: EvolutionStyle;
  /** Chord extension preference: triads, 7ths, or lush 9ths */
  chordRichness: 3 | 4 | 5;
  /** Tape/analog subtle pitch drift in cents */
  analogDriftCents: number;
}

export interface SynthFxParams {
  filterType: FilterType;
  filterCutoff: number;
  filterResonance: number;
  drive: number;
  delayTime: number;
  delayFeedback: number;
  delayMix: number;
  reverbMix: number;
  masterVolume: number;
  bpmOverride: number | null;
}

export interface SynthEngineConfig {
  temperature: number;
  topK: number;
  guidance: number;
  density?: number;
  brightness?: number;
  musicGenerationMode: MusicMode | string;
  seed: number;
  autoArrange?: boolean;
}

export interface PromptInput {
  promptId?: string;
  text: string;
  weight: number;
  color?: string;
}

export interface GenreProfile {
  name: string;
  bpm: number;
  rootMidi: number;
  scale: keyof typeof SCALES;
  swing: number;
  kickDensity: number;
  snareDensity: number;
  hatDensity: number;
  bassLevel: number;
  padLevel: number;
  arpLevel: number;
  vocalLevel: number;
  brightness: number;
  resonance: number;
  drive: number;
  delayMix: number;
  reverbMix: number;
  waveform: OscillatorType;
  bassWaveform: OscillatorType;
  kickPattern: readonly number[];
  snarePattern: readonly number[];
  hatPattern: readonly number[];
  bassPattern: readonly number[];
}

export interface BlendedSynthProfile {
  bpm: number;
  rootMidi: number;
  scale: keyof typeof SCALES;
  scaleIntervals: readonly number[];
  swing: number;
  kickDensity: number;
  snareDensity: number;
  hatDensity: number;
  bassLevel: number;
  padLevel: number;
  arpLevel: number;
  vocalLevel: number;
  brightness: number;
  resonance: number;
  drive: number;
  delayMix: number;
  reverbMix: number;
  waveform: OscillatorType;
  bassWaveform: OscillatorType;
  kickPattern: number[];
  snarePattern: number[];
  hatPattern: number[];
  bassPattern: number[];
}

export interface SectionEnergy {
  section: SongSection;
  drumScale: number;
  bassScale: number;
  padScale: number;
  arpScale: number;
  vocalScale: number;
  filterOpenness: number;
  /** True when snare roll / tension riser should fire on final bar */
  hasRiser: boolean;
  /** True on crash impact step 0 when entering drop */
  hasImpact: boolean;
  barsInSection: number;
}

export interface MotifStep {
  degreeOffset: number;
  octaveOffset: number;
  velocity: number;
  lengthBeats: number;
}

export interface EngineSnapshot {
  isPlaying: boolean;
  isRecording: boolean;
  activeBpm: number;
  currentStep: number;
  currentBar: number;
  currentSection: SongSection;
  profiler: EngineProfilerPreset;
  fx: SynthFxParams;
  sampleRate: number;
  recordedFrames: number;
  bypassedStages: string[];
}

export interface AudioEngineCallbacks {
  onRecordingChunk?: (pcmInt16Bytes: Uint8Array) => void;
  onRecordingDone?: (totalFrames: number) => void;
  onStep?: (step: number, bar: number, section: SongSection) => void;
  onSectionChange?: (section: SongSection) => void;
}

// ---------------------------------------------------------------------------
// Active Engine Profilers Registry
// ---------------------------------------------------------------------------

export const ENGINE_PROFILERS: Readonly<Record<MusicMode, EngineProfilerPreset>> = Object.freeze({
  QUALITY: {
    id: 'QUALITY',
    label: 'Production Grade',
    shortTag: 'BALANCED',
    description: 'Clean studio mastering, tight groove, crisp punch & balanced stereo depth.',
    serverMode: 'QUALITY',
    defaultTemperature: 1.1,
    defaultGuidance: 4.0,
    defaultTopK: 40,
    defaultDensity: 0.72,
    defaultBrightness: 0.65,
    sidechainDepth: 0.35,
    drumMult: 1.0,
    bassMult: 1.0,
    padMult: 1.0,
    arpMult: 1.0,
    vocalMult: 0.25,
    filterCutoffBias: 1.0,
    resonanceBias: 0,
    driveBias: 0,
    delayBias: 0,
    reverbBias: 0,
    evolutionStyle: 'dynamic',
    chordRichness: 4,
    analogDriftCents: 1.5,
  },
  DIVERSITY: {
    id: 'DIVERSITY',
    label: 'Experimental',
    shortTag: 'EVOLVING',
    description: 'Polyrhythmic phrasing, adventurous harmonies & rapid melodic mutations.',
    serverMode: 'DIVERSITY',
    defaultTemperature: 1.45,
    defaultGuidance: 3.1,
    defaultTopK: 72,
    defaultDensity: 0.8,
    defaultBrightness: 0.74,
    sidechainDepth: 0.28,
    drumMult: 0.95,
    bassMult: 0.92,
    padMult: 0.9,
    arpMult: 1.28,
    vocalMult: 0.4,
    filterCutoffBias: 1.12,
    resonanceBias: 1.0,
    driveBias: 0.06,
    delayBias: 0.14,
    reverbBias: 0.08,
    evolutionStyle: 'chaotic',
    chordRichness: 5,
    analogDriftCents: 4,
  },
  CINEMATIC: {
    id: 'CINEMATIC',
    label: 'Cinematic Master',
    shortTag: 'WIDE',
    description: 'Sweeping orchestral chords, cathedral space, sub-bass swells & poised phrasing.',
    serverMode: 'QUALITY',
    defaultTemperature: 0.85,
    defaultGuidance: 5.0,
    defaultTopK: 32,
    defaultDensity: 0.52,
    defaultBrightness: 0.52,
    sidechainDepth: 0.12,
    drumMult: 0.62,
    bassMult: 0.82,
    padMult: 1.45,
    arpMult: 0.75,
    vocalMult: 0.68,
    filterCutoffBias: 0.86,
    resonanceBias: -0.4,
    driveBias: -0.05,
    delayBias: 0.12,
    reverbBias: 0.3,
    evolutionStyle: 'cinematic',
    chordRichness: 5,
    analogDriftCents: 3,
  },
  VOCALIZATION: {
    id: 'VOCALIZATION',
    label: 'Vocal Modeling',
    shortTag: 'FORMANT',
    description: 'Expressive formant choir & vowel-morphing lead floating over warm harmonies.',
    serverMode: 'VOCALIZATION',
    defaultTemperature: 1.0,
    defaultGuidance: 4.3,
    defaultTopK: 38,
    defaultDensity: 0.6,
    defaultBrightness: 0.58,
    sidechainDepth: 0.25,
    drumMult: 0.78,
    bassMult: 0.82,
    padMult: 1.12,
    arpMult: 0.68,
    vocalMult: 1.35,
    filterCutoffBias: 0.94,
    resonanceBias: 0.2,
    driveBias: -0.02,
    delayBias: 0.15,
    reverbBias: 0.24,
    evolutionStyle: 'dynamic',
    chordRichness: 4,
    analogDriftCents: 4.5,
  },
  EUPHORIC: {
    id: 'EUPHORIC',
    label: 'Euphoric Anthem',
    shortTag: 'ANTHEM',
    description: 'Festival build-ups, big sidechain supersaw stacks & bright soaring leads.',
    serverMode: 'QUALITY',
    defaultTemperature: 1.05,
    defaultGuidance: 4.6,
    defaultTopK: 42,
    defaultDensity: 0.86,
    defaultBrightness: 0.86,
    sidechainDepth: 0.72,
    drumMult: 1.12,
    bassMult: 1.08,
    padMult: 1.32,
    arpMult: 1.22,
    vocalMult: 0.55,
    filterCutoffBias: 1.25,
    resonanceBias: 0.5,
    driveBias: 0.08,
    delayBias: 0.12,
    reverbBias: 0.16,
    evolutionStyle: 'anthem',
    chordRichness: 4,
    analogDriftCents: 2.5,
  },
  HYPNOTIC: {
    id: 'HYPNOTIC',
    label: 'Hypnotic Club',
    shortTag: 'DEEP',
    description: 'Rolling low-end pulse, resonant acid motifs, heavy ducking & late-night haze.',
    serverMode: 'QUALITY',
    defaultTemperature: 0.9,
    defaultGuidance: 4.2,
    defaultTopK: 28,
    defaultDensity: 0.78,
    defaultBrightness: 0.42,
    sidechainDepth: 0.68,
    drumMult: 1.08,
    bassMult: 1.18,
    padMult: 0.72,
    arpMult: 0.92,
    vocalMult: 0.15,
    filterCutoffBias: 0.72,
    resonanceBias: 2.2,
    driveBias: 0.14,
    delayBias: 0.18,
    reverbBias: 0.1,
    evolutionStyle: 'hypnotic',
    chordRichness: 3,
    analogDriftCents: 1.2,
  },
  LOFI_WARM: {
    id: 'LOFI_WARM',
    label: 'Analog Tape Warmth',
    shortTag: 'VINTAGE',
    description: 'Lush 9th chords, gentle tape pitch drift, rolled-off highs & cozy swung pocket.',
    serverMode: 'QUALITY',
    defaultTemperature: 0.98,
    defaultGuidance: 3.6,
    defaultTopK: 34,
    defaultDensity: 0.5,
    defaultBrightness: 0.34,
    sidechainDepth: 0.22,
    drumMult: 0.82,
    bassMult: 0.88,
    padMult: 1.22,
    arpMult: 0.65,
    vocalMult: 0.42,
    filterCutoffBias: 0.56,
    resonanceBias: -0.3,
    driveBias: 0.16,
    delayBias: 0.08,
    reverbBias: 0.18,
    evolutionStyle: 'steady',
    chordRichness: 5,
    analogDriftCents: 11,
  },
  ENERGETIC: {
    id: 'ENERGETIC',
    label: 'Peak-Time Drive',
    shortTag: 'MAX',
    description: 'Punchy compressed drums, aggressive acid sweeps, snare fills & relentless motion.',
    serverMode: 'DIVERSITY',
    defaultTemperature: 1.25,
    defaultGuidance: 4.1,
    defaultTopK: 56,
    defaultDensity: 0.96,
    defaultBrightness: 0.8,
    sidechainDepth: 0.76,
    drumMult: 1.2,
    bassMult: 1.22,
    padMult: 0.85,
    arpMult: 1.32,
    vocalMult: 0.2,
    filterCutoffBias: 1.18,
    resonanceBias: 1.8,
    driveBias: 0.24,
    delayBias: 0.08,
    reverbBias: -0.05,
    evolutionStyle: 'anthem',
    chordRichness: 3,
    analogDriftCents: 1.8,
  },
});

export const ENGINE_PROFILER_LIST: readonly EngineProfilerPreset[] = Object.freeze([
  ENGINE_PROFILERS.QUALITY,
  ENGINE_PROFILERS.EUPHORIC,
  ENGINE_PROFILERS.HYPNOTIC,
  ENGINE_PROFILERS.CINEMATIC,
  ENGINE_PROFILERS.VOCALIZATION,
  ENGINE_PROFILERS.LOFI_WARM,
  ENGINE_PROFILERS.ENERGETIC,
  ENGINE_PROFILERS.DIVERSITY,
]);

export const SONG_SECTIONS: readonly SongSection[] = Object.freeze([
  'intro',
  'groove',
  'build',
  'drop',
  'break',
]);

// ---------------------------------------------------------------------------
// Pure Constants & Musical Data
// ---------------------------------------------------------------------------

export const DEFAULT_FX_PARAMS: Readonly<SynthFxParams> = Object.freeze({
  filterType: 'lowpass',
  filterCutoff: 11500,
  filterResonance: 1.4,
  drive: 0.08,
  delayTime: 0.375,
  delayFeedback: 0.36,
  delayMix: 0.24,
  reverbMix: 0.28,
  masterVolume: 0.85,
  bpmOverride: null,
});

export const VALID_FILTER_TYPES: readonly FilterType[] = [
  'lowpass',
  'highpass',
  'bandpass',
  'notch',
];

export const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  pentatonicMinor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
} as const;

const CHORD_PROGRESSIONS: readonly (readonly number[])[] = [
  [0, 5, 2, 6], // i - VI - III - VII (anthemic)
  [0, 3, 5, 4], // i - iv - VI - v (deep emotional)
  [0, 4, 5, 3], // I - V - vi - IV (uplifting)
  [0, 2, 5, 4], // i - III - VI - v (cinematic)
  [0, 6, 5, 6], // i - VII - VI - VII (driving club)
  [0, 1, 4, 3], // harmonic tension/phrygian feel
];

/** Standard acoustic vowel formant center frequencies (Hz) [F1, F2, F3] */
const VOWEL_FORMANTS: Readonly<Record<VowelName, readonly [number, number, number]>> = {
  a: [730, 1090, 2440],
  e: [530, 1840, 2480],
  i: [300, 2290, 3010],
  o: [570, 840, 2410],
  u: [320, 870, 2240],
};

const VOWEL_CYCLE: readonly VowelName[] = ['a', 'e', 'o', 'u', 'i'];

const PATTERN_FOUR_ON_FLOOR = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] as const;
const PATTERN_BACKBEAT_SNARE = [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0] as const;
const PATTERN_OFFBEAT_HAT = [0.25, 0, 0.85, 0, 0.25, 0, 0.85, 0, 0.25, 0, 0.85, 0, 0.25, 0, 0.9, 0.35] as const;
const PATTERN_16TH_HAT = [0.7, 0.25, 0.8, 0.3, 0.7, 0.25, 0.85, 0.35, 0.7, 0.25, 0.8, 0.3, 0.75, 0.35, 0.9, 0.45] as const;
const PATTERN_ROLLING_BASS = [0, 0.85, 0.75, 0.9, 0, 0.85, 0.75, 0.9, 0, 0.85, 0.75, 0.9, 0, 0.85, 0.8, 0.95] as const;
const PATTERN_SYNCOPATED_BASS = [0.95, 0, 0, 0.7, 0, 0, 0.85, 0, 0.8, 0, 0.65, 0, 0, 0.75, 0, 0.5] as const;
const PATTERN_DNB_KICK = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.92, 0, 0, 0, 0, 0] as const;
const PATTERN_DNB_SNARE = [0, 0, 0, 0, 1, 0, 0, 0.25, 0, 0.2, 0, 0, 1, 0, 0, 0.3] as const;
const PATTERN_HIPHOP_KICK = [1, 0, 0, 0, 0, 0, 0, 0.65, 0.85, 0, 0.7, 0, 0, 0, 0, 0] as const;
const PATTERN_HIPHOP_SNARE = [0, 0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0, 0.3] as const;
const PATTERN_DUBSTEP_KICK = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0, 0] as const;
const PATTERN_DUBSTEP_SNARE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0.25] as const;
const PATTERN_REGGAE_KICK = [0, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0.5, 0] as const;
const PATTERN_REGGAE_SNARE = [0, 0, 0.6, 0, 0, 0, 0.7, 0, 0.85, 0, 0.6, 0, 0, 0, 0.75, 0] as const;
const PATTERN_AMBIENT_PULSE = [0.25, 0, 0, 0, 0, 0, 0, 0, 0.2, 0, 0, 0, 0, 0, 0, 0] as const;
const PATTERN_SILENT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] as const;
const PATTERN_OFFBEAT_STAB = [0, 0, 0.9, 0, 0, 0, 0.75, 0, 0, 0, 0.9, 0, 0, 0, 0.8, 0] as const;
const PATTERN_SPACED_BASS = [0.85, 0, 0, 0, 0, 0, 0, 0, 0.75, 0, 0, 0, 0, 0, 0, 0] as const;

export const GENRE_PROFILES: Readonly<Record<string, GenreProfile>> = {
  trance: {
    name: 'Trance', bpm: 138, rootMidi: 45, scale: 'minor', swing: 0,
    kickDensity: 1.0, snareDensity: 0.55, hatDensity: 0.9,
    bassLevel: 0.82, padLevel: 0.74, arpLevel: 0.88, vocalLevel: 0.45,
    brightness: 0.78, resonance: 3.2, drive: 0.14, delayMix: 0.36, reverbMix: 0.42,
    waveform: 'sawtooth', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  'drum & bass': {
    name: 'Drum & Bass', bpm: 172, rootMidi: 41, scale: 'phrygian', swing: 0.05,
    kickDensity: 0.95, snareDensity: 1.0, hatDensity: 1.0,
    bassLevel: 0.95, padLevel: 0.48, arpLevel: 0.55, vocalLevel: 0.28,
    brightness: 0.72, resonance: 2.8, drive: 0.25, delayMix: 0.22, reverbMix: 0.24,
    waveform: 'sawtooth', bassWaveform: 'square',
    kickPattern: PATTERN_DNB_KICK, snarePattern: PATTERN_DNB_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  dubstep: {
    name: 'Dubstep', bpm: 140, rootMidi: 40, scale: 'phrygian', swing: 0.04,
    kickDensity: 0.9, snareDensity: 1.0, hatDensity: 0.7,
    bassLevel: 1.0, padLevel: 0.42, arpLevel: 0.35, vocalLevel: 0.24,
    brightness: 0.58, resonance: 5.2, drive: 0.4, delayMix: 0.32, reverbMix: 0.3,
    waveform: 'square', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_DUBSTEP_KICK, snarePattern: PATTERN_DUBSTEP_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  chillwave: {
    name: 'Chillwave', bpm: 92, rootMidi: 48, scale: 'lydian', swing: 0.14,
    kickDensity: 0.55, snareDensity: 0.5, hatDensity: 0.45,
    bassLevel: 0.62, padLevel: 0.88, arpLevel: 0.58, vocalLevel: 0.68,
    brightness: 0.46, resonance: 1.8, drive: 0.1, delayMix: 0.42, reverbMix: 0.58,
    waveform: 'triangle', bassWaveform: 'triangle',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_HIPHOP_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SPACED_BASS,
  },
  'future bass': {
    name: 'Future Bass', bpm: 148, rootMidi: 50, scale: 'major', swing: 0.08,
    kickDensity: 0.85, snareDensity: 0.85, hatDensity: 0.8,
    bassLevel: 0.82, padLevel: 0.94, arpLevel: 0.78, vocalLevel: 0.62,
    brightness: 0.82, resonance: 2.2, drive: 0.16, delayMix: 0.32, reverbMix: 0.44,
    waveform: 'sawtooth', bassWaveform: 'triangle',
    kickPattern: PATTERN_DUBSTEP_KICK, snarePattern: PATTERN_DUBSTEP_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  rock: {
    name: 'Rock', bpm: 124, rootMidi: 40, scale: 'pentatonicMinor', swing: 0.02,
    kickDensity: 0.9, snareDensity: 0.92, hatDensity: 0.85,
    bassLevel: 0.85, padLevel: 0.5, arpLevel: 0.65, vocalLevel: 0.32,
    brightness: 0.68, resonance: 1.5, drive: 0.42, delayMix: 0.16, reverbMix: 0.25,
    waveform: 'sawtooth', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  hardcore: {
    name: 'Hardcore', bpm: 168, rootMidi: 43, scale: 'phrygian', swing: 0,
    kickDensity: 1.0, snareDensity: 0.85, hatDensity: 0.95,
    bassLevel: 0.9, padLevel: 0.34, arpLevel: 0.72, vocalLevel: 0.18,
    brightness: 0.8, resonance: 4.0, drive: 0.62, delayMix: 0.2, reverbMix: 0.18,
    waveform: 'sawtooth', bassWaveform: 'square',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  tekno: {
    name: 'Tekno', bpm: 146, rootMidi: 41, scale: 'phrygian', swing: 0,
    kickDensity: 1.0, snareDensity: 0.65, hatDensity: 0.95,
    bassLevel: 0.92, padLevel: 0.36, arpLevel: 0.62, vocalLevel: 0.15,
    brightness: 0.66, resonance: 5.5, drive: 0.38, delayMix: 0.28, reverbMix: 0.22,
    waveform: 'square', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  house: {
    name: 'House', bpm: 124, rootMidi: 45, scale: 'dorian', swing: 0.12,
    kickDensity: 1.0, snareDensity: 0.7, hatDensity: 0.85,
    bassLevel: 0.82, padLevel: 0.68, arpLevel: 0.52, vocalLevel: 0.42,
    brightness: 0.64, resonance: 2.2, drive: 0.12, delayMix: 0.24, reverbMix: 0.28,
    waveform: 'triangle', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  dance: {
    name: 'Dance', bpm: 128, rootMidi: 48, scale: 'major', swing: 0.04,
    kickDensity: 1.0, snareDensity: 0.78, hatDensity: 0.88,
    bassLevel: 0.84, padLevel: 0.72, arpLevel: 0.76, vocalLevel: 0.5,
    brightness: 0.78, resonance: 2.0, drive: 0.12, delayMix: 0.28, reverbMix: 0.3,
    waveform: 'sawtooth', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_OFFBEAT_STAB,
  },
  psytrance: {
    name: 'Psytrance', bpm: 142, rootMidi: 43, scale: 'phrygian', swing: 0,
    kickDensity: 1.0, snareDensity: 0.45, hatDensity: 0.92,
    bassLevel: 0.95, padLevel: 0.45, arpLevel: 0.92, vocalLevel: 0.28,
    brightness: 0.74, resonance: 6.2, drive: 0.26, delayMix: 0.42, reverbMix: 0.34,
    waveform: 'sawtooth', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  'hip hop': {
    name: 'Hip Hop', bpm: 90, rootMidi: 43, scale: 'minor', swing: 0.22,
    kickDensity: 0.85, snareDensity: 0.85, hatDensity: 0.75,
    bassLevel: 0.92, padLevel: 0.56, arpLevel: 0.4, vocalLevel: 0.34,
    brightness: 0.52, resonance: 1.6, drive: 0.18, delayMix: 0.2, reverbMix: 0.26,
    waveform: 'triangle', bassWaveform: 'sine',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_HIPHOP_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  jazz: {
    name: 'Jazz', bpm: 112, rootMidi: 50, scale: 'dorian', swing: 0.32,
    kickDensity: 0.5, snareDensity: 0.55, hatDensity: 0.75,
    bassLevel: 0.68, padLevel: 0.82, arpLevel: 0.62, vocalLevel: 0.36,
    brightness: 0.58, resonance: 1.1, drive: 0.08, delayMix: 0.18, reverbMix: 0.42,
    waveform: 'sine', bassWaveform: 'triangle',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_REGGAE_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  funk: {
    name: 'Funk', bpm: 116, rootMidi: 40, scale: 'dorian', swing: 0.2,
    kickDensity: 0.85, snareDensity: 0.82, hatDensity: 0.92,
    bassLevel: 0.92, padLevel: 0.58, arpLevel: 0.64, vocalLevel: 0.34,
    brightness: 0.74, resonance: 3.4, drive: 0.22, delayMix: 0.18, reverbMix: 0.22,
    waveform: 'square', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  blues: {
    name: 'Blues', bpm: 84, rootMidi: 45, scale: 'blues', swing: 0.34,
    kickDensity: 0.62, snareDensity: 0.68, hatDensity: 0.62,
    bassLevel: 0.75, padLevel: 0.62, arpLevel: 0.58, vocalLevel: 0.4,
    brightness: 0.54, resonance: 1.3, drive: 0.28, delayMix: 0.16, reverbMix: 0.34,
    waveform: 'triangle', bassWaveform: 'triangle',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SPACED_BASS,
  },
  reggae: {
    name: 'Reggae', bpm: 78, rootMidi: 45, scale: 'minor', swing: 0.18,
    kickDensity: 0.65, snareDensity: 0.65, hatDensity: 0.7,
    bassLevel: 0.95, padLevel: 0.66, arpLevel: 0.42, vocalLevel: 0.36,
    brightness: 0.48, resonance: 1.8, drive: 0.1, delayMix: 0.48, reverbMix: 0.44,
    waveform: 'triangle', bassWaveform: 'sine',
    kickPattern: PATTERN_REGGAE_KICK, snarePattern: PATTERN_REGGAE_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  dub: {
    name: 'Dub', bpm: 74, rootMidi: 41, scale: 'minor', swing: 0.16,
    kickDensity: 0.58, snareDensity: 0.55, hatDensity: 0.58,
    bassLevel: 0.98, padLevel: 0.68, arpLevel: 0.34, vocalLevel: 0.3,
    brightness: 0.38, resonance: 3.6, drive: 0.16, delayMix: 0.65, reverbMix: 0.62,
    waveform: 'sine', bassWaveform: 'sine',
    kickPattern: PATTERN_REGGAE_KICK, snarePattern: PATTERN_REGGAE_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SPACED_BASS,
  },
  'lo-fi hip hop': {
    name: 'Lo-fi Hip Hop', bpm: 80, rootMidi: 48, scale: 'dorian', swing: 0.28,
    kickDensity: 0.68, snareDensity: 0.65, hatDensity: 0.55,
    bassLevel: 0.72, padLevel: 0.85, arpLevel: 0.46, vocalLevel: 0.44,
    brightness: 0.32, resonance: 1.4, drive: 0.18, delayMix: 0.26, reverbMix: 0.44,
    waveform: 'triangle', bassWaveform: 'sine',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_HIPHOP_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SPACED_BASS,
  },
  'melodic techno': {
    name: 'Melodic Techno', bpm: 126, rootMidi: 43, scale: 'minor', swing: 0.02,
    kickDensity: 1.0, snareDensity: 0.42, hatDensity: 0.82,
    bassLevel: 0.86, padLevel: 0.78, arpLevel: 0.82, vocalLevel: 0.38,
    brightness: 0.62, resonance: 3.8, drive: 0.18, delayMix: 0.44, reverbMix: 0.52,
    waveform: 'sawtooth', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  synthwave: {
    name: 'Synthwave', bpm: 112, rootMidi: 45, scale: 'minor', swing: 0.03,
    kickDensity: 0.9, snareDensity: 0.92, hatDensity: 0.78,
    bassLevel: 0.86, padLevel: 0.86, arpLevel: 0.84, vocalLevel: 0.42,
    brightness: 0.68, resonance: 2.4, drive: 0.2, delayMix: 0.36, reverbMix: 0.46,
    waveform: 'sawtooth', bassWaveform: 'sawtooth',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  'deep house': {
    name: 'Deep House', bpm: 120, rootMidi: 41, scale: 'dorian', swing: 0.15,
    kickDensity: 1.0, snareDensity: 0.55, hatDensity: 0.76,
    bassLevel: 0.88, padLevel: 0.82, arpLevel: 0.46, vocalLevel: 0.54,
    brightness: 0.44, resonance: 2.0, drive: 0.1, delayMix: 0.34, reverbMix: 0.42,
    waveform: 'sine', bassWaveform: 'triangle',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_OFFBEAT_STAB,
  },
  'cinematic strings': {
    name: 'Cinematic Strings', bpm: 78, rootMidi: 45, scale: 'minor', swing: 0,
    kickDensity: 0.22, snareDensity: 0.08, hatDensity: 0.0,
    bassLevel: 0.6, padLevel: 1.0, arpLevel: 0.55, vocalLevel: 0.72,
    brightness: 0.54, resonance: 0.9, drive: 0.05, delayMix: 0.28, reverbMix: 0.74,
    waveform: 'sawtooth', bassWaveform: 'triangle',
    kickPattern: PATTERN_AMBIENT_PULSE, snarePattern: PATTERN_SILENT,
    hatPattern: PATTERN_SILENT, bassPattern: PATTERN_SPACED_BASS,
  },
  cyberpunk: {
    name: 'Cyberpunk', bpm: 108, rootMidi: 38, scale: 'phrygian', swing: 0.02,
    kickDensity: 0.92, snareDensity: 0.85, hatDensity: 0.82,
    bassLevel: 0.95, padLevel: 0.7, arpLevel: 0.78, vocalLevel: 0.24,
    brightness: 0.72, resonance: 4.4, drive: 0.48, delayMix: 0.34, reverbMix: 0.38,
    waveform: 'sawtooth', bassWaveform: 'square',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_ROLLING_BASS,
  },
  'ambient pads': {
    name: 'Ambient Pads', bpm: 70, rootMidi: 48, scale: 'lydian', swing: 0,
    kickDensity: 0.1, snareDensity: 0.0, hatDensity: 0.0,
    bassLevel: 0.42, padLevel: 1.0, arpLevel: 0.38, vocalLevel: 0.82,
    brightness: 0.38, resonance: 1.0, drive: 0.02, delayMix: 0.52, reverbMix: 0.82,
    waveform: 'sine', bassWaveform: 'sine',
    kickPattern: PATTERN_AMBIENT_PULSE, snarePattern: PATTERN_SILENT,
    hatPattern: PATTERN_SILENT, bassPattern: PATTERN_SPACED_BASS,
  },
  'jazz hop': {
    name: 'Jazz Hop', bpm: 88, rootMidi: 50, scale: 'dorian', swing: 0.3,
    kickDensity: 0.72, snareDensity: 0.74, hatDensity: 0.68,
    bassLevel: 0.76, padLevel: 0.8, arpLevel: 0.55, vocalLevel: 0.4,
    brightness: 0.48, resonance: 1.3, drive: 0.1, delayMix: 0.24, reverbMix: 0.38,
    waveform: 'triangle', bassWaveform: 'sine',
    kickPattern: PATTERN_HIPHOP_KICK, snarePattern: PATTERN_HIPHOP_SNARE,
    hatPattern: PATTERN_OFFBEAT_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
  'industrial rock': {
    name: 'Industrial Rock', bpm: 132, rootMidi: 38, scale: 'phrygian', swing: 0,
    kickDensity: 1.0, snareDensity: 0.95, hatDensity: 0.9,
    bassLevel: 0.95, padLevel: 0.44, arpLevel: 0.56, vocalLevel: 0.18,
    brightness: 0.76, resonance: 3.8, drive: 0.68, delayMix: 0.22, reverbMix: 0.28,
    waveform: 'sawtooth', bassWaveform: 'square',
    kickPattern: PATTERN_FOUR_ON_FLOOR, snarePattern: PATTERN_BACKBEAT_SNARE,
    hatPattern: PATTERN_16TH_HAT, bassPattern: PATTERN_SYNCOPATED_BASS,
  },
};

const DEFAULT_FALLBACK_PROFILE: GenreProfile = GENRE_PROFILES['synthwave'];

// ---------------------------------------------------------------------------
// Pure Helpers (Unit-Testable in Node)
// ---------------------------------------------------------------------------

export function clampParam(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function normalizedToCutoffHz(normalized: number, minHz = 80, maxHz = 18000): number {
  const n = clampParam(normalized, 0, 1, 0.5);
  return Math.round(minHz * Math.pow(maxHz / minHz, n));
}

export function cutoffHzToNormalized(hz: number, minHz = 80, maxHz = 18000): number {
  const clamped = clampParam(hz, minHz, maxHz, maxHz);
  return Math.log(clamped / minHz) / Math.log(maxHz / minHz);
}

export function getEngineProfiler(mode: string | undefined): EngineProfilerPreset {
  if (mode && mode in ENGINE_PROFILERS) {
    return ENGINE_PROFILERS[mode as MusicMode];
  }
  return ENGINE_PROFILERS.QUALITY;
}

/**
 * Resolves any Active Engine Profiler + user Acoustic Logic config into a valid
 * live server payload compatible with server.ts / Gemini Lyria MusicGenerationMode.
 */
export function resolveServerEngineConfig(config: SynthEngineConfig): {
  temperature: number;
  topK: number;
  guidance: number;
  density: number;
  brightness: number;
  seed: number;
  musicGenerationMode: ServerMusicMode;
} {
  const profiler = getEngineProfiler(config.musicGenerationMode);
  const density = clampParam(config.density ?? profiler.defaultDensity, 0, 1, profiler.defaultDensity);
  const brightness = clampParam(config.brightness ?? profiler.defaultBrightness, 0, 1, profiler.defaultBrightness);

  return {
    temperature: clampParam(config.temperature, 0, 3, profiler.defaultTemperature),
    topK: Math.round(clampParam(config.topK, 1, 1000, profiler.defaultTopK)),
    guidance: clampParam(config.guidance, 0, 6, profiler.defaultGuidance),
    density,
    brightness,
    seed: Number.isFinite(config.seed) ? Math.trunc(config.seed) : 0,
    musicGenerationMode: profiler.serverMode,
  };
}

export function getFormantFrequencies(vowel: VowelName): readonly [number, number, number] {
  return VOWEL_FORMANTS[vowel] || VOWEL_FORMANTS.a;
}

/**
 * Builds rich chord MIDI voicings (triad, 7th, or 9th) with smooth upper-octave inversion.
 */
export function buildChordVoicing(
  rootMidi: number,
  scaleIntervals: readonly number[],
  chordDegree: number,
  richness: 3 | 4 | 5 = 4
): number[] {
  const len = scaleIntervals.length;
  const degreeToMidi = (deg: number, octOffset: number) => {
    const wrapped = ((deg % len) + len) % len;
    const oct = Math.floor(deg / len) + octOffset;
    return rootMidi + oct * 12 + scaleIntervals[wrapped];
  };

  const offsets = richness === 3 ? [0, 2, 4] : richness === 4 ? [0, 2, 4, 6] : [0, 2, 4, 6, 8];
  const notes = offsets.map((off, idx) => {
    const note = degreeToMidi(chordDegree + off, 1);
    // Slight open voicing on higher extensions for wide stereo clarity
    return idx >= 3 ? note + 0 : note;
  });

  // Gentle voice-leading inversion so chord jumps stay warm and glued
  if (notes.length >= 4 && notes[notes.length - 1] - rootMidi > 27) {
    notes[notes.length - 1] -= 12;
  }
  return notes.sort((a, b) => a - b);
}

/**
 * Returns section-level musical energy parameters driving dynamic song arrangement.
 */
export function getSectionEnergy(section: SongSection, style: EvolutionStyle): SectionEnergy {
  const barsMul = style === 'cinematic' ? 2 : style === 'steady' ? 2 : 1;
  switch (section) {
    case 'intro':
      return {
        section,
        drumScale: style === 'anthem' ? 0.55 : 0.45,
        bassScale: 0.55,
        padScale: 0.95,
        arpScale: 0.65,
        vocalScale: 0.6,
        filterOpenness: 0.72,
        hasRiser: false,
        hasImpact: false,
        barsInSection: 2 * barsMul,
      };
    case 'build':
      return {
        section,
        drumScale: style === 'cinematic' ? 0.75 : 0.95,
        bassScale: 0.78,
        padScale: 1.12,
        arpScale: 1.18,
        vocalScale: 0.88,
        filterOpenness: 1.15,
        hasRiser: style !== 'steady',
        hasImpact: false,
        barsInSection: 2 * barsMul,
      };
    case 'drop':
      return {
        section,
        drumScale: style === 'cinematic' ? 1.05 : 1.18,
        bassScale: 1.15,
        padScale: 1.12,
        arpScale: 1.14,
        vocalScale: 0.95,
        filterOpenness: 1.24,
        hasRiser: false,
        hasImpact: true,
        barsInSection: 4 * barsMul,
      };
    case 'break':
      return {
        section,
        drumScale: 0.28,
        bassScale: 0.35,
        padScale: 1.26,
        arpScale: 0.82,
        vocalScale: 1.2,
        filterOpenness: 0.68,
        hasRiser: false,
        hasImpact: false,
        barsInSection: 2 * barsMul,
      };
    case 'groove':
    default:
      return {
        section: 'groove',
        drumScale: 1.0,
        bassScale: 1.0,
        padScale: 1.0,
        arpScale: 0.96,
        vocalScale: 0.78,
        filterOpenness: 1.0,
        hasRiser: false,
        hasImpact: false,
        barsInSection: 4 * barsMul,
      };
  }
}

export function getNextSection(current: SongSection, style: EvolutionStyle): SongSection {
  if (style === 'steady') return 'groove';
  if (style === 'hypnotic') {
    const cycle: SongSection[] = ['intro', 'groove', 'groove', 'build', 'drop', 'break'];
    const idx = cycle.indexOf(current);
    return cycle[(idx + 1) % cycle.length];
  }
  const order: SongSection[] = ['intro', 'groove', 'build', 'drop', 'break'];
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

/**
 * Generates a coherent 16-step call-and-response melodic motif using a seeded PRNG.
 */
export function generateMotifPhrase(
  rng: () => number,
  density: number,
  creativity: number,
  complexityTopK: number
): (MotifStep | null)[] {
  const phrase: (MotifStep | null)[] = new Array(16).fill(null);
  const motifBase = [0, 2, 4, 2, 5, 4, 2, 1];
  const spread = Math.max(3, Math.min(8, Math.round(3 + (complexityTopK / 100) * 5)));
  const hitProb = clampParam(0.28 + density * 0.56, 0.15, 0.92, 0.6);

  for (let i = 0; i < 8; i++) {
    const isStrongBeat = i % 2 === 0;
    if (rng() < (isStrongBeat ? hitProb : hitProb * 0.68)) {
      const base = motifBase[i % motifBase.length];
      const mutation = rng() < creativity * 0.45 ? Math.floor((rng() - 0.5) * spread) : 0;
      phrase[i] = {
        degreeOffset: base + mutation,
        octaveOffset: rng() < 0.25 + creativity * 0.15 ? 3 : 2,
        velocity: isStrongBeat ? 0.85 + rng() * 0.15 : 0.55 + rng() * 0.3,
        lengthBeats: rng() < 0.35 ? 1.8 : 0.95,
      };
    }
  }

  // Call-and-response second half: mirror first half with tasteful variation
  for (let i = 8; i < 16; i++) {
    const src = phrase[i - 8];
    if (src && rng() < 0.8) {
      const shift = i >= 12 && rng() < 0.4 + creativity * 0.35 ? (rng() < 0.5 ? 2 : -1) : 0;
      phrase[i] = {
        ...src,
        degreeOffset: src.degreeOffset + shift,
        velocity: Math.min(1, src.velocity * (i === 14 ? 1.05 : 0.92)),
      };
    } else if (!src && rng() < creativity * density * 0.38) {
      phrase[i] = {
        degreeOffset: motifBase[i % motifBase.length],
        octaveOffset: 2,
        velocity: 0.6 + rng() * 0.25,
        lengthBeats: 0.85,
      };
    }
  }
  return phrase;
}

export function sanitizeFxParams(
  partial: Partial<SynthFxParams>,
  current: SynthFxParams = { ...DEFAULT_FX_PARAMS }
): SynthFxParams {
  const filterType =
    partial.filterType && VALID_FILTER_TYPES.includes(partial.filterType)
      ? partial.filterType
      : current.filterType;

  const bpmOverride =
    partial.bpmOverride === undefined
      ? current.bpmOverride
      : partial.bpmOverride === null
        ? null
        : Math.round(clampParam(partial.bpmOverride, 60, 190, 120));

  return {
    filterType,
    filterCutoff: clampParam(partial.filterCutoff ?? current.filterCutoff, 80, 18000, DEFAULT_FX_PARAMS.filterCutoff),
    filterResonance: clampParam(partial.filterResonance ?? current.filterResonance, 0.5, 18, DEFAULT_FX_PARAMS.filterResonance),
    drive: clampParam(partial.drive ?? current.drive, 0, 1, DEFAULT_FX_PARAMS.drive),
    delayTime: clampParam(partial.delayTime ?? current.delayTime, 0.05, 1.0, DEFAULT_FX_PARAMS.delayTime),
    delayFeedback: clampParam(partial.delayFeedback ?? current.delayFeedback, 0, 0.85, DEFAULT_FX_PARAMS.delayFeedback),
    delayMix: clampParam(partial.delayMix ?? current.delayMix, 0, 1, DEFAULT_FX_PARAMS.delayMix),
    reverbMix: clampParam(partial.reverbMix ?? current.reverbMix, 0, 1, DEFAULT_FX_PARAMS.reverbMix),
    masterVolume: clampParam(partial.masterVolume ?? current.masterVolume, 0, 1.2, DEFAULT_FX_PARAMS.masterVolume),
    bpmOverride,
  };
}

export function createDistortionCurve(drive: number, samples = 1024): Float32Array {
  const d = clampParam(drive, 0, 1, 0);
  const size = Math.max(64, Math.floor(samples));
  const curve = new Float32Array(size);
  const k = 1 + d * 28;
  const norm = Math.tanh(k);
  for (let i = 0; i < size; i++) {
    const x = (i * 2) / (size - 1) - 1;
    curve[i] = d <= 0.001 ? x : Math.tanh(k * x) / norm;
  }
  return curve;
}

export function resolveGenreProfile(text: string): GenreProfile {
  const normalized = (text || '').trim().toLowerCase();
  if (!normalized) return DEFAULT_FALLBACK_PROFILE;

  if (GENRE_PROFILES[normalized]) {
    return GENRE_PROFILES[normalized];
  }

  const keys = Object.keys(GENRE_PROFILES).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (normalized.includes(key)) {
      return GENRE_PROFILES[key];
    }
  }

  if (normalized.includes('techno')) return GENRE_PROFILES['melodic techno'];
  if (normalized.includes('lofi') || normalized.includes('lo-fi') || normalized.includes('chill')) return GENRE_PROFILES['lo-fi hip hop'];
  if (normalized.includes('ambient') || normalized.includes('pad') || normalized.includes('space') || normalized.includes('dream')) return GENRE_PROFILES['ambient pads'];
  if (normalized.includes('string') || normalized.includes('orchestr') || normalized.includes('cinema')) return GENRE_PROFILES['cinematic strings'];
  if (normalized.includes('dnb') || normalized.includes('jungle') || normalized.includes('break')) return GENRE_PROFILES['drum & bass'];
  if (normalized.includes('trap') || normalized.includes('rap') || normalized.includes('boom bap')) return GENRE_PROFILES['hip hop'];
  if (normalized.includes('metal') || normalized.includes('industrial') || normalized.includes('punk')) return GENRE_PROFILES['industrial rock'];
  if (normalized.includes('synth') || normalized.includes('retro') || normalized.includes('80s') || normalized.includes('neon')) return GENRE_PROFILES['synthwave'];
  if (normalized.includes('acid') || normalized.includes('psy')) return GENRE_PROFILES['psytrance'];
  if (normalized.includes('disco') || normalized.includes('groove')) return GENRE_PROFILES['funk'];
  if (normalized.includes('deep')) return GENRE_PROFILES['deep house'];
  if (normalized.includes('vocal') || normalized.includes('choir')) return GENRE_PROFILES['chillwave'];
  if (normalized.includes('cyber') || normalized.includes('dark')) return GENRE_PROFILES['cyberpunk'];
  if (normalized.includes('guitar') || normalized.includes('band')) return GENRE_PROFILES['rock'];

  return DEFAULT_FALLBACK_PROFILE;
}

export function blendPromptProfiles(prompts: readonly PromptInput[]): BlendedSynthProfile {
  const active = prompts.filter((p) => Number.isFinite(p.weight) && p.weight > 0);
  if (active.length === 0) {
    return profileToBlended(DEFAULT_FALLBACK_PROFILE);
  }

  let totalWeight = 0;
  let dominantWeight = -1;
  let dominantProfile: GenreProfile = DEFAULT_FALLBACK_PROFILE;

  let bpm = 0;
  let swing = 0;
  let kickDensity = 0;
  let snareDensity = 0;
  let hatDensity = 0;
  let bassLevel = 0;
  let padLevel = 0;
  let arpLevel = 0;
  let vocalLevel = 0;
  let brightness = 0;
  let resonance = 0;
  let drive = 0;
  let delayMix = 0;
  let reverbMix = 0;

  const kickPattern = new Array<number>(16).fill(0);
  const snarePattern = new Array<number>(16).fill(0);
  const hatPattern = new Array<number>(16).fill(0);
  const bassPattern = new Array<number>(16).fill(0);

  for (const prompt of active) {
    const profile = resolveGenreProfile(prompt.text);
    const w = prompt.weight;
    totalWeight += w;
    if (w > dominantWeight) {
      dominantWeight = w;
      dominantProfile = profile;
    }

    bpm += profile.bpm * w;
    swing += profile.swing * w;
    kickDensity += profile.kickDensity * w;
    snareDensity += profile.snareDensity * w;
    hatDensity += profile.hatDensity * w;
    bassLevel += profile.bassLevel * w;
    padLevel += profile.padLevel * w;
    arpLevel += profile.arpLevel * w;
    vocalLevel += profile.vocalLevel * w;
    brightness += profile.brightness * w;
    resonance += profile.resonance * w;
    drive += profile.drive * w;
    delayMix += profile.delayMix * w;
    reverbMix += profile.reverbMix * w;

    for (let i = 0; i < 16; i++) {
      kickPattern[i] += profile.kickPattern[i] * w;
      snarePattern[i] += profile.snarePattern[i] * w;
      hatPattern[i] += profile.hatPattern[i] * w;
      bassPattern[i] += profile.bassPattern[i] * w;
    }
  }

  const inv = 1 / totalWeight;
  for (let i = 0; i < 16; i++) {
    kickPattern[i] = Math.min(1, kickPattern[i] * inv);
    snarePattern[i] = Math.min(1, snarePattern[i] * inv);
    hatPattern[i] = Math.min(1, hatPattern[i] * inv);
    bassPattern[i] = Math.min(1, bassPattern[i] * inv);
  }

  return {
    bpm: Math.round(clampParam(bpm * inv, 60, 190, 120)),
    rootMidi: dominantProfile.rootMidi,
    scale: dominantProfile.scale,
    scaleIntervals: SCALES[dominantProfile.scale],
    swing: clampParam(swing * inv, 0, 0.4, 0),
    kickDensity: clampParam(kickDensity * inv, 0, 1, 0.7),
    snareDensity: clampParam(snareDensity * inv, 0, 1, 0.6),
    hatDensity: clampParam(hatDensity * inv, 0, 1, 0.7),
    bassLevel: clampParam(bassLevel * inv, 0, 1, 0.75),
    padLevel: clampParam(padLevel * inv, 0, 1, 0.65),
    arpLevel: clampParam(arpLevel * inv, 0, 1, 0.6),
    vocalLevel: clampParam(vocalLevel * inv, 0, 1, 0.35),
    brightness: clampParam(brightness * inv, 0.1, 1, 0.6),
    resonance: clampParam(resonance * inv, 0.5, 10, 2.0),
    drive: clampParam(drive * inv, 0, 1, 0.1),
    delayMix: clampParam(delayMix * inv, 0, 1, 0.25),
    reverbMix: clampParam(reverbMix * inv, 0, 1, 0.3),
    waveform: dominantProfile.waveform,
    bassWaveform: dominantProfile.bassWaveform,
    kickPattern,
    snarePattern,
    hatPattern,
    bassPattern,
  };
}

function profileToBlended(profile: GenreProfile): BlendedSynthProfile {
  return {
    bpm: profile.bpm,
    rootMidi: profile.rootMidi,
    scale: profile.scale,
    scaleIntervals: SCALES[profile.scale],
    swing: profile.swing,
    kickDensity: profile.kickDensity,
    snareDensity: profile.snareDensity,
    hatDensity: profile.hatDensity,
    bassLevel: profile.bassLevel,
    padLevel: profile.padLevel,
    arpLevel: profile.arpLevel,
    vocalLevel: profile.vocalLevel,
    brightness: profile.brightness,
    resonance: profile.resonance,
    drive: profile.drive,
    delayMix: profile.delayMix,
    reverbMix: profile.reverbMix,
    waveform: profile.waveform,
    bassWaveform: profile.bassWaveform,
    kickPattern: [...profile.kickPattern],
    snarePattern: [...profile.snarePattern],
    hatPattern: [...profile.hatPattern],
    bassPattern: [...profile.bassPattern],
  };
}

function createRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function floatToInt16Interleaved(left: Float32Array, right: Float32Array): Uint8Array {
  const frames = Math.min(left.length, right.length);
  const out = new Int16Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    out[i * 2] = l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff);
    out[i * 2 + 1] = r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff);
  }
  return new Uint8Array(out.buffer);
}

export function encodeWavBuffer(
  chunks: readonly Uint8Array[],
  sampleRate: number,
  channels = 2,
  bitsPerSample = 16
): ArrayBuffer {
  const dataSize = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * channels * bitsPerSample) / 8, true);
  view.setUint16(32, (channels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const bytes = new Uint8Array(buffer);
  let offset = 44;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

// ---------------------------------------------------------------------------
// Real-Time Web Audio Synthesis & Effects Engine
// ---------------------------------------------------------------------------

export class WebAudioSynthEngine {
  readonly context: AudioContext;
  readonly analyser: AnalyserNode;
  readonly limiter: AudioNode;

  private readonly inputBus: GainNode;
  private readonly synthBus: GainNode;
  private readonly sidechainBus: GainNode;
  private readonly dryFilterBus: GainNode;
  private readonly mainFilter: BiquadFilterNode | null;

  private readonly driveDryGain: GainNode | null;
  private readonly driveWetGain: GainNode | null;
  private readonly waveShaper: WaveShaperNode | null;
  private readonly postDriveBus: GainNode;

  private readonly delayDryGain: GainNode | null;
  private readonly delayWetGain: GainNode | null;
  private readonly delayNodeL: DelayNode | null;
  private readonly delayNodeR: DelayNode | null;
  private readonly delayFeedbackL: GainNode | null;
  private readonly delayFeedbackR: GainNode | null;
  private readonly delayDampL: BiquadFilterNode | null;
  private readonly delayDampR: BiquadFilterNode | null;
  private readonly delayMerger: ChannelMergerNode | null;
  private readonly postDelayBus: GainNode;

  private readonly reverbDryGain: GainNode | null;
  private readonly reverbWetGain: GainNode | null;
  private readonly convolver: ConvolverNode | null;
  private readonly reverbPreFilter: BiquadFilterNode | null;

  private readonly masterGain: GainNode;
  private readonly noiseBuffer: AudioBuffer;
  private readonly bypassedStages: string[] = [];

  private fxParams: SynthFxParams = { ...DEFAULT_FX_PARAMS };
  private engineConfig: SynthEngineConfig = {
    temperature: 1.1,
    topK: 40,
    guidance: 4.0,
    density: 0.72,
    brightness: 0.65,
    musicGenerationMode: 'QUALITY',
    seed: 0,
    autoArrange: true,
  };
  private profiler: EngineProfilerPreset = ENGINE_PROFILERS.QUALITY;
  private prompts: PromptInput[] = [];
  private profile: BlendedSynthProfile = profileToBlended(DEFAULT_FALLBACK_PROFILE);
  private callbacks: AudioEngineCallbacks;

  private isPlaying = false;
  private isRecording = false;
  private recordedChunks: Uint8Array[] = [];
  private recordedFrames = 0;

  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;
  private currentBar = 0;
  private barsElapsedInSection = 0;
  private currentSection: SongSection = 'groove';
  private progressionIndex = 0;
  private motifPhrase: (MotifStep | null)[] = [];
  private rng: () => number = Math.random;

  private recorderWorkletNode: AudioWorkletNode | null = null;
  private recorderScriptNode: ScriptProcessorNode | null = null;
  private recorderReady = false;

  constructor(audioContext?: AudioContext, callbacks: AudioEngineCallbacks = {}) {
    this.callbacks = callbacks;

    if (audioContext) {
      this.context = audioContext;
    } else {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.context = new AudioCtx({ sampleRate: 48000, latencyHint: 'playback' });
      } catch {
        this.context = new AudioCtx();
      }
    }

    // 1. Input buses: external stream PCM + internal drum bus + sidechained tonal bus
    this.inputBus = this.context.createGain();
    this.inputBus.gain.value = 1.0;

    this.synthBus = this.context.createGain();
    this.synthBus.gain.value = 0.82;

    this.sidechainBus = this.context.createGain();
    this.sidechainBus.gain.value = 1.0;
    this.sidechainBus.connect(this.synthBus);

    this.dryFilterBus = this.context.createGain();
    this.dryFilterBus.gain.value = 1.0;

    this.inputBus.connect(this.dryFilterBus);
    this.synthBus.connect(this.dryFilterBus);

    // 2. Optional real-time multimode resonant filter (bypasses cleanly if unavailable)
    let filterOut: AudioNode = this.dryFilterBus;
    let mainFilter: BiquadFilterNode | null = null;
    try {
      const f = this.context.createBiquadFilter();
      f.type = this.fxParams.filterType;
      f.frequency.value = this.fxParams.filterCutoff;
      f.Q.value = this.fxParams.filterResonance;
      this.dryFilterBus.connect(f);
      mainFilter = f;
      filterOut = f;
    } catch {
      this.bypassedStages.push('filter');
      mainFilter = null;
      filterOut = this.dryFilterBus;
    }
    this.mainFilter = mainFilter;

    // 3. Optional parallel soft-clip saturation / drive (bypasses cleanly if unavailable)
    this.postDriveBus = this.context.createGain();
    let waveShaper: WaveShaperNode | null = null;
    let driveDryGain: GainNode | null = null;
    let driveWetGain: GainNode | null = null;
    try {
      const shaper = this.context.createWaveShaper();
      shaper.curve = createDistortionCurve(this.fxParams.drive) as Float32Array<ArrayBuffer>;
      try {
        shaper.oversample = '2x';
      } catch {
        shaper.oversample = 'none';
      }
      const dDry = this.context.createGain();
      const dWet = this.context.createGain();
      filterOut.connect(dDry);
      filterOut.connect(shaper);
      shaper.connect(dWet);
      dDry.connect(this.postDriveBus);
      dWet.connect(this.postDriveBus);
      waveShaper = shaper;
      driveDryGain = dDry;
      driveWetGain = dWet;
    } catch {
      this.bypassedStages.push('drive');
      filterOut.connect(this.postDriveBus);
    }
    this.waveShaper = waveShaper;
    this.driveDryGain = driveDryGain;
    this.driveWetGain = driveWetGain;

    // 4. Optional stereo ping-pong delay with damped feedback (bypasses cleanly if unavailable)
    this.postDelayBus = this.context.createGain();
    let delayDryGain: GainNode | null = null;
    let delayWetGain: GainNode | null = null;
    let delayNodeL: DelayNode | null = null;
    let delayNodeR: DelayNode | null = null;
    let delayFeedbackL: GainNode | null = null;
    let delayFeedbackR: GainNode | null = null;
    let delayDampL: BiquadFilterNode | null = null;
    let delayDampR: BiquadFilterNode | null = null;
    let delayMerger: ChannelMergerNode | null = null;
    try {
      const dDry = this.context.createGain();
      const dWet = this.context.createGain();
      const dL = this.context.createDelay(1.5);
      const dR = this.context.createDelay(1.5);
      const fbL = this.context.createGain();
      const fbR = this.context.createGain();
      const dampL = this.context.createBiquadFilter();
      const dampR = this.context.createBiquadFilter();
      dampL.type = 'lowpass';
      dampR.type = 'lowpass';
      dampL.frequency.value = 3800;
      dampR.frequency.value = 3400;
      const merger = this.context.createChannelMerger(2);

      this.postDriveBus.connect(dDry);
      this.postDriveBus.connect(dL);
      dL.connect(dampL);
      dampL.connect(fbL);
      fbL.connect(dR);

      dR.connect(dampR);
      dampR.connect(fbR);
      fbR.connect(dL);

      dampL.connect(merger, 0, 0);
      dampR.connect(merger, 0, 1);
      merger.connect(dWet);

      dDry.connect(this.postDelayBus);
      dWet.connect(this.postDelayBus);

      delayDryGain = dDry;
      delayWetGain = dWet;
      delayNodeL = dL;
      delayNodeR = dR;
      delayFeedbackL = fbL;
      delayFeedbackR = fbR;
      delayDampL = dampL;
      delayDampR = dampR;
      delayMerger = merger;
    } catch {
      this.bypassedStages.push('delay');
      this.postDriveBus.connect(this.postDelayBus);
    }
    this.delayDryGain = delayDryGain;
    this.delayWetGain = delayWetGain;
    this.delayNodeL = delayNodeL;
    this.delayNodeR = delayNodeR;
    this.delayFeedbackL = delayFeedbackL;
    this.delayFeedbackR = delayFeedbackR;
    this.delayDampL = delayDampL;
    this.delayDampR = delayDampR;
    this.delayMerger = delayMerger;

    // 5. Optional algorithmic stereo convolution reverb (bypasses cleanly if unavailable)
    this.masterGain = this.context.createGain();
    this.masterGain.gain.value = this.fxParams.masterVolume;

    let reverbDryGain: GainNode | null = null;
    let reverbWetGain: GainNode | null = null;
    let reverbPreFilter: BiquadFilterNode | null = null;
    let convolver: ConvolverNode | null = null;
    try {
      const rDry = this.context.createGain();
      const rWet = this.context.createGain();
      const rPre = this.context.createBiquadFilter();
      rPre.type = 'highpass';
      rPre.frequency.value = 180;
      const conv = this.context.createConvolver();
      conv.buffer = this.createReverbImpulse(2.6, 2.5);

      this.postDelayBus.connect(rDry);
      this.postDelayBus.connect(rPre);
      rPre.connect(conv);
      conv.connect(rWet);
      rDry.connect(this.masterGain);
      rWet.connect(this.masterGain);

      reverbDryGain = rDry;
      reverbWetGain = rWet;
      reverbPreFilter = rPre;
      convolver = conv;
    } catch {
      this.bypassedStages.push('reverb');
      this.postDelayBus.connect(this.masterGain);
    }
    this.reverbDryGain = reverbDryGain;
    this.reverbWetGain = reverbWetGain;
    this.reverbPreFilter = reverbPreFilter;
    this.convolver = convolver;

    // 6. Optional brickwall limiter -> Analyser -> Destination
    let limiterNode: AudioNode;
    try {
      const comp = this.context.createDynamicsCompressor();
      comp.threshold.value = -1.5;
      comp.knee.value = 6;
      comp.ratio.value = 12;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;
      limiterNode = comp;
    } catch {
      this.bypassedStages.push('limiter');
      limiterNode = this.context.createGain();
    }
    this.limiter = limiterNode;

    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;

    this.masterGain.connect(this.limiter);
    this.limiter.connect(this.analyser);
    this.analyser.connect(this.context.destination);

    this.noiseBuffer = this.createNoiseBuffer(2.0);
    this.regenerateMotif();
    this.applyFxNodes(true);
  }

  getInputNode(): AudioNode {
    return this.inputBus;
  }

  getAnalyser(): AnalyserNode {
    return this.analyser;
  }

  getFxParams(): SynthFxParams {
    return { ...this.fxParams };
  }

  getProfiler(): EngineProfilerPreset {
    return this.profiler;
  }

  getCurrentSection(): SongSection {
    return this.currentSection;
  }

  getActiveBpm(): number {
    return this.fxParams.bpmOverride ?? this.profile.bpm;
  }

  getBypassedStages(): string[] {
    return [...this.bypassedStages];
  }

  getSnapshot(): EngineSnapshot {
    return {
      isPlaying: this.isPlaying,
      isRecording: this.isRecording,
      activeBpm: this.getActiveBpm(),
      currentStep: this.currentStep,
      currentBar: this.currentBar,
      currentSection: this.currentSection,
      profiler: this.profiler,
      fx: this.getFxParams(),
      sampleRate: this.context.sampleRate,
      recordedFrames: this.recordedFrames,
      bypassedStages: this.getBypassedStages(),
    };
  }

  async attachMixRecorderWorklet(): Promise<boolean> {
    if (this.recorderWorkletNode) return true;
    if (!this.context.audioWorklet) return false;
    try {
      const node = new AudioWorkletNode(this.context, 'mix-recorder-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.port.onmessage = (event) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'recorded' && msg.buffer instanceof ArrayBuffer) {
          const u8 = new Uint8Array(msg.buffer);
          if (u8.byteLength > 0) {
            this.recordedChunks.push(u8);
            this.recordedFrames += Math.floor(u8.byteLength / 4);
            this.callbacks.onRecordingChunk?.(u8);
          }
        } else if (msg.type === 'recordedDone') {
          this.callbacks.onRecordingDone?.(this.recordedFrames);
        }
      };
      const silentSink = this.context.createGain();
      silentSink.gain.value = 0;
      this.limiter.connect(node);
      node.connect(silentSink);
      silentSink.connect(this.context.destination);

      this.recorderWorkletNode = node;
      this.recorderReady = true;
      return true;
    } catch {
      this.recorderWorkletNode = null;
      this.recorderReady = false;
      return false;
    }
  }

  setFxParams(partial: Partial<SynthFxParams>): SynthFxParams {
    this.fxParams = sanitizeFxParams(partial, this.fxParams);
    this.applyFxNodes(false);
    return this.getFxParams();
  }

  resetFxParams(): SynthFxParams {
    this.fxParams = { ...DEFAULT_FX_PARAMS };
    this.applyFxNodes(false);
    return this.getFxParams();
  }

  setSection(section: SongSection): void {
    if (!SONG_SECTIONS.includes(section)) return;
    this.currentSection = section;
    this.barsElapsedInSection = 0;
    this.callbacks.onSectionChange?.(this.currentSection);
  }

  updatePrompts(prompts: readonly PromptInput[]): BlendedSynthProfile {
    this.prompts = prompts.map((p) => ({ ...p }));
    this.profile = blendPromptProfiles(this.prompts);
    return this.profile;
  }

  updateEngineConfig(config: Partial<SynthEngineConfig>): void {
    const prevMode = this.engineConfig.musicGenerationMode;
    this.engineConfig = { ...this.engineConfig, ...config };
    this.profiler = getEngineProfiler(this.engineConfig.musicGenerationMode);

    if (typeof config.seed === 'number' && config.seed !== 0) {
      this.rng = createRng(config.seed);
      this.regenerateMotif();
    } else if (config.seed === 0) {
      this.rng = Math.random;
    }

    if (prevMode !== this.engineConfig.musicGenerationMode) {
      this.regenerateMotif();
      this.applyFxNodes(false);
    }
  }

  start(): void {
    if (this.isPlaying) return;
    if (this.context.state === 'suspended' || (this.context.state as string) === 'interrupted') {
      this.context.resume().catch(() => {});
    }
    this.isPlaying = true;
    const now = this.context.currentTime;
    this.synthBus.gain.cancelScheduledValues(now);
    this.synthBus.gain.setValueAtTime(this.synthBus.gain.value, now);
    this.synthBus.gain.linearRampToValueAtTime(0.84, now + 0.04);

    if (this.engineConfig.seed > 0) {
      this.rng = createRng(this.engineConfig.seed);
    }
    this.regenerateMotif();
    this.nextNoteTime = now + 0.05;
    this.schedulerTimer = setInterval(() => this.schedulerTick(), 25);
  }

  stop(): void {
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.isPlaying = false;
    const now = this.context.currentTime;
    this.synthBus.gain.cancelScheduledValues(now);
    this.synthBus.gain.setValueAtTime(this.synthBus.gain.value, now);
    this.synthBus.gain.linearRampToValueAtTime(0.0001, now + 0.06);
  }

  resetContext(): void {
    this.currentStep = 0;
    this.currentBar = 0;
    this.barsElapsedInSection = 0;
    this.currentSection = this.profiler.evolutionStyle === 'cinematic' ? 'intro' : 'groove';
    this.progressionIndex = (this.progressionIndex + 1) % CHORD_PROGRESSIONS.length;
    if (this.engineConfig.seed > 0) {
      this.rng = createRng(this.engineConfig.seed);
    }
    this.regenerateMotif();
    this.callbacks.onSectionChange?.(this.currentSection);
    if (this.isPlaying) {
      this.nextNoteTime = this.context.currentTime + 0.04;
    }
  }

  setRecording(enabled: boolean): void {
    if (enabled) {
      this.recordedChunks = [];
      this.recordedFrames = 0;
      this.isRecording = true;
      if (this.recorderWorkletNode && this.recorderReady) {
        this.recorderWorkletNode.port.postMessage({ type: 'setRecording', enabled: true });
      } else {
        this.startScriptProcessorRecorder();
      }
      return;
    }

    this.isRecording = false;
    if (this.recorderWorkletNode && this.recorderReady) {
      this.recorderWorkletNode.port.postMessage({ type: 'setRecording', enabled: false });
    } else {
      this.stopScriptProcessorRecorder();
      this.callbacks.onRecordingDone?.(this.recordedFrames);
    }
  }

  getRecordedChunks(): Uint8Array[] {
    return this.recordedChunks;
  }

  getRecordedFrames(): number {
    return this.recordedFrames;
  }

  getRecordedSeconds(): number {
    return this.recordedFrames / (this.context.sampleRate || 48000);
  }

  exportWavBlob(): Blob | null {
    if (this.recordedChunks.length === 0) return null;
    const wavBuffer = encodeWavBuffer(this.recordedChunks, this.context.sampleRate || 48000, 2, 16);
    return new Blob([wavBuffer], { type: 'audio/wav' });
  }

  dispose(): void {
    this.stop();
    this.stopScriptProcessorRecorder();
    try {
      this.recorderWorkletNode?.disconnect();
      this.inputBus.disconnect();
      this.sidechainBus.disconnect();
      this.synthBus.disconnect();
      this.masterGain.disconnect();
      this.limiter.disconnect();
      this.analyser.disconnect();
    } catch {
      // Ignore teardown errors
    }
  }

  // -------------------------------------------------------------------------
  // Internal Audio Graph Helpers
  // -------------------------------------------------------------------------

  private regenerateMotif(): void {
    const density = clampParam(this.engineConfig.density ?? this.profiler.defaultDensity, 0.1, 1, 0.7);
    const creativity = this.getCreativityFactor();
    this.motifPhrase = generateMotifPhrase(this.rng, density, creativity, this.engineConfig.topK);
  }

  private applyFxNodes(immediate: boolean): void {
    const now = this.context.currentTime;
    const tc = immediate ? 0.001 : 0.03;
    const prof = this.profiler;

    if (this.mainFilter) {
      try {
        this.mainFilter.type = this.fxParams.filterType;
        const effectiveCutoff = clampParam(
          this.fxParams.filterCutoff * prof.filterCutoffBias,
          80,
          18000,
          this.fxParams.filterCutoff
        );
        const effectiveQ = clampParam(
          this.fxParams.filterResonance + prof.resonanceBias,
          0.5,
          18,
          this.fxParams.filterResonance
        );
        this.mainFilter.frequency.setTargetAtTime(effectiveCutoff, now, tc);
        this.mainFilter.Q.setTargetAtTime(effectiveQ, now, tc);
      } catch {
        // Keep audio running if filter automation throws
      }
    }

    if (this.waveShaper && this.driveDryGain && this.driveWetGain) {
      try {
        const effDrive = clampParam(this.fxParams.drive + prof.driveBias, 0, 1, this.fxParams.drive);
        this.waveShaper.curve = createDistortionCurve(effDrive) as Float32Array<ArrayBuffer>;
        this.driveDryGain.gain.setTargetAtTime(1 - effDrive * 0.65, now, tc);
        this.driveWetGain.gain.setTargetAtTime(effDrive * 0.9, now, tc);
      } catch {
        // Keep audio running if drive automation throws
      }
    }

    if (
      this.delayNodeL &&
      this.delayNodeR &&
      this.delayFeedbackL &&
      this.delayFeedbackR &&
      this.delayDryGain &&
      this.delayWetGain
    ) {
      try {
        const timeL = this.fxParams.delayTime;
        const timeR = Math.min(1.45, this.fxParams.delayTime * 0.75);
        this.delayNodeL.delayTime.setTargetAtTime(timeL, now, 0.04);
        this.delayNodeR.delayTime.setTargetAtTime(timeR, now, 0.04);
        this.delayFeedbackL.gain.setTargetAtTime(this.fxParams.delayFeedback, now, tc);
        this.delayFeedbackR.gain.setTargetAtTime(this.fxParams.delayFeedback * 0.92, now, tc);

        const effDelayMix = clampParam(this.fxParams.delayMix + prof.delayBias, 0, 1, this.fxParams.delayMix);
        this.delayDryGain.gain.setTargetAtTime(1 - effDelayMix * 0.3, now, tc);
        this.delayWetGain.gain.setTargetAtTime(effDelayMix * 0.65, now, tc);
      } catch {
        // Keep audio running if delay automation throws
      }
    }

    if (this.reverbDryGain && this.reverbWetGain) {
      try {
        const effReverbMix = clampParam(this.fxParams.reverbMix + prof.reverbBias, 0, 1, this.fxParams.reverbMix);
        this.reverbDryGain.gain.setTargetAtTime(1 - effReverbMix * 0.35, now, tc);
        this.reverbWetGain.gain.setTargetAtTime(effReverbMix * 0.85, now, tc);
      } catch {
        // Keep audio running if reverb automation throws
      }
    }

    try {
      this.masterGain.gain.setTargetAtTime(this.fxParams.masterVolume, now, tc);
    } catch {
      this.masterGain.gain.value = this.fxParams.masterVolume;
    }
  }

  private createNoiseBuffer(durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(this.context.sampleRate * durationSec));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createReverbImpulse(durationSec: number, decay: number): AudioBuffer {
    const sampleRate = this.context.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const impulse = this.context.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const progress = i / length;
        const env = Math.pow(1 - progress, decay);
        const white = Math.random() * 2 - 1;
        const damp = 0.22 + 0.58 * (1 - progress);
        lp = lp + damp * (white - lp);
        channelData[i] = lp * env * 0.85;
      }
    }
    return impulse;
  }

  private startScriptProcessorRecorder(): void {
    this.stopScriptProcessorRecorder();
    if (typeof this.context.createScriptProcessor !== 'function') return;
    const proc = this.context.createScriptProcessor(4096, 2, 2);
    const silentSink = this.context.createGain();
    silentSink.gain.value = 0;
    proc.onaudioprocess = (ev) => {
      if (!this.isRecording) return;
      const inL = ev.inputBuffer.getChannelData(0);
      const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
      const pcm = floatToInt16Interleaved(inL, inR);
      if (pcm.byteLength > 0) {
        this.recordedChunks.push(pcm);
        this.recordedFrames += Math.floor(pcm.byteLength / 4);
        this.callbacks.onRecordingChunk?.(pcm);
      }
    };
    this.limiter.connect(proc);
    proc.connect(silentSink);
    silentSink.connect(this.context.destination);
    this.recorderScriptNode = proc;
  }

  private stopScriptProcessorRecorder(): void {
    if (!this.recorderScriptNode) return;
    try {
      this.recorderScriptNode.onaudioprocess = null;
      this.limiter.disconnect(this.recorderScriptNode);
      this.recorderScriptNode.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.recorderScriptNode = null;
  }

  // -------------------------------------------------------------------------
  // Real-Time Lookahead Arrangement Sequencer & Synthesizer Voices
  // -------------------------------------------------------------------------

  private schedulerTick(): void {
    if (!this.isPlaying) return;
    const lookaheadSec = 0.12;
    const bpm = this.getActiveBpm();
    const sixteenthSec = 60 / bpm / 4;

    if (this.nextNoteTime < this.context.currentTime - 0.15) {
      this.nextNoteTime = this.context.currentTime + 0.04;
    }

    while (this.nextNoteTime < this.context.currentTime + lookaheadSec) {
      const step = this.currentStep;
      const swingOffset = step % 2 === 1 ? this.profile.swing * sixteenthSec * 0.55 : 0;
      const scheduleTime = this.nextNoteTime + swingOffset;

      this.scheduleStep(step, this.currentBar, scheduleTime, sixteenthSec);
      this.callbacks.onStep?.(step, this.currentBar, this.currentSection);

      this.nextNoteTime += sixteenthSec;
      this.currentStep = (this.currentStep + 1) % 16;

      if (this.currentStep === 0) {
        this.currentBar = (this.currentBar + 1) % 4;
        this.barsElapsedInSection += 1;

        const energy = getSectionEnergy(this.currentSection, this.profiler.evolutionStyle);
        if (this.engineConfig.autoArrange !== false && this.barsElapsedInSection >= energy.barsInSection) {
          this.barsElapsedInSection = 0;
          this.currentSection = getNextSection(this.currentSection, this.profiler.evolutionStyle);
          this.callbacks.onSectionChange?.(this.currentSection);
          this.regenerateMotif();
        }

        if (this.currentBar === 0 && this.rng() < 0.45) {
          this.progressionIndex = (this.progressionIndex + 1) % CHORD_PROGRESSIONS.length;
          this.regenerateMotif();
        }
      }
    }
  }

  private getCreativityFactor(): number {
    return clampParam(this.engineConfig.temperature / 2.2, 0.08, 1.0, 0.5);
  }

  private getGuidanceFactor(): number {
    return clampParam(this.engineConfig.guidance / 6.0, 0.1, 1.0, 0.65);
  }

  private getEffectiveDensity(): number {
    return clampParam(this.engineConfig.density ?? this.profiler.defaultDensity, 0.05, 1.0, 0.72);
  }

  private getEffectiveBrightness(): number {
    const userBright = clampParam(
      this.engineConfig.brightness ?? this.profiler.defaultBrightness,
      0.05,
      1.0,
      0.65
    );
    return clampParam(this.profile.brightness * 0.55 + userBright * 0.45, 0.1, 1.0, 0.6);
  }

  private getScaleMidi(degree: number, octaveOffset = 0): number {
    const scale = this.profile.scaleIntervals;
    const len = scale.length;
    const wrapped = ((degree % len) + len) % len;
    const oct = Math.floor(degree / len) + octaveOffset;
    return this.profile.rootMidi + oct * 12 + scale[wrapped];
  }

  private triggerSidechainDuck(time: number, depth: number, sixteenthSec: number): void {
    if (depth <= 0.02) return;
    const duckGain = Math.max(0.12, 1 - depth * 0.85);
    const release = Math.min(0.32, sixteenthSec * 2.8);
    const param = this.sidechainBus.gain;
    param.cancelScheduledValues(time);
    param.setValueAtTime(1.0, time);
    param.linearRampToValueAtTime(duckGain, time + 0.012);
    param.exponentialRampToValueAtTime(1.0, time + release);
  }

  private createPanNode(pan: number): AudioNode {
    if (typeof this.context.createStereoPanner === 'function') {
      try {
        const p = this.context.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, pan));
        return p;
      } catch {
        // Fall through to GainNode bypass
      }
    }
    return this.context.createGain();
  }

  private scheduleStep(step: number, bar: number, time: number, sixteenthSec: number): void {
    const p = this.profile;
    const prof = this.profiler;
    const energy = getSectionEnergy(this.currentSection, prof.evolutionStyle);
    const creativity = this.getCreativityFactor();
    const guidance = this.getGuidanceFactor();
    const density = this.getEffectiveDensity();
    const brightness = clampParam(this.getEffectiveBrightness() * energy.filterOpenness, 0.12, 1.0, 0.65);

    const progression = CHORD_PROGRESSIONS[this.progressionIndex];
    const chordDegree = progression[bar % progression.length];
    const isLastBarOfSection = this.barsElapsedInSection >= energy.barsInSection - 1;

    // 0. Crash impact on drop entry & noise tension riser during final bar of build
    if (energy.hasImpact && step === 0 && this.barsElapsedInSection === 0) {
      this.triggerCrashImpact(time, 0.34 * prof.drumMult);
    }
    if (energy.hasRiser && isLastBarOfSection && step === 0) {
      this.triggerRiserSweep(time, sixteenthSec * 16, 0.22);
    }

    // 1. Kick drum + sidechain ducking trigger
    const kickBase = p.kickPattern[step];
    const kickProb = p.kickDensity * energy.drumScale * (0.55 + density * 0.45) * (0.65 + guidance * 0.35);
    const shouldKick =
      (kickBase > 0 && (this.rng() < kickProb || (step === 0 && energy.drumScale >= 0.5))) ||
      (energy.section === 'drop' && step === 14 && creativity > 0.5 && this.rng() < creativity * 0.35);

    if (shouldKick && !(energy.hasRiser && isLastBarOfSection && step >= 12)) {
      const vel = (kickBase > 0 ? kickBase : 0.65) * (0.86 + 0.14 * this.rng()) * Math.min(1.15, prof.drumMult);
      this.triggerKick(time, vel);
      this.triggerSidechainDuck(time, prof.sidechainDepth * energy.drumScale, sixteenthSec);
    }

    // 2. Snare / clap + accelerating build fill
    const snareBase = p.snarePattern[step];
    const inBuildFill = energy.hasRiser && isLastBarOfSection && (step >= 8 || step % 2 === 0);
    if (inBuildFill) {
      const ramp = (step + 1) / 16;
      const shouldFill = step >= 12 || step % 2 === 0;
      if (shouldFill) {
        this.triggerSnare(time, (0.35 + ramp * 0.65) * prof.drumMult, 0.18);
      }
    } else if (snareBase > 0 && this.rng() < p.snareDensity * energy.drumScale * (0.6 + density * 0.4)) {
      this.triggerSnare(time, snareBase * (0.82 + 0.18 * this.rng()) * prof.drumMult, (this.rng() - 0.5) * 0.2);
    }

    // 3. Stereo hi-hats
    const hatBase = p.hatPattern[step];
    if (hatBase > 0 && this.rng() < p.hatDensity * energy.drumScale * (0.45 + density * 0.55)) {
      const isOpen = step % 4 === 2 && this.rng() < (energy.section === 'drop' ? 0.52 : 0.32);
      const pan = step % 2 === 0 ? -0.28 : 0.28;
      this.triggerHiHat(time, hatBase * (0.7 + 0.3 * this.rng()) * prof.drumMult, isOpen, pan);
    }

    // 4. Bass + sub layer with acid resonance sweep
    const bassGate = p.bassPattern[step];
    if (bassGate > 0 && p.bassLevel > 0.05 && energy.bassScale > 0.15) {
      const bassDeg = step >= 12 && this.rng() < creativity * 0.45 ? chordDegree + 2 : chordDegree;
      const bassMidi = this.getScaleMidi(bassDeg, 0);
      const bassDur = sixteenthSec * (step % 4 === 0 ? 1.85 : 1.12);
      const vel = bassGate * p.bassLevel * energy.bassScale * prof.bassMult;
      this.triggerBass(time, midiToFreq(bassMidi), bassDur, vel, brightness);
    }

    // 5. Lush 7th/9th detuned pad chord bed with analog tape drift
    if (step === 0 && p.padLevel > 0.05) {
      const chordMidis = buildChordVoicing(
        this.profile.rootMidi,
        this.profile.scaleIntervals,
        chordDegree,
        prof.chordRichness
      );
      this.triggerPadChord(
        time,
        chordMidis.map(midiToFreq),
        sixteenthSec * 16.4,
        p.padLevel * 0.21 * prof.padMult * energy.padScale,
        brightness
      );
    }

    // 6. Motif-based melodic arpeggio / lead voice
    const motifNote = this.motifPhrase[step];
    if (motifNote && p.arpLevel > 0.05 && this.rng() < 0.72 + density * 0.28) {
      const midi = this.getScaleMidi(chordDegree + motifNote.degreeOffset, motifNote.octaveOffset);
      const dur = sixteenthSec * motifNote.lengthBeats * (0.9 + this.rng() * 0.25);
      const gain = p.arpLevel * 0.18 * prof.arpMult * energy.arpScale * motifNote.velocity;
      const pan = Math.sin(step * 0.8) * 0.42;
      this.triggerArpNote(time, midiToFreq(midi), dur, gain, brightness, pan);
    }

    // 7. Expressive formant vocal/choir synth layer (soars in Vocal Modeling, Cinematic & breaks)
    const vocalActiveLevel = p.vocalLevel * prof.vocalMult * energy.vocalScale;
    if (vocalActiveLevel > 0.22 && (step === 0 || (step === 8 && this.rng() < 0.55))) {
      const vDeg = step === 0 ? chordDegree + 4 : chordDegree + 2 + Math.floor(this.rng() * 3);
      const vocalMidi = this.getScaleMidi(vDeg, 2);
      const vowel = VOWEL_CYCLE[(bar + (step === 8 ? 2 : 0)) % VOWEL_CYCLE.length];
      this.triggerFormantVocal(
        time,
        midiToFreq(vocalMidi),
        sixteenthSec * (step === 0 ? 7.8 : 7.2),
        Math.min(0.24, vocalActiveLevel * 0.14),
        vowel
      );
    }
  }

  private triggerKick(time: number, velocity: number): void {
    const osc = this.context.createOscillator();
    const clickOsc = this.context.createOscillator();
    const gain = this.context.createGain();
    const clickGain = this.context.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(152, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.08);
    osc.frequency.exponentialRampToValueAtTime(28, time + 0.28);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.7 * velocity, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.32);

    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(1700, time);
    clickOsc.frequency.exponentialRampToValueAtTime(125, time + 0.015);
    clickGain.gain.setValueAtTime(0.15 * velocity, time);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.02);

    osc.connect(gain);
    clickOsc.connect(clickGain);
    gain.connect(this.synthBus);
    clickGain.connect(this.synthBus);

    osc.start(time);
    clickOsc.start(time);
    osc.stop(time + 0.34);
    clickOsc.stop(time + 0.025);
  }

  private triggerSnare(time: number, velocity: number, pan = 0): void {
    const panNode = this.createPanNode(pan);
    const noise = this.context.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2000 + this.getEffectiveBrightness() * 1400, time);
    filter.Q.value = 0.85;

    const nGain = this.context.createGain();
    nGain.gain.setValueAtTime(0.0001, time);
    nGain.gain.linearRampToValueAtTime(0.32 * velocity, time + 0.003);
    nGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(panNode);

    const body = this.context.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(215, time);
    body.frequency.exponentialRampToValueAtTime(110, time + 0.07);
    const bGain = this.context.createGain();
    bGain.gain.setValueAtTime(0.22 * velocity, time);
    bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);

    body.connect(bGain);
    bGain.connect(panNode);
    panNode.connect(this.synthBus);

    noise.start(time);
    noise.stop(time + 0.18);
    body.start(time);
    body.stop(time + 0.1);
  }

  private triggerHiHat(time: number, velocity: number, isOpen: boolean, pan = 0): void {
    const noise = this.context.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const hp = this.context.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(isOpen ? 6500 : 8800, time);

    const gain = this.context.createGain();
    const decay = isOpen ? 0.2 : 0.044;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.14 * velocity, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

    const panNode = this.createPanNode(pan);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(panNode);
    panNode.connect(this.synthBus);

    noise.start(time);
    noise.stop(time + decay + 0.01);
  }

  private triggerCrashImpact(time: number, velocity: number): void {
    const noise = this.context.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = this.context.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4200, time);
    hp.frequency.exponentialRampToValueAtTime(2200, time + 1.4);

    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 1.6);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.synthBus);
    noise.start(time);
    noise.stop(time + 1.65);
  }

  private triggerRiserSweep(time: number, duration: number, velocity: number): void {
    const noise = this.context.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.context.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.0;
    bp.frequency.setValueAtTime(260, time);
    bp.frequency.exponentialRampToValueAtTime(7200, time + duration);

    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(velocity, time + duration * 0.94);
    gain.gain.linearRampToValueAtTime(0.0001, time + duration);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.sidechainBus);
    noise.start(time);
    noise.stop(time + duration + 0.05);
  }

  private triggerBass(
    time: number,
    freq: number,
    duration: number,
    velocity: number,
    brightness: number
  ): void {
    const osc = this.context.createOscillator();
    const sub = this.context.createOscillator();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();

    osc.type = this.profile.bassWaveform;
    osc.frequency.setValueAtTime(freq, time);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq * 0.5, time);

    const acidBoost = this.profiler.id === 'HYPNOTIC' || this.profiler.id === 'ENERGETIC' ? 1.45 : 1.0;
    const maxCut = 260 + brightness * 1750 * acidBoost;
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(
      Math.min(10, Math.max(0.8, this.profile.resonance * 0.9 + this.profiler.resonanceBias * 0.5)),
      time
    );
    filter.frequency.setValueAtTime(maxCut, time);
    filter.frequency.exponentialRampToValueAtTime(105, time + Math.min(duration, 0.28));

    const subGain = this.context.createGain();
    subGain.gain.value = 0.58;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.32 * velocity, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.04);

    osc.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(gain);
    gain.connect(this.sidechainBus);

    osc.start(time);
    sub.start(time);
    osc.stop(time + duration + 0.05);
    sub.stop(time + duration + 0.05);
  }

  private triggerPadChord(
    time: number,
    freqs: number[],
    duration: number,
    gainPeak: number,
    brightness: number
  ): void {
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    const baseCut = 380 + brightness * 2000;
    filter.frequency.setValueAtTime(baseCut * 0.72, time);
    filter.frequency.linearRampToValueAtTime(baseCut * 1.48, time + duration * 0.5);
    filter.frequency.linearRampToValueAtTime(baseCut * 0.68, time + duration);
    filter.Q.value = 0.95;

    const env = this.context.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainPeak, time + Math.min(0.9, duration * 0.25));
    env.gain.setValueAtTime(gainPeak * 0.85, time + duration * 0.74);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.6);

    filter.connect(env);
    env.connect(this.sidechainBus);

    const drift = this.profiler.analogDriftCents;
    for (let i = 0; i < freqs.length; i++) {
      const osc = this.context.createOscillator();
      osc.type = this.profile.waveform === 'square' ? 'sawtooth' : this.profile.waveform;
      osc.frequency.setValueAtTime(freqs[i], time);

      const detuneBase = (i - (freqs.length - 1) / 2) * (6.5 + drift * 0.4);
      osc.detune.setValueAtTime(detuneBase, time);
      if (drift > 2) {
        osc.detune.linearRampToValueAtTime(detuneBase + (i % 2 === 0 ? drift : -drift), time + duration * 0.5);
        osc.detune.linearRampToValueAtTime(detuneBase, time + duration);
      }

      const panVal = freqs.length > 1 ? (i / (freqs.length - 1)) * 1.1 - 0.55 : 0;
      const panNode = this.createPanNode(panVal);
      const voiceGain = this.context.createGain();
      voiceGain.gain.value = 1 / Math.max(1, freqs.length);

      osc.connect(voiceGain);
      voiceGain.connect(panNode);
      panNode.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.65);
    }
  }

  private triggerArpNote(
    time: number,
    freq: number,
    duration: number,
    gainPeak: number,
    brightness: number,
    pan = 0
  ): void {
    const osc1 = this.context.createOscillator();
    const osc2 = this.context.createOscillator();
    const filter = this.context.createBiquadFilter();
    const env = this.context.createGain();
    const panNode = this.createPanNode(pan);

    osc1.type = this.profile.waveform;
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 1.004, time);

    const drift = (this.rng() - 0.5) * this.profiler.analogDriftCents;
    osc1.detune.setValueAtTime(drift, time);

    filter.type = 'lowpass';
    filter.Q.value = Math.min(7, Math.max(0.8, this.profile.resonance * 0.75 + this.profiler.resonanceBias * 0.35));
    const startCut = 650 + brightness * 4400;
    filter.frequency.setValueAtTime(startCut, time);
    filter.frequency.exponentialRampToValueAtTime(280, time + duration);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainPeak, time + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.09);

    const osc2Gain = this.context.createGain();
    osc2Gain.gain.value = 0.45;

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(env);
    env.connect(panNode);
    panNode.connect(this.sidechainBus);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + duration + 0.1);
    osc2.stop(time + duration + 0.1);
  }

  /**
   * Formant-filtered choir/vocal lead voice tuned to acoustic vowel frequencies.
   */
  private triggerFormantVocal(
    time: number,
    freq: number,
    duration: number,
    gainPeak: number,
    vowel: VowelName
  ): void {
    const osc1 = this.context.createOscillator();
    const osc2 = this.context.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, time);
    osc2.frequency.setValueAtTime(freq * 1.005, time);

    // Gentle expressive vibrato via LFO
    const vibrato = this.context.createOscillator();
    const vibGain = this.context.createGain();
    vibrato.frequency.value = 5.2;
    vibGain.gain.value = 5.5;
    vibrato.connect(vibGain);
    vibGain.connect(osc1.detune);
    vibGain.connect(osc2.detune);

    const env = this.context.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainPeak, time + Math.min(0.32, duration * 0.25));
    env.gain.setValueAtTime(gainPeak * 0.85, time + duration * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration + 0.28);

    const [f1, f2, f3] = getFormantFrequencies(vowel);
    const formantFreqs = [f1, f2, f3];
    const formantGains = [0.62, 0.42, 0.22];

    for (let i = 0; i < 3; i++) {
      const bp = this.context.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(formantFreqs[i], time);
      bp.Q.value = i === 0 ? 5.5 : 7.5;
      const g = this.context.createGain();
      g.gain.value = formantGains[i];

      osc1.connect(bp);
      osc2.connect(bp);
      bp.connect(g);
      g.connect(env);
    }

    env.connect(this.sidechainBus);

    vibrato.start(time);
    osc1.start(time);
    osc2.start(time);
    vibrato.stop(time + duration + 0.32);
    osc1.stop(time + duration + 0.32);
    osc2.stop(time + duration + 0.32);
  }
}

export default WebAudioSynthEngine;
