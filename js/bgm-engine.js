((NS) => {
  "use strict";

  /**
   * SoundFX & Seamless Gapless Looping Web Audio BGM Engine.
   * - Uses clean relative MP3 paths compatible with both file:// and HTTP/GitHub Pages.
   * - Pre-renders two bar-aligned gapless stereo loops (Normal & Tenpai) via OfflineAudioContext.
   */

  const AUDIO_FILES = {
    omanko: "./assets/audio_tts/OM.mp3",
    ochinko: "./assets/audio_tts/OC.mp3",
    manman: "./assets/audio_tts/MM.mp3",
    chinchin: "./assets/audio_tts/CC.mp3",
    omanman: "./assets/audio_tts/OMM.mp3",
    ochinchin: "./assets/audio_tts/OCC.mp3",
    osechinko: "./assets/audio_tts/OSC.mp3",
    san_unko: "./assets/audio_tts/SU.mp3",
    san_manko: "./assets/audio_tts/SM.mp3",
    san_chinko: "./assets/audio_tts/SC.mp3",
    san_unchi: "./assets/audio_tts/SUC.mp3",
    tsumo: "./assets/audio_tts/tsumo.mp3"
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

  const AUDIO_STORAGE_KEY = "nko_mahjong_audio_v2";
  const LEGACY_AUDIO_STORAGE_KEY = "nko_mahjong_audio_v1";

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.channels = {
        master: { volume: 1.0, muted: false },
        voice: { volume: 0.90, muted: false },
        se: { volume: 0.85, muted: false },
        bgm: { volume: 0.42, muted: false }
      };
      this.isFinalPhase = false;

      this._loadPrefs();

      this.bgmMasterGain = null;
      this.bgmFilter = null;
      this.normalGain = null;
      this.normalSrc = null;
      this.buffers = { normal: null };
      this.noiseCache = null;
      this.bgmStarted = false;
      this.bgmPreparing = false;
      this.duckTimer = null;

      this.voiceCache = Object.create(null);
      this._preloadVoices();
    }

    _clampVol(v) {
      return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    }

    _loadPrefs() {
      try {
        if (!window.localStorage) return;
        const raw = window.localStorage.getItem(AUDIO_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          for (const ch of ["master", "voice", "se", "bgm"]) {
            if (parsed[ch]) {
              if (typeof parsed[ch].volume === "number") {
                this.channels[ch].volume = this._clampVol(parsed[ch].volume);
              }
              if (typeof parsed[ch].muted === "boolean") {
                this.channels[ch].muted = parsed[ch].muted;
              }
            }
          }
          return;
        }
        const legacyRaw = window.localStorage.getItem(LEGACY_AUDIO_STORAGE_KEY);
        if (legacyRaw) {
          const leg = JSON.parse(legacyRaw);
          if (typeof leg.soundEnabled === "boolean") this.channels.master.muted = !leg.soundEnabled;
          if (typeof leg.bgmVolume === "number") this.channels.bgm.volume = this._clampVol(leg.bgmVolume);
          if (typeof leg.seVolume === "number") {
            this.channels.se.volume = this._clampVol(leg.seVolume);
            this.channels.voice.volume = this._clampVol(leg.seVolume);
          }
        }
      } catch (_) {
        // Ignore storage errors
      }
    }

    _savePrefs() {
      try {
        if (window.localStorage) {
          window.localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.channels));
        }
      } catch (_) {
        // Ignore storage errors
      }
    }

    getEffectiveMasterGain() {
      return this.channels.master.muted ? 0 : this.channels.master.volume;
    }

    getEffectiveBgmGain() {
      if (this.channels.bgm.muted) return 0;
      return this.getEffectiveMasterGain() * this.channels.bgm.volume;
    }

    getEffectiveSeGain() {
      if (this.channels.se.muted) return 0;
      return this.getEffectiveMasterGain() * this.channels.se.volume;
    }

    getEffectiveVoiceGain() {
      if (this.channels.voice.muted) return 0;
      return this.getEffectiveMasterGain() * this.channels.voice.volume;
    }

    _syncBgmGain(rampSec = 0.05) {
      if (!this.bgmMasterGain || !this.ctx) return;
      const now = this.ctx.currentTime;
      this.bgmMasterGain.gain.cancelScheduledValues(now);
      this.bgmMasterGain.gain.setTargetAtTime(this.getEffectiveBgmGain(), now, rampSec);
    }

    setChannelMuted(channel, muted) {
      if (!this.channels[channel]) return;
      this.channels[channel].muted = Boolean(muted);
      this._savePrefs();
      if (channel === "master" || channel === "bgm") {
        this._syncBgmGain(0.06);
      }
    }

    setChannelVolume(channel, vol) {
      if (!this.channels[channel]) return;
      this.channels[channel].volume = this._clampVol(Number(vol));
      this._savePrefs();
      if (channel === "master" || channel === "bgm") {
        this._syncBgmGain(0.04);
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
        const normalBuf = this.buffers.normal || await renderNormalBgmBuffer(ctx.sampleRate);
        this.buffers.normal = normalBuf;

        if (!normalBuf) {
          this.bgmPreparing = false;
          return;
        }

        this.bgmMasterGain = ctx.createGain();
        this.bgmMasterGain.gain.value = Math.max(0.0001, this.getEffectiveBgmGain());
        this.bgmMasterGain.connect(ctx.destination);

        this.bgmFilter = ctx.createBiquadFilter();
        this.bgmFilter.type = "lowshelf";
        this.bgmFilter.frequency.value = 110;
        this.bgmFilter.gain.value = this.isFinalPhase ? 5.5 : 0.0;
        this.bgmFilter.connect(this.bgmMasterGain);

        this.normalGain = ctx.createGain();
        this.normalGain.gain.value = 1.0;
        this.normalGain.connect(this.bgmFilter);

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

        this.bgmStarted = true;
      } catch (_) {
        // Ignore BGM setup errors
      } finally {
        this.bgmPreparing = false;
      }
    }

    setTenpai() {
      // Tenpai BGM switching disabled per specification: continuous Normal / Final Phase BGM only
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
      if (this.bgmFilter) {
        this.bgmFilter.gain.setTargetAtTime(val ? 5.5 : 0.0, now, 0.35);
      }
    }

    _duckBgm(durationMs = 1300) {
      const target = this.getEffectiveBgmGain();
      if (!this.bgmMasterGain || !this.ctx || target <= 0.0005) return;
      const now = this.ctx.currentTime;
      this.bgmMasterGain.gain.cancelScheduledValues(now);
      this.bgmMasterGain.gain.setTargetAtTime(target * 0.38, now, 0.04);
      if (this.duckTimer) window.clearTimeout(this.duckTimer);
      this.duckTimer = window.setTimeout(() => {
        if (this.bgmMasterGain && this.ctx) {
          const t = this.ctx.currentTime;
          this.bgmMasterGain.gain.setTargetAtTime(this.getEffectiveBgmGain(), t, 0.18);
        }
      }, durationMs);
    }

    _tone(freq, duration, type = "triangle", gainVal = 0.14, delay = 0, endFreq = null, useVoice = false) {
      const chGain = useVoice ? this.getEffectiveVoiceGain() : this.getEffectiveSeGain();
      if (chGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        if (!audio) return;
        const now = audio.currentTime + delay;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        const scaledGain = Math.max(0.0002, gainVal * chGain);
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

    roundBell() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      // Low bronze bell + solemn resonance for ROUND 20+ start
      this._tone(130.81, 0.95, "sine", 0.24, 0.0, 129.5);
      this._tone(196.0, 0.72, "triangle", 0.12, 0.01, 194.5);
      this._tone(392.0, 0.48, "sine", 0.06, 0.02, 390.0);
    }

    tileSlap(strength = 1.0, delay = 0) {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        if (!audio) return;
        const t = audio.currentTime + delay;
        const vol = Math.max(0.05, Math.min(1.5, strength)) * seGain;

        if (!this.noiseCache || this.noiseCache.sampleRate !== audio.sampleRate) {
          this.noiseCache = createNoiseBuffer(audio, 0.06);
        }

        // 1) Crisp ivory/urea-resin click transient
        const noise = audio.createBufferSource();
        noise.buffer = this.noiseCache;
        const bp = audio.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(3250, t);
        bp.Q.value = 1.65;
        const ng = audio.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(0.32 * vol, t + 0.002);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
        noise.connect(bp);
        bp.connect(ng);
        ng.connect(audio.destination);
        noise.start(t);
        noise.stop(t + 0.028);

        // 2) Sharp hard-body knock overtone
        const snapOsc = audio.createOscillator();
        const snapGain = audio.createGain();
        snapOsc.type = "triangle";
        snapOsc.frequency.setValueAtTime(2150, t);
        snapOsc.frequency.exponentialRampToValueAtTime(760, t + 0.024);
        snapGain.gain.setValueAtTime(0.0001, t);
        snapGain.gain.linearRampToValueAtTime(0.24 * vol, t + 0.0015);
        snapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.026);
        snapOsc.connect(snapGain);
        snapGain.connect(audio.destination);
        snapOsc.start(t);
        snapOsc.stop(t + 0.03);

        // 3) Firm felt mat thud
        const thudOsc = audio.createOscillator();
        const thudGain = audio.createGain();
        thudOsc.type = "sine";
        thudOsc.frequency.setValueAtTime(175, t);
        thudOsc.frequency.exponentialRampToValueAtTime(72, t + 0.055);
        thudGain.gain.setValueAtTime(0.0001, t);
        thudGain.gain.linearRampToValueAtTime(0.22 * vol, t + 0.003);
        thudGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.062);
        thudOsc.connect(thudGain);
        thudGain.connect(audio.destination);
        thudOsc.start(t);
        thudOsc.stop(t + 0.068);
      } catch (_) {
        // Ignore SFX errors
      }
    }

    discard() {
      this.tileSlap(0.98, 0);
    }

    tileSlapAll() {
      const offsets = [0.06, 0.095, 0.125, 0.155, 0.185];
      offsets.forEach((d, idx) => {
        this.tileSlap(0.68 + idx * 0.07, d);
      });
    }

    playTsumoVoice() {
      const voiceGain = this.getEffectiveVoiceGain();
      if (voiceGain <= 0.001) return;
      this._duckBgm(950);
      const src = AUDIO_FILES.tsumo;
      if (!src) {
        this._speakFallback("Tsumo!", false);
        return;
      }
      try {
        let player = this.voiceCache.tsumo;
        if (!player) {
          player = new Audio(src);
          this.voiceCache.tsumo = player;
        }
        player.currentTime = 0;
        player.volume = voiceGain;
        const p = player.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => this._speakFallback("Tsumo!", false));
        }
      } catch (_) {
        this._speakFallback("Tsumo!", false);
      }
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
      this._tone(isHeavy ? 90 : 115, 0.3, "sawtooth", 0.14, 0, 42);
      const voiceGain = this.getEffectiveVoiceGain();
      if (voiceGain <= 0.001) return;
      this._duckBgm(1350);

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
        player.volume = voiceGain;
        const p = player.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => this._speakFallback(fallbackText, isHeavy));
        }
      } catch (_) {
        this._speakFallback(fallbackText, isHeavy);
      }
    }

    _speakFallback(text, isHeavy) {
      const voiceGain = this.getEffectiveVoiceGain();
      if (voiceGain <= 0.001) return;
      try {
        if (window.speechSynthesis) {
          window.speechSynthesis.cancel();
          const utt = new SpeechSynthesisUtterance(text);
          utt.lang = "en-US";
          utt.rate = 1.02;
          utt.pitch = 0.78;
          utt.volume = voiceGain;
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
        this._tone(110, 0.5, "sawtooth", 0.22, 0, 48, true);
        this._tone(783.99, 0.26, "square", 0.14, 0.16, null, true);
        this._tone(1046.5, 0.45, "sawtooth", 0.16, 0.28, null, true);
      } else {
        this._tone(140, 0.3, "sawtooth", 0.18, 0, 55, true);
        this._tone(659.25, 0.25, "triangle", 0.14, 0.08, null, true);
      }
    }
  }

  NS.Audio = {
    AUDIO_FILES,
    AudioEngine
  };
})(window.NkoMahjong = window.NkoMahjong || {});
