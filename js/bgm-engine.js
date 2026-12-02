((NS) => {
  "use strict";

  /**
   * SoundFX & Seamless Gapless Looping Web Audio BGM Engine.
   * - Uses clean relative MP3 paths compatible with both file:// and HTTP/GitHub Pages.
   * - Pre-renders two bar-aligned gapless stereo loops (Normal & Tenpai) via OfflineAudioContext.
   */

  const AUDIO_FILES = {
    omanko: "./assets/audio/OM.mp3",
    ochinko: "./assets/audio/OC.mp3",
    manman: "./assets/audio/MM.mp3",
    chinchin: "./assets/audio/CC.mp3",
    omanman: "./assets/audio/OMM.mp3",
    ochinchin: "./assets/audio/OCC.mp3",
    osechinko: "./assets/audio/OSC.mp3",
    san_unko: "./assets/audio/SU.mp3",
    san_manko: "./assets/audio/SM.mp3",
    san_chinko: "./assets/audio/SC.mp3",
    san_unchi: "./assets/audio/SUC.mp3"
  };

  function midiToHz(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function createNoiseBuffer(ctx, durationSec) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x9e3779b9;
    for (let i = 0; i < length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    return buf;
  }

  function extractSeamlessLoopSlice(srcBuffer, loopStartFrame, loopFrames) {
    const out = new AudioBuffer({
      numberOfChannels: srcBuffer.numberOfChannels,
      length: loopFrames,
      sampleRate: srcBuffer.sampleRate
    });
    for (let ch = 0; ch < srcBuffer.numberOfChannels; ch++) {
      const src = srcBuffer.getChannelData(ch);
      const dst = out.getChannelData(ch);
      const end = Math.min(src.length, loopStartFrame + loopFrames);
      for (let i = 0; i < end - loopStartFrame; i++) {
        dst[i] = src[loopStartFrame + i];
      }
      const fadeLen = Math.min(128, Math.floor(loopFrames / 8));
      for (let i = 0; i < fadeLen; i++) {
        const alpha = i / fadeLen;
        const tailSample = loopStartFrame > fadeLen ? src[loopStartFrame - fadeLen + i] : dst[loopFrames - fadeLen + i];
        dst[i] = dst[i] * alpha + tailSample * (1 - alpha);
      }
    }
    return out;
  }

  async function renderNormalBgmBuffer(sampleRate) {
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;

    const bpm = 96;
    const beat = 60 / bpm;
    const barsLoop = 8;
    const preBars = 2;
    const totalBars = preBars + barsLoop;
    const barSec = beat * 4;
    const loopFrames = Math.round(barsLoop * barSec * sampleRate);
    const preFrames = Math.round(preBars * barSec * sampleRate);
    const totalFrames = preFrames + loopFrames + Math.round(0.1 * sampleRate);

    const off = new OfflineCtx(2, totalFrames, sampleRate);
    const master = off.createGain();
    master.gain.value = 0.72;
    master.connect(off.destination);

    const noiseBuf = createNoiseBuffer(off, 0.25);

    const padBus = off.createBiquadFilter();
    padBus.type = "lowpass";
    padBus.frequency.value = 1100;
    padBus.Q.value = 0.7;
    padBus.connect(master);

    const chords = [
      [50, 57, 60, 64, 65],
      [50, 57, 60, 64, 65],
      [43, 55, 58, 62, 65],
      [40, 55, 58, 62, 64],
      [46, 53, 57, 62, 65],
      [43, 55, 58, 62, 69],
      [45, 55, 57, 62, 64],
      [45, 55, 58, 61, 64]
    ];

    const bassBars = [
      [[0, 38, 1.4], [1.5, 45, 0.8], [2.5, 43, 1.2]],
      [[0, 38, 1.4], [2.0, 41, 0.9], [3.0, 43, 0.85]],
      [[0, 43, 1.4], [1.5, 50, 0.9], [3.0, 46, 0.85]],
      [[0, 40, 1.4], [2.0, 46, 0.9], [3.0, 43, 0.85]],
      [[0, 46, 1.5], [2.0, 45, 0.9], [3.0, 43, 0.85]],
      [[0, 43, 1.4], [1.5, 50, 0.8], [3.0, 45, 0.85]],
      [[0, 45, 1.8], [2.0, 43, 0.9], [3.0, 41, 0.85]],
      [[0, 45, 1.8], [2.5, 43, 0.7], [3.5, 40, 0.45]]
    ];

    const motif = [
      [0.0, 62, 0.7], [1.5, 65, 0.5], [2.5, 64, 0.6],
      [5.0, 62, 0.6], [6.5, 60, 0.6], [7.5, 57, 0.7],
      [10.0, 62, 0.7], [11.5, 67, 0.55], [12.5, 65, 0.7],
      [15.0, 64, 0.6], [17.0, 62, 0.6], [19.0, 61, 0.6], [21.5, 57, 0.8],
      [25.0, 69, 0.7], [26.5, 67, 0.6], [28.0, 65, 0.6], [30.0, 64, 0.7]
    ];

    function playBass(t, midi, durBeats) {
      const dur = durBeats * beat;
      const osc = off.createOscillator();
      const sub = off.createOscillator();
      const filt = off.createBiquadFilter();
      const g = off.createGain();
      osc.type = "sawtooth";
      sub.type = "sine";
      const hz = midiToHz(midi);
      osc.frequency.setValueAtTime(hz, t);
      sub.frequency.setValueAtTime(hz, t);

      filt.type = "lowpass";
      filt.frequency.setValueAtTime(420, t);
      filt.frequency.exponentialRampToValueAtTime(140, t + Math.min(dur, 0.8));

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.28, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.11, t + dur * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(filt);
      sub.connect(filt);
      filt.connect(g);
      g.connect(master);
      osc.start(t);
      sub.start(t);
      osc.stop(t + dur + 0.03);
      sub.stop(t + dur + 0.03);
    }

    function playPadChord(t, midis) {
      const dur = barSec + 0.35;
      for (const m of midis) {
        const osc = off.createOscillator();
        const g = off.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(midiToHz(m), t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.042, t + 0.25);
        g.gain.setValueAtTime(0.038, t + barSec - 0.15);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(padBus);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      }
    }

    function playPluck(t, midi, vel = 0.09) {
      const osc = off.createOscillator();
      const filt = off.createBiquadFilter();
      const g = off.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(midiToHz(midi), t);
      filt.type = "bandpass";
      filt.frequency.setValueAtTime(1350, t);
      filt.Q.value = 1.1;

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vel, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);

      osc.connect(filt);
      filt.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.6);
    }

    function playBrush(t, accent = false) {
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      const hp = off.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = accent ? 4800 : 6200;
      const g = off.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(accent ? 0.045 : 0.022, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (accent ? 0.09 : 0.045));
      src.connect(hp);
      hp.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + 0.12);
    }

    function playRimClick(t) {
      const osc = off.createOscillator();
      const g = off.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(980, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.028);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.05);
    }

    function playLowHeartbeat(t) {
      const osc = off.createOscillator();
      const g = off.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(84, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.28);
    }

    for (let bar = 0; bar < totalBars; bar++) {
      const bStart = bar * barSec;
      const ci = bar % barsLoop;
      playPadChord(bStart, chords[ci]);

      for (const [bOff, midi, durB] of bassBars[ci]) {
        playBass(bStart + bOff * beat, midi, durB);
      }

      playLowHeartbeat(bStart);
      playLowHeartbeat(bStart + 2.5 * beat);
      playRimClick(bStart + 1.0 * beat);
      playRimClick(bStart + 3.0 * beat);
      if (ci % 2 === 1) playRimClick(bStart + 3.75 * beat);

      for (let eig = 0; eig < 8; eig++) {
        playBrush(bStart + eig * 0.5 * beat, eig % 2 === 1);
      }
    }

    for (const [beatOff, midi, velScale] of motif) {
      const tPre = (preBars - barsLoop) * barSec + beatOff * beat;
      if (tPre >= 0 && tPre * sampleRate < totalFrames) {
        playPluck(tPre, midi, 0.08 * velScale);
      }
      const tMain = preBars * barSec + beatOff * beat;
      if (tMain * sampleRate < totalFrames) {
        playPluck(tMain, midi, 0.08 * velScale);
      }
    }

    const rendered = await off.startRendering();
    return extractSeamlessLoopSlice(rendered, preFrames, loopFrames);
  }

  async function renderTenpaiBgmBuffer(sampleRate) {
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;

    const bpm = 136;
    const beat = 60 / bpm;
    const barsLoop = 8;
    const preBars = 2;
    const totalBars = preBars + barsLoop;
    const barSec = beat * 4;
    const loopFrames = Math.round(barsLoop * barSec * sampleRate);
    const preFrames = Math.round(preBars * barSec * sampleRate);
    const totalFrames = preFrames + loopFrames + Math.round(0.1 * sampleRate);

    const off = new OfflineCtx(2, totalFrames, sampleRate);
    const master = off.createGain();
    master.gain.value = 0.72;
    master.connect(off.destination);

    const noiseBuf = createNoiseBuffer(off, 0.3);

    const roots = [38, 38, 34, 36, 38, 38, 43, 45];
    const arpPatterns = [
      [62, 69, 65, 69],
      [62, 69, 67, 65],
      [58, 65, 62, 65],
      [60, 67, 64, 67],
      [62, 69, 65, 69],
      [62, 72, 69, 65],
      [55, 62, 58, 62],
      [57, 64, 61, 69]
    ];

    const coolLead = [
      [4.0, 74, 1.2], [5.5, 72, 0.5], [6.0, 69, 1.5],
      [8.0, 77, 1.0], [9.0, 76, 1.0], [10.0, 74, 1.5],
      [12.0, 79, 1.2], [13.5, 77, 0.5], [14.0, 76, 1.5], [15.5, 73, 0.5]
    ];

    function playKick(t) {
      const osc = off.createOscillator();
      const g = off.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(125, t);
      osc.frequency.exponentialRampToValueAtTime(44, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.36, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 0.25);
    }

    function playSnare(t) {
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      const bp = off.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1900;
      bp.Q.value = 0.9;
      const g = off.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      src.connect(bp);
      bp.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + 0.16);

      const tone = off.createOscillator();
      const tg = off.createGain();
      tone.type = "triangle";
      tone.frequency.setValueAtTime(195, t);
      tone.frequency.exponentialRampToValueAtTime(110, t + 0.08);
      tg.gain.setValueAtTime(0.11, t);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      tone.connect(tg);
      tg.connect(master);
      tone.start(t);
      tone.stop(t + 0.11);
    }

    function playHat(t, open = false) {
      const src = off.createBufferSource();
      src.buffer = noiseBuf;
      const hp = off.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 7200;
      const g = off.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(open ? 0.065 : 0.04, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.14 : 0.042));
      src.connect(hp);
      hp.connect(g);
      g.connect(master);
      src.start(t);
      src.stop(t + 0.16);
    }

    function playDrivingBass(t, midi) {
      const osc = off.createOscillator();
      const filt = off.createBiquadFilter();
      const g = off.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(midiToHz(midi), t);
      filt.type = "lowpass";
      filt.frequency.setValueAtTime(680, t);
      filt.frequency.exponentialRampToValueAtTime(175, t + beat * 0.23);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + beat * 0.23);
      osc.connect(filt);
      filt.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + beat * 0.25);
    }

    function playArpNote(t, midi) {
      const osc = off.createOscillator();
      const filt = off.createBiquadFilter();
      const g = off.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(midiToHz(midi), t);
      filt.type = "lowpass";
      filt.frequency.setValueAtTime(1900, t);
      filt.frequency.exponentialRampToValueAtTime(650, t + beat * 0.35);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + beat * 0.38);
      osc.connect(filt);
      filt.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + beat * 0.42);
    }

    function playLead(t, midi, durBeats) {
      const dur = durBeats * beat;
      const osc = off.createOscillator();
      const osc2 = off.createOscillator();
      const filt = off.createBiquadFilter();
      const g = off.createGain();
      osc.type = "sawtooth";
      osc2.type = "triangle";
      const hz = midiToHz(midi);
      osc.frequency.setValueAtTime(hz, t);
      osc2.frequency.setValueAtTime(hz * 1.0025, t);
      filt.type = "lowpass";
      filt.frequency.setValueAtTime(2200, t);
      filt.frequency.exponentialRampToValueAtTime(1100, t + dur);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.065, t + 0.025);
      g.gain.setValueAtTime(0.055, t + Math.max(0.03, dur * 0.65));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);

      osc.connect(filt);
      osc2.connect(filt);
      filt.connect(g);
      g.connect(master);
      osc.start(t);
      osc2.start(t);
      osc.stop(t + dur + 0.07);
      osc2.stop(t + dur + 0.07);
    }

    for (let bar = 0; bar < totalBars; bar++) {
      const bStart = bar * barSec;
      const ci = bar % barsLoop;
      const root = roots[ci];
      const arp = arpPatterns[ci];

      playKick(bStart);
      playKick(bStart + 1.5 * beat);
      playKick(bStart + 2.0 * beat);
      playSnare(bStart + 1.0 * beat);
      playSnare(bStart + 3.0 * beat);

      for (let s = 0; s < 16; s++) {
        const st = bStart + s * 0.25 * beat;
        const bassNote = (s % 4 === 2) ? root + 12 : root;
        playDrivingBass(st, bassNote);
        if (s % 2 === 1) {
          playHat(st, s === 14);
        }
        if (s % 2 === 0) {
          playArpNote(st, arp[(s / 2) % arp.length]);
        }
      }
    }

    const leadAnchor = (preBars + 4) * barSec;
    for (const [bOff, midi, durB] of coolLead) {
      const tLoop = leadAnchor + bOff * beat;
      if (tLoop * sampleRate < totalFrames) {
        playLead(tLoop, midi, durB);
      }
    }

    const rendered = await off.startRendering();
    return extractSeamlessLoopSlice(rendered, preFrames, loopFrames);
  }

  const AUDIO_STORAGE_KEY = "nko_mahjong_audio_v1";

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.soundEnabled = true;
      this.bgmVolume = 0.42;
      this.seVolume = 0.85;
      this.isTenpai = false;
      this.isFinalPhase = false;

      this._loadPrefs();

      this.bgmMasterGain = null;
      this.bgmFilter = null;
      this.normalGain = null;
      this.tenpaiGain = null;
      this.normalSrc = null;
      this.tenpaiSrc = null;
      this.buffers = { normal: null, tenpai: null };
      this.bgmStarted = false;
      this.bgmPreparing = false;
      this.duckTimer = null;

      this.voiceCache = Object.create(null);
      this._preloadVoices();
    }

    _loadPrefs() {
      try {
        const raw = window.localStorage && window.localStorage.getItem(AUDIO_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed.soundEnabled === "boolean") this.soundEnabled = parsed.soundEnabled;
        if (typeof parsed.bgmVolume === "number") this.bgmVolume = Math.max(0, Math.min(1, parsed.bgmVolume));
        if (typeof parsed.seVolume === "number") this.seVolume = Math.max(0, Math.min(1, parsed.seVolume));
      } catch (_) {
        // Ignore storage errors
      }
    }

    _savePrefs() {
      try {
        if (window.localStorage) {
          window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify({
            soundEnabled: this.soundEnabled,
            bgmVolume: this.bgmVolume,
            seVolume: this.seVolume
          }));
        }
      } catch (_) {
        // Ignore storage errors
      }
    }

    _preloadVoices() {
      for (const [key, src] of Object.entries(AUDIO_FILES)) {
        try {
          const a = new Audio(src);
          a.preload = "auto";
          this.voiceCache[key] = a;
        } catch (_) {
          // Ignore restricted origin preload issues
        }
      }
    }

    _ensureCtx() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    async unlock() {
      const ctx = this._ensureCtx();
      if (!ctx) return;
      if (!this.bgmStarted && !this.bgmPreparing) {
        await this._startBgmLoop();
      }
    }

    async _startBgmLoop() {
      const ctx = this._ensureCtx();
      if (!ctx || this.bgmStarted || this.bgmPreparing) return;
      this.bgmPreparing = true;

      try {
        const [normalBuf, tenpaiBuf] = await Promise.all([
          this.buffers.normal || renderNormalBgmBuffer(ctx.sampleRate),
          this.buffers.tenpai || renderTenpaiBgmBuffer(ctx.sampleRate)
        ]);
        this.buffers.normal = normalBuf;
        this.buffers.tenpai = tenpaiBuf;

        if (!normalBuf || !tenpaiBuf) {
          this.bgmPreparing = false;
          return;
        }

        this.bgmMasterGain = ctx.createGain();
        this.bgmMasterGain.gain.value = this.soundEnabled ? this.bgmVolume : 0.0001;
        this.bgmMasterGain.connect(ctx.destination);

        this.bgmFilter = ctx.createBiquadFilter();
        this.bgmFilter.type = "lowshelf";
        this.bgmFilter.frequency.value = 110;
        this.bgmFilter.gain.value = this.isFinalPhase ? 5.5 : 0.0;
        this.bgmFilter.connect(this.bgmMasterGain);

        this.normalGain = ctx.createGain();
        this.tenpaiGain = ctx.createGain();
        this.normalGain.gain.value = this.isTenpai ? 0.0 : 1.0;
        this.tenpaiGain.gain.value = this.isTenpai ? 1.0 : 0.0;

        this.normalGain.connect(this.bgmFilter);
        this.tenpaiGain.connect(this.bgmFilter);

        const startAt = ctx.currentTime + 0.03;
        const rate = this.isFinalPhase ? 1.12 : 1.0;

        this.normalSrc = ctx.createBufferSource();
        this.normalSrc.buffer = normalBuf;
        this.normalSrc.loop = true;
        this.normalSrc.loopStart = 0;
        this.normalSrc.loopEnd = normalBuf.duration;
        this.normalSrc.playbackRate.value = rate;
        this.normalSrc.connect(this.normalGain);
        this.normalSrc.start(startAt);

        this.tenpaiSrc = ctx.createBufferSource();
        this.tenpaiSrc.buffer = tenpaiBuf;
        this.tenpaiSrc.loop = true;
        this.tenpaiSrc.loopStart = 0;
        this.tenpaiSrc.loopEnd = tenpaiBuf.duration;
        this.tenpaiSrc.playbackRate.value = rate;
        this.tenpaiSrc.connect(this.tenpaiGain);
        this.tenpaiSrc.start(startAt);

        this.bgmStarted = true;
      } catch (_) {
        // Ignore BGM setup errors
      } finally {
        this.bgmPreparing = false;
      }
    }

    setTenpai(nextIsTenpai) {
      const val = Boolean(nextIsTenpai);
      if (this.isTenpai === val) return;
      this.isTenpai = val;

      if (!this.bgmStarted || !this.ctx || !this.normalGain || !this.tenpaiGain) return;

      const now = this.ctx.currentTime;
      const fadeSec = 0.75;
      this.normalGain.gain.cancelScheduledValues(now);
      this.tenpaiGain.gain.cancelScheduledValues(now);
      this.normalGain.gain.setValueAtTime(this.normalGain.gain.value, now);
      this.tenpaiGain.gain.setValueAtTime(this.tenpaiGain.gain.value, now);
      this.normalGain.gain.linearRampToValueAtTime(val ? 0.0 : 1.0, now + fadeSec);
      this.tenpaiGain.gain.linearRampToValueAtTime(val ? 1.0 : 0.0, now + fadeSec);
    }

    setFinalPhase(nextIsFinal) {
      const val = Boolean(nextIsFinal);
      if (this.isFinalPhase === val) return;
      this.isFinalPhase = val;

      if (!this.bgmStarted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const rate = val ? 1.12 : 1.0;
      if (this.normalSrc) {
        this.normalSrc.playbackRate.setTargetAtTime(rate, now, 0.25);
      }
      if (this.tenpaiSrc) {
        this.tenpaiSrc.playbackRate.setTargetAtTime(rate, now, 0.25);
      }
      if (this.bgmFilter) {
        this.bgmFilter.gain.setTargetAtTime(val ? 5.5 : 0.0, now, 0.35);
      }
    }

    setMuted(muted) {
      this.soundEnabled = !muted;
      this._savePrefs();
      if (this.bgmMasterGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.bgmMasterGain.gain.cancelScheduledValues(now);
        this.bgmMasterGain.gain.setTargetAtTime(this.soundEnabled ? this.bgmVolume : 0.0, now, 0.06);
      }
    }

    setBgmVolume(vol) {
      this.bgmVolume = Math.max(0, Math.min(1, Number(vol)));
      this._savePrefs();
      if (this.bgmMasterGain && this.ctx && this.soundEnabled) {
        const now = this.ctx.currentTime;
        this.bgmMasterGain.gain.cancelScheduledValues(now);
        this.bgmMasterGain.gain.setTargetAtTime(this.bgmVolume, now, 0.05);
      }
    }

    setSeVolume(vol) {
      this.seVolume = Math.max(0, Math.min(1, Number(vol)));
      this._savePrefs();
    }

    _duckBgm(durationMs = 1300) {
      if (!this.bgmMasterGain || !this.ctx || !this.soundEnabled) return;
      const now = this.ctx.currentTime;
      this.bgmMasterGain.gain.cancelScheduledValues(now);
      this.bgmMasterGain.gain.setTargetAtTime(this.bgmVolume * 0.38, now, 0.04);
      if (this.duckTimer) window.clearTimeout(this.duckTimer);
      this.duckTimer = window.setTimeout(() => {
        if (this.bgmMasterGain && this.ctx && this.soundEnabled) {
          const t = this.ctx.currentTime;
          this.bgmMasterGain.gain.setTargetAtTime(this.bgmVolume, t, 0.18);
        }
      }, durationMs);
    }

    _tone(freq, duration, type = "triangle", gainVal = 0.14, delay = 0, endFreq = null) {
      if (!this.soundEnabled || this.seVolume <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        if (!audio) return;
        const now = audio.currentTime + delay;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        const scaledGain = Math.max(0.0002, gainVal * this.seVolume);
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (endFreq !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(scaledGain, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(now);
        osc.stop(now + duration + 0.02);
      } catch (_) {
        // Ignore SFX errors
      }
    }

    discard() {
      this._tone(680, 0.055, "triangle", 0.11, 0, 240);
    }

    tsumoReveal() {
      this._tone(240, 0.07, "triangle", 0.18, 0.08, 110);
      this._tone(520, 0.04, "sine", 0.11, 0.24, 180);
    }

    diceBounce(speed = 1.0) {
      const amp = Math.max(0.02, Math.min(0.14, speed * 0.022));
      this._tone(340 + Math.random() * 140, 0.045, "triangle", amp, 0, 145);
    }

    diceRoll() {
      const offsets = [0, 0.08, 0.17, 0.27, 0.38, 0.50, 0.63];
      offsets.forEach((d, idx) => {
        this._tone(480 + (idx % 3) * 120, 0.04, "square", 0.06, d, 250);
      });
    }

    diceLand() {
      this._tone(740, 0.11, "triangle", 0.13, 0, 988);
      this._tone(1174, 0.18, "triangle", 0.1, 0.05);
    }

    tsumo() {
      this._tone(523.25, 0.14, "triangle", 0.15, 0);
      this._tone(659.25, 0.14, "triangle", 0.15, 0.09);
      this._tone(783.99, 0.18, "triangle", 0.16, 0.18);
      this._tone(1046.5, 0.36, "triangle", 0.18, 0.27);
    }

    gameover() {
      this._tone(293.66, 0.26, "sawtooth", 0.11, 0, 220);
      this._tone(220, 0.46, "sawtooth", 0.11, 0.24, 146.83);
    }

    playCutinVoice(audioKey, fallbackText, isHeavy = false) {
      if (!this.soundEnabled) return;
      this._duckBgm(1350);
      this._tone(isHeavy ? 90 : 115, 0.3, "sawtooth", 0.14, 0, 42);

      const src = AUDIO_FILES[audioKey];
      if (!src) {
        this._speakFallback(fallbackText, isHeavy);
        return;
      }
      try {
        let player = this.voiceCache[audioKey];
        if (!player) {
          player = new Audio(src);
          this.voiceCache[audioKey] = player;
        }
        player.currentTime = 0;
        player.volume = this.seVolume;
        const p = player.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => this._speakFallback(fallbackText, isHeavy));
        }
      } catch (_) {
        this._speakFallback(fallbackText, isHeavy);
      }
    }

    _speakFallback(text, isHeavy) {
      try {
        if (window.speechSynthesis) {
          window.speechSynthesis.cancel();
          const utt = new SpeechSynthesisUtterance(text);
          utt.lang = "en-US";
          utt.rate = 1.02;
          utt.pitch = 0.78;
          utt.volume = this.seVolume;
          const voices = window.speechSynthesis.getVoices();
          const usVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en-us"));
          if (usVoice) utt.voice = usVoice;
          window.speechSynthesis.speak(utt);
          return;
        }
      } catch (_) {
        // Fall through to Web Audio
      }
      if (isHeavy) {
        this._tone(110, 0.5, "sawtooth", 0.22, 0, 48);
        this._tone(783.99, 0.26, "square", 0.14, 0.16);
        this._tone(1046.5, 0.45, "sawtooth", 0.16, 0.28);
      } else {
        this._tone(140, 0.3, "sawtooth", 0.18, 0, 55);
        this._tone(659.25, 0.25, "triangle", 0.14, 0.08);
      }
    }
  }

  NS.Audio = {
    AUDIO_FILES,
    AudioEngine
  };
})(window.NkoMahjong = window.NkoMahjong || {});
