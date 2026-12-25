class LivePcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.inputSampleRate = 48000;
    this.ratio = this.inputSampleRate / sampleRate;
    this.chunks = [];
    this.totalInputFrames = 0;
    this.readFrame = 0;

    this.playing = false;
    this.buffering = true;
    this.prebufferFrames = Math.round(this.inputSampleRate * 0.45);
    this.rebufferFrames = Math.round(this.inputSampleRate * 0.14);
    this.isRebuffering = false;

    this.recording = false;
    this.recBuf = new Int16Array(16384);
    this.recOffset = 0;

    this.envGain = 0;
    this.fadeInStep = 1 / Math.max(1, Math.round(sampleRate * 0.015));
    this.decayFactor = Math.exp(-6 / Math.max(1, Math.round(sampleRate * 0.012)));
    this.lastL = 0;
    this.lastR = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'pcm' && msg.buffer instanceof ArrayBuffer) {
        if (!this.playing) return;
        const sampleCount = Math.floor(msg.buffer.byteLength / 2);
        const frameCount = Math.floor(sampleCount / 2);
        if (frameCount <= 0) return;
        const samples = new Int16Array(msg.buffer, 0, frameCount * 2);
        this.chunks.push({ samples, frameCount });
        this.totalInputFrames += frameCount;
        return;
      }

      if (msg.type === 'start') {
        const prebufferMs = typeof msg.prebufferMs === 'number' ? msg.prebufferMs : 450;
        const rebufferMs = typeof msg.rebufferMs === 'number' ? msg.rebufferMs : 140;
        this.prebufferFrames = Math.round(this.inputSampleRate * (prebufferMs / 1000));
        this.rebufferFrames = Math.round(this.inputSampleRate * (rebufferMs / 1000));
        this.playing = true;
        this.buffering = true;
        this.isRebuffering = false;
        this.envGain = 0;
        return;
      }

      if (msg.type === 'stop') {
        this.playing = false;
        this.buffering = true;
        this.isRebuffering = false;
        this.chunks.length = 0;
        this.totalInputFrames = 0;
        this.readFrame = 0;
        this.envGain = 0;
        return;
      }

      if (msg.type === 'setRecording') {
        if (msg.enabled) {
          this.recording = true;
          this.recOffset = 0;
        } else {
          this.recording = false;
          if (this.recOffset > 0) {
            const tail = this.recBuf.slice(0, this.recOffset).buffer;
            this.port.postMessage({ type: 'recorded', buffer: tail }, [tail]);
            this.recOffset = 0;
          }
          this.port.postMessage({ type: 'recordedDone' });
        }
        return;
      }
    };
  }

  pushRecordedSample(sampleL, sampleR) {
    if (!this.recording) return;
    const cl = sampleL < -1 ? -1 : sampleL > 1 ? 1 : sampleL;
    const cr = sampleR < -1 ? -1 : sampleR > 1 ? 1 : sampleR;
    this.recBuf[this.recOffset++] = cl < 0 ? Math.round(cl * 0x8000) : Math.round(cl * 0x7fff);
    this.recBuf[this.recOffset++] = cr < 0 ? Math.round(cr * 0x8000) : Math.round(cr * 0x7fff);
    if (this.recOffset >= this.recBuf.length) {
      const completed = this.recBuf.buffer;
      this.port.postMessage({ type: 'recorded', buffer: completed }, [completed]);
      this.recBuf = new Int16Array(16384);
      this.recOffset = 0;
    }
  }

  readStereoFrame(intIndex) {
    let idx = intIndex;
    for (let c = 0; c < this.chunks.length; c++) {
      const chunk = this.chunks[c];
      if (idx < chunk.frameCount) {
        const base = idx * 2;
        return [chunk.samples[base] / 32768.0, chunk.samples[base + 1] / 32768.0];
      }
      idx -= chunk.frameCount;
    }
    return [0, 0];
  }

  consumeFrames(count) {
    let remaining = count;
    while (remaining > 0 && this.chunks.length > 0) {
      const head = this.chunks[0];
      if (remaining >= head.frameCount) {
        remaining -= head.frameCount;
        this.totalInputFrames -= head.frameCount;
        this.chunks.shift();
      } else {
        head.samples = head.samples.subarray(remaining * 2);
        head.frameCount -= remaining;
        this.totalInputFrames -= remaining;
        remaining = 0;
      }
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1] || output[0];
    const blockSize = outL.length;

    if (!this.playing) {
      for (let i = 0; i < blockSize; i++) {
        this.lastL *= this.decayFactor;
        this.lastR *= this.decayFactor;
        outL[i] = Math.abs(this.lastL) < 1e-6 ? 0 : this.lastL;
        if (outR !== outL) outR[i] = Math.abs(this.lastR) < 1e-6 ? 0 : this.lastR;
      }
      if (Math.abs(this.lastL) < 1e-6) this.lastL = 0;
      if (Math.abs(this.lastR) < 1e-6) this.lastR = 0;
      return true;
    }

    if (this.buffering) {
      const threshold = this.isRebuffering ? this.rebufferFrames : this.prebufferFrames;
      if (this.totalInputFrames >= threshold) {
        this.buffering = false;
        if (!this.isRebuffering) {
          this.port.postMessage({ type: 'playing' });
        }
        this.isRebuffering = false;
        this.envGain = 0;
      } else {
        for (let i = 0; i < blockSize; i++) {
          this.lastL *= this.decayFactor;
          this.lastR *= this.decayFactor;
          outL[i] = Math.abs(this.lastL) < 1e-6 ? 0 : this.lastL;
          if (outR !== outL) outR[i] = Math.abs(this.lastR) < 1e-6 ? 0 : this.lastR;
        }
        return true;
      }
    }

    for (let i = 0; i < blockSize; i++) {
      const intPos = Math.floor(this.readFrame);
      const frac = this.readFrame - intPos;
      const needed = frac > 0 ? intPos + 2 : intPos + 1;

      if (needed > this.totalInputFrames) {
        this.consumeFrames(Math.min(intPos, this.totalInputFrames));
        this.readFrame = 0;
        this.buffering = true;
        this.isRebuffering = true;
        this.envGain = 0;
        for (let j = i; j < blockSize; j++) {
          this.lastL *= this.decayFactor;
          this.lastR *= this.decayFactor;
          outL[j] = Math.abs(this.lastL) < 1e-6 ? 0 : this.lastL;
          if (outR !== outL) outR[j] = Math.abs(this.lastR) < 1e-6 ? 0 : this.lastR;
        }
        return true;
      }

      let sampleL;
      let sampleR;
      if (this.ratio === 1) {
        const [l, r] = this.readStereoFrame(intPos);
        sampleL = l;
        sampleR = r;
      } else {
        const [l0, r0] = this.readStereoFrame(intPos);
        const [l1, r1] = this.readStereoFrame(intPos + 1);
        sampleL = l0 + frac * (l1 - l0);
        sampleR = r0 + frac * (r1 - r0);
      }

      if (this.envGain < 1) {
        this.envGain = Math.min(1, this.envGain + this.fadeInStep);
      }
      sampleL *= this.envGain;
      sampleR *= this.envGain;

      outL[i] = sampleL;
      if (outR !== outL) outR[i] = sampleR;
      this.lastL = sampleL;
      this.lastR = sampleR;
      this.pushRecordedSample(sampleL, sampleR);

      this.readFrame += this.ratio;
    }

    const wholeFramesConsumed = Math.floor(this.readFrame);
    if (wholeFramesConsumed > 0) {
      this.consumeFrames(wholeFramesConsumed);
      this.readFrame -= wholeFramesConsumed;
    }

    return true;
  }
}

registerProcessor('live-pcm-processor', LivePcmProcessor);

class MixRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.recording = false;
    this.recBuf = new Int16Array(16384);
    this.recOffset = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'setRecording') {
        if (msg.enabled) {
          this.recording = true;
          this.recOffset = 0;
        } else {
          this.recording = false;
          if (this.recOffset > 0) {
            const tail = this.recBuf.slice(0, this.recOffset).buffer;
            this.port.postMessage({ type: 'recorded', buffer: tail }, [tail]);
            this.recOffset = 0;
          }
          this.port.postMessage({ type: 'recordedDone' });
        }
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (output && output.length > 0) {
      for (let ch = 0; ch < output.length; ch++) {
        output[ch].fill(0);
      }
    }
    if (!this.recording || !input || input.length === 0) return true;

    const inL = input[0];
    const inR = input[1] || input[0];
    const len = inL.length;

    for (let i = 0; i < len; i++) {
      const cl = inL[i] < -1 ? -1 : inL[i] > 1 ? 1 : inL[i];
      const cr = inR[i] < -1 ? -1 : inR[i] > 1 ? 1 : inR[i];
      this.recBuf[this.recOffset++] = cl < 0 ? Math.round(cl * 0x8000) : Math.round(cl * 0x7fff);
      this.recBuf[this.recOffset++] = cr < 0 ? Math.round(cr * 0x8000) : Math.round(cr * 0x7fff);
      if (this.recOffset >= this.recBuf.length) {
        const completed = this.recBuf.buffer;
        this.port.postMessage({ type: 'recorded', buffer: completed }, [completed]);
        this.recBuf = new Int16Array(16384);
        this.recOffset = 0;
      }
    }
    return true;
  }
}

registerProcessor('mix-recorder-processor', MixRecorderProcessor);

