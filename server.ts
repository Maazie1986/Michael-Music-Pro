import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  MusicGenerationMode,
  type LiveMusicGenerationConfig,
  type LiveMusicServerMessage,
  type LiveMusicSession,
  type WeightedPrompt,
} from '@google/genai';

import {
  buildCacheKey,
  classifyFallbackReason,
  FallbackCooldownTracker,
  isQuotaOrRateLimitError,
  TrackAudioCache,
  type FallbackReason,
} from './stream-cache.ts';

const PORT = Number(process.env.PORT) || 3000;
const LYRIA_MODEL = 'lyria-realtime-exp';
const VALID_MODES = new Set<string>(Object.values(MusicGenerationMode));
const MAX_CAPTURE_BYTES_PER_TRACK = 3 * 1024 * 1024;
const MIN_CACHE_BYTES_TO_SAVE = 96 * 1024;

const trackCache = new TrackAudioCache({
  maxEntries: 24,
  maxTotalBytes: 48 * 1024 * 1024,
  maxBytesPerTrack: MAX_CAPTURE_BYTES_PER_TRACK,
  ttlMs: 30 * 60 * 1000,
});
const upstreamCooldown = new FallbackCooldownTracker(60_000);

const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
const liveMusicAi = apiKey
  ? new GoogleGenAI({
      apiKey,
      apiVersion: 'v1alpha',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

interface ClientCommand {
  type: string;
  config?: Record<string, unknown>;
  weightedPrompts?: unknown[];
}

function clampNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(max, Math.max(min, value));
}

function sanitizeConfig(raw: unknown): LiveMusicGenerationConfig {
  if (!raw || typeof raw !== 'object') return {};
  const input = raw as Record<string, unknown>;
  const config: LiveMusicGenerationConfig = {};

  const temperature = clampNumber(input.temperature, 0, 3);
  if (temperature !== undefined) config.temperature = temperature;

  const topK = clampNumber(input.topK, 1, 1000);
  if (topK !== undefined) config.topK = Math.round(topK);

  const guidance = clampNumber(input.guidance, 0, 6);
  if (guidance !== undefined) config.guidance = guidance;

  const bpm = clampNumber(input.bpm, 60, 200);
  if (bpm !== undefined) config.bpm = Math.round(bpm);

  const density = clampNumber(input.density, 0, 1);
  if (density !== undefined) config.density = density;

  const brightness = clampNumber(input.brightness, 0, 1);
  if (brightness !== undefined) config.brightness = brightness;

  if (typeof input.seed === 'number' && Number.isFinite(input.seed)) {
    config.seed = Math.trunc(input.seed);
  }

  if (typeof input.musicGenerationMode === 'string' && VALID_MODES.has(input.musicGenerationMode)) {
    config.musicGenerationMode = input.musicGenerationMode as MusicGenerationMode;
  }

  return config;
}

function sanitizePrompts(raw: unknown): WeightedPrompt[] {
  if (!Array.isArray(raw)) return [];
  const prompts: WeightedPrompt[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const text = typeof entry.text === 'string' ? entry.text.slice(0, 500) : '';
    const weight = typeof entry.weight === 'number' && Number.isFinite(entry.weight) ? entry.weight : 0;
    if (weight > 0) {
      prompts.push({ text, weight });
    }
  }
  return prompts;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const cooldown = upstreamCooldown.getStatus();
    res.json({
      ok: true,
      cache: trackCache.getStats(),
      upstreamAvailable: Boolean(liveMusicAi) && !cooldown.active,
      retryAfterMs: cooldown.retryAfterMs,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/api/live-music', perMessageDeflate: false });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const tracked = client as WebSocket & { isAlive?: boolean };
      if (tracked.isAlive === false) {
        client.terminate();
        continue;
      }
      tracked.isAlive = false;
      client.ping();
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', async (clientWs) => {
    const trackedWs = clientWs as WebSocket & { isAlive?: boolean };
    trackedWs.isAlive = true;
    clientWs.on('pong', () => {
      trackedWs.isAlive = true;
    });

    let session: LiveMusicSession | null = null;
    let isClientClosed = false;
    let isPlaying = false;
    const pendingCommands: ClientCommand[] = [];

    let currentConfig: LiveMusicGenerationConfig = {};
    let currentPrompts: WeightedPrompt[] = [];
    let currentCacheKey = buildCacheKey(currentPrompts, currentConfig);
    let capturedChunks: Buffer[] = [];
    let capturedBytes = 0;
    let cacheReplayTimer: ReturnType<typeof setInterval> | null = null;
    let cacheReplayChunks: Buffer[] = [];
    let cacheReplayIndex = 0;
    let forceFreshGeneration = false;

    const sendToClient = (payload: unknown) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const sendBinaryToClient = (pcm: Buffer) => {
      if (clientWs.readyState === WebSocket.OPEN && clientWs.bufferedAmount < 4 * 1024 * 1024) {
        clientWs.send(pcm, { binary: true });
      }
    };

    const emitFallback = (reason: FallbackReason, message: string, retryAfterMs = 60_000) => {
      sendToClient({
        type: 'fallback',
        source: 'local-synth',
        reason,
        isQuota: reason === 'quota' || reason === 'rate_limit',
        retryAfterMs,
        message,
      });
    };

    const stopCacheReplay = () => {
      if (cacheReplayTimer) {
        clearInterval(cacheReplayTimer);
        cacheReplayTimer = null;
      }
      cacheReplayChunks = [];
      cacheReplayIndex = 0;
    };

    const flushCapturedTrackToCache = () => {
      if (capturedBytes >= MIN_CACHE_BYTES_TO_SAVE && capturedChunks.length > 0 && currentPrompts.length > 0) {
        trackCache.set(currentCacheKey, capturedChunks);
      }
      capturedChunks = [];
      capturedBytes = 0;
    };

    const refreshCacheKey = () => {
      const nextKey = buildCacheKey(currentPrompts, currentConfig);
      if (nextKey !== currentCacheKey) {
        flushCapturedTrackToCache();
        stopCacheReplay();
        currentCacheKey = nextKey;
        forceFreshGeneration = false;
      }
    };

    const startCacheReplay = (cacheKey: string): boolean => {
      const entry = trackCache.get(cacheKey);
      if (!entry || entry.chunks.length === 0) return false;
      stopCacheReplay();
      cacheReplayChunks = entry.chunks;
      cacheReplayIndex = 0;
      sendToClient({ type: 'cacheHit', source: 'cache', cachedChunks: entry.chunks.length });

      // Stream cached PCM chunks continuously without consuming upstream quota
      cacheReplayTimer = setInterval(() => {
        if (isClientClosed || !isPlaying || clientWs.readyState !== WebSocket.OPEN) {
          stopCacheReplay();
          return;
        }
        const chunk = cacheReplayChunks[cacheReplayIndex];
        if (chunk) {
          sendBinaryToClient(chunk);
        }
        cacheReplayIndex = (cacheReplayIndex + 1) % cacheReplayChunks.length;
      }, 220);

      // Push initial chunk immediately to keep playback responsive
      const firstChunk = cacheReplayChunks[0];
      if (firstChunk) {
        sendBinaryToClient(firstChunk);
        cacheReplayIndex = cacheReplayChunks.length > 1 ? 1 : 0;
      }
      return true;
    };

    const handleUpstreamFailure = (rawError: unknown) => {
      const errText = rawError instanceof Error ? rawError.message : String(rawError);
      const reason = classifyFallbackReason(errText);
      const isQuota = isQuotaOrRateLimitError(errText);
      const retryAfterMs = reason === 'rate_limit' ? 30_000 : isQuota ? 60_000 : 15_000;

      if (isQuota) {
        upstreamCooldown.markFailure(reason, errText, retryAfterMs);
      }

      if (isPlaying && startCacheReplay(currentCacheKey)) {
        return;
      }

      const userMessage =
        reason === 'rate_limit'
          ? 'API rate limit reached — playing seamlessly via built-in synth.'
          : isQuota
            ? 'API quota reached — playing seamlessly via built-in synth.'
            : 'Stream unavailable — playing seamlessly via built-in synth.';
      emitFallback(reason, userMessage, retryAfterMs);
    };

    const applyCommand = async (cmd: ClientCommand) => {
      switch (cmd.type) {
        case 'setConfig': {
          currentConfig = sanitizeConfig(cmd.config);
          refreshCacheKey();
          if (session) {
            await session.setMusicGenerationConfig({ musicGenerationConfig: currentConfig });
          }
          break;
        }
        case 'setPrompts': {
          currentPrompts = sanitizePrompts(cmd.weightedPrompts);
          refreshCacheKey();
          if (session) {
            await session.setWeightedPrompts({ weightedPrompts: currentPrompts });
          }
          if (isPlaying && (!session || upstreamCooldown.getStatus().active)) {
            if (!startCacheReplay(currentCacheKey)) {
              const status = upstreamCooldown.getStatus();
              emitFallback(
                status.active ? status.reason : 'unavailable',
                'Switching to built-in synth to keep music playing.',
                status.retryAfterMs || 30_000
              );
            }
          }
          break;
        }
        case 'play': {
          isPlaying = true;
          const cooldown = upstreamCooldown.getStatus();

          // Serve cached track whenever available (unless resetContext asked for fresh audio) to save quota
          if (!forceFreshGeneration && currentPrompts.length > 0 && startCacheReplay(currentCacheKey)) {
            return;
          }
          forceFreshGeneration = false;

          if (!session || cooldown.active) {
            if (currentPrompts.length > 0 && startCacheReplay(currentCacheKey)) {
              return;
            }
            emitFallback(
              cooldown.active ? cooldown.reason : 'unavailable',
              cooldown.active
                ? 'API quota or rate limit active — playing seamlessly via built-in synth.'
                : 'Stream offline — playing seamlessly via built-in synth.',
              cooldown.retryAfterMs || 30_000
            );
            return;
          }

          stopCacheReplay();
          session.play();
          break;
        }
        case 'pause': {
          isPlaying = false;
          stopCacheReplay();
          flushCapturedTrackToCache();
          session?.pause();
          break;
        }
        case 'stop': {
          isPlaying = false;
          stopCacheReplay();
          flushCapturedTrackToCache();
          session?.stop();
          break;
        }
        case 'resetContext': {
          flushCapturedTrackToCache();
          stopCacheReplay();
          forceFreshGeneration = true;
          if (session) {
            session.resetContext();
          } else {
            const cooldown = upstreamCooldown.getStatus();
            emitFallback(
              cooldown.active ? cooldown.reason : 'unavailable',
              'Local synth context refreshed.',
              cooldown.retryAfterMs || 30_000
            );
          }
          break;
        }
        default:
          break;
      }
    };

    clientWs.on('message', async (rawData) => {
      let cmd: ClientCommand;
      try {
        const parsed = JSON.parse(rawData.toString());
        if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') {
          return;
        }
        cmd = parsed as ClientCommand;
      } catch {
        return;
      }

      if (!session && liveMusicAi && !upstreamCooldown.getStatus().active) {
        if (pendingCommands.length < 50) {
          pendingCommands.push(cmd);
        }
        return;
      }

      try {
        await applyCommand(cmd);
      } catch (err) {
        handleUpstreamFailure(err);
      }
    });

    clientWs.on('close', () => {
      isClientClosed = true;
      isPlaying = false;
      stopCacheReplay();
      flushCapturedTrackToCache();
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close errors
        }
        session = null;
      }
    });

    const initialCooldown = upstreamCooldown.getStatus();
    if (!liveMusicAi || initialCooldown.active) {
      sendToClient({ type: 'ready', mode: 'fallback' });
      emitFallback(
        initialCooldown.active ? initialCooldown.reason : 'unavailable',
        initialCooldown.active
          ? 'API quota or rate limit active — playing seamlessly via built-in synth.'
          : 'Live stream unavailable — playing seamlessly via built-in synth.',
        initialCooldown.retryAfterMs || 30_000
      );
      return;
    }

    try {
      const liveSession = await liveMusicAi.live.music.connect({
        model: LYRIA_MODEL,
        callbacks: {
          onmessage: (e: LiveMusicServerMessage) => {
            const audioChunks = e.serverContent?.audioChunks;
            if (audioChunks) {
              for (const chunk of audioChunks) {
                if (typeof chunk.data === 'string' && chunk.data.length > 0) {
                  const pcm = Buffer.from(chunk.data, 'base64');
                  if (capturedBytes + pcm.byteLength <= MAX_CAPTURE_BYTES_PER_TRACK) {
                    capturedChunks.push(pcm);
                    capturedBytes += pcm.byteLength;
                    if (capturedBytes >= MIN_CACHE_BYTES_TO_SAVE && currentPrompts.length > 0) {
                      trackCache.set(currentCacheKey, capturedChunks);
                    }
                  }
                  sendBinaryToClient(pcm);
                }
              }
            }
            if (e.filteredPrompt) {
              sendToClient({ type: 'filteredPrompt', filteredPrompt: e.filteredPrompt });
            }
          },
          onerror: (e: unknown) => {
            handleUpstreamFailure(e);
          },
          onclose: () => {
            flushCapturedTrackToCache();
            session = null;
            if (isPlaying) {
              if (!startCacheReplay(currentCacheKey)) {
                emitFallback('unavailable', 'Stream ended — continuing via built-in synth.', 15_000);
              }
            } else {
              sendToClient({ type: 'closed' });
            }
          },
        },
      });

      if (isClientClosed) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        return;
      }

      session = liveSession;
      upstreamCooldown.clear();
      while (pendingCommands.length > 0 && session && !isClientClosed) {
        const nextCmd = pendingCommands.shift();
        if (nextCmd) {
          try {
            await applyCommand(nextCmd);
          } catch (err) {
            handleUpstreamFailure(err);
          }
        }
      }

      sendToClient({ type: 'ready', mode: 'stream' });
    } catch (err) {
      handleUpstreamFailure(err);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'spa',
      });
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}
const noop = () => {};
export function createHotContext() {
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
      app.use(vite.middlewares);
    } catch {
      const distPath = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.use((_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
