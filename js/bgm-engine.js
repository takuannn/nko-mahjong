((NS) => {
  "use strict";

  /**
   * SoundFX & Lightweight Realtime Lookahead Web Audio BGM Engine.
   * - 100% Web Audio API synthesis (BGM + SE only; zero voice playback).
   * - Realtime 16th-note lookahead sequencer (no OfflineAudioContext / no DynamicsCompressor).
   */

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

  const BGM_CHORDS = [
    [50, 57, 60, 64, 65],
    [50, 57, 60, 64, 65],
    [43, 55, 58, 62, 65],
    [40, 55, 58, 62, 64],
    [46, 53, 57, 62, 65],
    [43, 55, 58, 62, 69],
    [45, 55, 57, 62, 64],
    [45, 55, 58, 61, 64]
  ];

  const BGM_BASS_BARS = [
    [[0, 38, 1.4], [1.5, 45, 0.8], [2.5, 43, 1.2]],
    [[0, 38, 1.4], [2.0, 41, 0.9], [3.0, 43, 0.85]],
    [[0, 43, 1.4], [1.5, 50, 0.9], [3.0, 46, 0.85]],
    [[0, 40, 1.4], [2.0, 46, 0.9], [3.0, 43, 0.85]],
    [[0, 46, 1.5], [2.0, 45, 0.9], [3.0, 43, 0.85]],
    [[0, 43, 1.4], [1.5, 50, 0.8], [3.0, 45, 0.85]],
    [[0, 45, 1.8], [2.0, 43, 0.9], [3.0, 41, 0.85]],
    [[0, 45, 1.8], [2.5, 43, 0.7], [3.5, 40, 0.45]]
  ];

  const BGM_MOTIF = [
    [0.0, 62, 0.7], [1.5, 65, 0.5], [2.5, 64, 0.6],
    [5.0, 62, 0.6], [6.5, 60, 0.6], [7.5, 57, 0.7],
    [10.0, 62, 0.7], [11.5, 67, 0.55], [12.5, 65, 0.7],
    [15.0, 64, 0.6], [17.0, 62, 0.6], [19.0, 61, 0.6], [21.5, 57, 0.8],
    [25.0, 69, 0.7], [26.5, 67, 0.6], [28.0, 65, 0.6], [30.0, 64, 0.7]
  ];

  const BGM_TOTAL_STEPS = 128; // 8 bars * 16 sixteenth-notes
  const BGM_BASS_BY_BAR_STEP = BGM_BASS_BARS.map((entries) => {
    const byStep = Object.create(null);
    for (const [bOff, midi, durB] of entries) {
      const s = Math.round(bOff * 4);
      if (!byStep[s]) byStep[s] = [];
      byStep[s].push([midi, durB]);
    }
    return byStep;
  });

  const BGM_MOTIF_BY_STEP = (() => {
    const byStep = Object.create(null);
    for (const [beatOff, midi, velScale] of BGM_MOTIF) {
      const s = Math.round(beatOff * 4) % BGM_TOTAL_STEPS;
      if (!byStep[s]) byStep[s] = [];
      byStep[s].push([midi, velScale]);
    }
    return byStep;
  })();

  const AUDIO_STORAGE_KEY = "nko_mahjong_audio_v3";
  const PREV_AUDIO_STORAGE_KEY = "nko_mahjong_audio_v2";
  const LEGACY_AUDIO_STORAGE_KEY = "nko_mahjong_audio_v1";

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.channels = {
        master: { volume: 1.0, muted: false },
        se: { volume: 0.85, muted: false },
        bgm: { volume: 0.42, muted: false }
      };
      this.isFinalPhase = false;

      this._loadPrefs();

      this.masterOut = null;
      this.bgmMasterGain = null;
      this.bgmFilter = null;
      this.bgmBus = null;
      this.padBus = null;
      this.noiseCache = null;

      this.bgmStarted = false;
      this.bgmPreparing = false;
      this.unlocking = false;
      this.schedulerId = null;
      this.currentStep = 0;
      this.nextNoteTime = 0;
      this.currentBpm = 96;

      this.duckTimer = null;
      this.isTearingDown = false;
      this.lifecycleBound = false;

      this._bindLifecycleEvents();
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
          for (const ch of ["master", "se", "bgm"]) {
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
        const prevRaw = window.localStorage.getItem(PREV_AUDIO_STORAGE_KEY);
        if (prevRaw) {
          const prev = JSON.parse(prevRaw);
          for (const ch of ["master", "se", "bgm"]) {
            if (prev[ch]) {
              if (typeof prev[ch].volume === "number") {
                this.channels[ch].volume = this._clampVol(prev[ch].volume);
              }
              if (typeof prev[ch].muted === "boolean") {
                this.channels[ch].muted = prev[ch].muted;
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
          if (typeof leg.seVolume === "number") this.channels.se.volume = this._clampVol(leg.seVolume);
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

    _safeTargetParam(param, targetValue, now, timeConstant, minVal, maxVal) {
      if (!param) return;
      const safeTarget = Math.max(
        minVal,
        Math.min(maxVal, Number.isFinite(targetValue) ? targetValue : minVal)
      );
      const cur = Number.isFinite(param.value)
        ? Math.max(minVal, Math.min(maxVal, param.value))
        : safeTarget;
      param.cancelScheduledValues(now);
      param.setValueAtTime(cur, now);
      param.setTargetAtTime(safeTarget, now, timeConstant);
    }

    _syncBgmGain(rampSec = 0.05) {
      if (!this.bgmMasterGain || !this.ctx || this.isTearingDown) return;
      const now = this.ctx.currentTime;
      this._safeTargetParam(this.bgmMasterGain.gain, this.getEffectiveBgmGain(), now, rampSec, 0, 1);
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

    _bindLifecycleEvents() {
      if (this.lifecycleBound || typeof window === "undefined") return;
      this.lifecycleBound = true;

      if (typeof document !== "undefined" && document.addEventListener) {
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "hidden") {
            this._pauseScheduler();
            return;
          }
          if (document.visibilityState === "visible" && !this.isTearingDown && this.ctx && this.ctx.state !== "closed") {
            const onResumed = () => {
              if (this.isTearingDown || !this.ctx || this.ctx.state !== "running") return;
              this._syncBgmGain(0.08);
              if (this.bgmStarted) {
                this.nextNoteTime = this.ctx.currentTime + 0.08;
                this._startScheduler();
              }
            };
            if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
              this.ctx.resume().then(onResumed).catch(() => {});
            } else {
              onResumed();
            }
          }
        });
      }

      window.addEventListener("pagehide", () => this._teardown());
      window.addEventListener("beforeunload", () => this._teardown());
      window.addEventListener("pageshow", (e) => {
        if (e && e.persisted) {
          this.isTearingDown = false;
          if (this.masterOut && this.ctx && this.ctx.state !== "closed") {
            try {
              const now = this.ctx.currentTime;
              this.masterOut.gain.cancelScheduledValues(now);
              this.masterOut.gain.setValueAtTime(0.78, now);
            } catch (_) {}
          }
        }
      });
    }

    _getMasterOut(audio) {
      const ctx = audio || this.ctx;
      if (!ctx || ctx.state === "closed") return null;
      if (this.masterOut && this.masterOut.context === ctx) {
        return this.masterOut;
      }
      try {
        this.masterOut = ctx.createGain();
        this.masterOut.gain.value = 0.78;
        this.masterOut.connect(ctx.destination);
        return this.masterOut;
      } catch (_) {
        return ctx.destination;
      }
    }

    _ensureCtx() {
      if (this.isTearingDown) return null;
      if (!this.ctx || this.ctx.state === "closed") {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        this.masterOut = null;
        this.noiseCache = null;
        this.bgmStarted = false;
      }
      if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _pauseScheduler() {
      if (this.schedulerId !== null) {
        window.clearInterval(this.schedulerId);
        this.schedulerId = null;
      }
    }

    _startScheduler() {
      this._pauseScheduler();
      if (this.isTearingDown || !this.bgmStarted || !this.ctx || this.ctx.state !== "running") return;
      this.schedulerId = window.setInterval(() => this._scheduleLoop(), 50);
    }

    _stopBgmNodes() {
      this._pauseScheduler();
      if (this.duckTimer) {
        window.clearTimeout(this.duckTimer);
        this.duckTimer = null;
      }
      if (this.padBus) {
        try { this.padBus.disconnect(); } catch (_) {}
        this.padBus = null;
      }
      if (this.bgmBus) {
        try { this.bgmBus.disconnect(); } catch (_) {}
        this.bgmBus = null;
      }
      if (this.bgmFilter) {
        try { this.bgmFilter.disconnect(); } catch (_) {}
        this.bgmFilter = null;
      }
      if (this.bgmMasterGain) {
        try { this.bgmMasterGain.disconnect(); } catch (_) {}
        this.bgmMasterGain = null;
      }
      this.bgmStarted = false;
    }

    _teardown() {
      if (this.isTearingDown) return;
      this.isTearingDown = true;

      this._stopBgmNodes();
      if (this.ctx && this.ctx.state !== "closed") {
        const now = this.ctx.currentTime;
        if (this.masterOut) {
          try {
            const cur = Number.isFinite(this.masterOut.gain.value) ? this.masterOut.gain.value : 0.78;
            this.masterOut.gain.cancelScheduledValues(now);
            this.masterOut.gain.setValueAtTime(cur, now);
            this.masterOut.gain.linearRampToValueAtTime(0.0, now + 0.02);
          } catch (_) {}
        }
        try {
          this.ctx.suspend().catch(() => {});
        } catch (_) {}
      }
    }

    async unlock() {
      if (this.unlocking || this.isTearingDown) return;
      this.unlocking = true;
      try {
        const ctx = this._ensureCtx();
        if (!ctx || this.isTearingDown) return;
        if (ctx.state === "suspended" || ctx.state === "interrupted") {
          try {
            await ctx.resume();
          } catch (_) {
            return;
          }
        }
        if (this.isTearingDown || ctx.state !== "running") return;
        if (!this.bgmStarted && !this.bgmPreparing) {
          await this._startBgmLoop();
        }
      } finally {
        this.unlocking = false;
      }
    }

    _playBgmBass(t, midi, durBeats, beatSec) {
      const ctx = this.ctx;
      const dest = this.bgmBus;
      if (!ctx || !dest) return;
      const dur = Math.max(0.06, durBeats * beatSec);
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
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
      g.connect(dest);
      osc.start(t);
      sub.start(t);
      osc.stop(t + dur + 0.03);
      sub.stop(t + dur + 0.03);
    }

    _playBgmPadChord(t, midis, barSec) {
      const ctx = this.ctx;
      const dest = this.padBus;
      if (!ctx || !dest) return;
      const dur = barSec + 0.35;
      for (const m of midis) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(midiToHz(m), t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.042, t + 0.25);
        g.gain.setValueAtTime(0.038, t + Math.max(0.28, barSec - 0.15));
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(dest);
        osc.start(t);
        osc.stop(t + dur + 0.03);
      }
    }

    _playBgmPluck(t, midi, vel = 0.09) {
      const ctx = this.ctx;
      const dest = this.bgmBus;
      if (!ctx || !dest) return;
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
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
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.6);
    }

    _playBgmBrush(t, accent = false) {
      const ctx = this.ctx;
      const dest = this.bgmBus;
      if (!ctx || !dest) return;
      if (!this.noiseCache || this.noiseCache.sampleRate !== ctx.sampleRate) {
        this.noiseCache = createNoiseBuffer(ctx, 0.25);
      }
      const src = ctx.createBufferSource();
      src.buffer = this.noiseCache;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = accent ? 4800 : 6200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(accent ? 0.045 : 0.022, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (accent ? 0.09 : 0.045));
      src.connect(hp);
      hp.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.12);
    }

    _playBgmRimClick(t) {
      const ctx = this.ctx;
      const dest = this.bgmBus;
      if (!ctx || !dest) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(980, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.028);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.05);
    }

    _playBgmLowHeartbeat(t) {
      const ctx = this.ctx;
      const dest = this.bgmBus;
      if (!ctx || !dest) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(84, t);
      osc.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.28);
    }

    _scheduleStep(step, t) {
      const targetBpm = this.isFinalPhase ? 107.5 : 96;
      this.currentBpm += (targetBpm - this.currentBpm) * 0.12;
      const beatSec = 60 / this.currentBpm;
      const barSec = beatSec * 4;

      const barIdx = Math.floor(step / 16) % BGM_CHORDS.length;
      const stepInBar = step % 16;

      if (stepInBar === 0) {
        this._playBgmPadChord(t, BGM_CHORDS[barIdx], barSec);
        this._playBgmLowHeartbeat(t);
      } else if (stepInBar === 10) {
        this._playBgmLowHeartbeat(t);
      }

      if (stepInBar === 4 || stepInBar === 12 || (stepInBar === 15 && barIdx % 2 === 1)) {
        this._playBgmRimClick(t);
      }

      if (stepInBar % 2 === 0) {
        this._playBgmBrush(t, stepInBar % 4 === 2);
      }

      const bassList = BGM_BASS_BY_BAR_STEP[barIdx][stepInBar];
      if (bassList) {
        for (const [midi, durB] of bassList) {
          this._playBgmBass(t, midi, durB, beatSec);
        }
      }

      const motifList = BGM_MOTIF_BY_STEP[step];
      if (motifList) {
        for (const [midi, velScale] of motifList) {
          this._playBgmPluck(t, midi, 0.08 * velScale);
        }
      }
    }

    _scheduleLoop() {
      if (this.isTearingDown || !this.bgmStarted || !this.ctx || this.ctx.state !== "running") {
        return;
      }
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        this._pauseScheduler();
        return;
      }

      const now = this.ctx.currentTime;
      // Anti-burst guard after tab wake or event loop stall
      if (this.nextNoteTime < now - 0.1) {
        this.nextNoteTime = now + 0.05;
      }

      const lookaheadEnd = now + 0.18;
      let safety = 0;
      while (this.nextNoteTime < lookaheadEnd && safety < 16) {
        try {
          this._scheduleStep(this.currentStep, this.nextNoteTime);
        } catch (_) {
          // Keep scheduler alive on single-step transient glitch
        }
        const sixteenthSec = (60 / this.currentBpm) * 0.25;
        this.nextNoteTime += sixteenthSec;
        this.currentStep = (this.currentStep + 1) % BGM_TOTAL_STEPS;
        safety++;
      }
    }

    async _startBgmLoop() {
      const ctx = this._ensureCtx();
      if (!ctx || this.isTearingDown || ctx.state !== "running" || this.bgmStarted || this.bgmPreparing) return;
      this.bgmPreparing = true;

      try {
        this._stopBgmNodes();
        const masterOut = this._getMasterOut(ctx);
        if (!masterOut || this.isTearingDown) return;

        const now = ctx.currentTime;
        const targetGain = Math.max(0.0001, this.getEffectiveBgmGain());

        this.bgmMasterGain = ctx.createGain();
        this.bgmMasterGain.gain.setValueAtTime(0.0001, now);
        this.bgmMasterGain.gain.linearRampToValueAtTime(targetGain, now + 0.18);
        this.bgmMasterGain.connect(masterOut);

        this.bgmFilter = ctx.createBiquadFilter();
        this.bgmFilter.type = "lowshelf";
        this.bgmFilter.frequency.value = 110;
        this.bgmFilter.gain.value = this.isFinalPhase ? 5.5 : 0.0;
        this.bgmFilter.connect(this.bgmMasterGain);

        this.bgmBus = ctx.createGain();
        this.bgmBus.gain.value = 0.72;
        this.bgmBus.connect(this.bgmFilter);

        this.padBus = ctx.createBiquadFilter();
        this.padBus.type = "lowpass";
        this.padBus.frequency.value = 1100;
        this.padBus.Q.value = 0.7;
        this.padBus.connect(this.bgmBus);

        this.currentStep = 0;
        this.currentBpm = this.isFinalPhase ? 107.5 : 96;
        this.nextNoteTime = now + 0.06;
        this.bgmStarted = true;

        this._scheduleLoop();
        this._startScheduler();
      } catch (_) {
        // Ignore BGM setup errors
      } finally {
        this.bgmPreparing = false;
      }
    }

    onGameReset() {
      if (this.isTearingDown) return;
      if (this.duckTimer) {
        window.clearTimeout(this.duckTimer);
        this.duckTimer = null;
      }
      this.setFinalPhase(false);
      this._syncBgmGain(0.08);
      if (!this.bgmStarted || (this.ctx && this.ctx.state !== "running")) {
        this.unlock().catch(() => {});
      }
    }

    setTenpai() {
      // Tenpai BGM switching disabled per specification: continuous Normal / Final Phase BGM only
    }

    setFinalPhase(nextIsFinal) {
      const val = Boolean(nextIsFinal);
      if (this.isFinalPhase === val) return;
      this.isFinalPhase = val;

      if (!this.bgmStarted || !this.ctx || this.isTearingDown) return;
      const now = this.ctx.currentTime;
      if (this.bgmFilter) {
        this._safeTargetParam(this.bgmFilter.gain, val ? 5.5 : 0.0, now, 0.35, 0, 8);
      }
    }

    _duckBgm(durationMs = 1300) {
      const target = this.getEffectiveBgmGain();
      if (!this.bgmMasterGain || !this.ctx || this.isTearingDown || target <= 0.0005) return;
      const now = this.ctx.currentTime;
      this._safeTargetParam(this.bgmMasterGain.gain, target * 0.38, now, 0.04, 0, 1);
      if (this.duckTimer) window.clearTimeout(this.duckTimer);
      this.duckTimer = window.setTimeout(() => {
        this.duckTimer = null;
        if (this.bgmMasterGain && this.ctx && !this.isTearingDown) {
          const t = this.ctx.currentTime;
          this._safeTargetParam(this.bgmMasterGain.gain, this.getEffectiveBgmGain(), t, 0.18, 0, 1);
        }
      }, durationMs);
    }

    _tone(freq, duration, type = "triangle", gainVal = 0.14, delay = 0, endFreq = null) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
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
        gain.connect(dest);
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
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        const vol = Math.max(0.05, Math.min(1.5, strength)) * seGain;

        if (!this.noiseCache || this.noiseCache.sampleRate !== audio.sampleRate) {
          this.noiseCache = createNoiseBuffer(audio, 0.25);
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
        ng.connect(dest);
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
        snapGain.connect(dest);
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
        thudGain.connect(dest);
        thudOsc.start(t);
        thudOsc.stop(t + 0.068);
      } catch (_) {
        // Ignore SFX errors
      }
    }

    discard() {
      this.tileSlap(0.98, 0);
    }

    dealBatch(count = 4) {
      const n = Math.max(1, Math.min(8, Math.round(count)));
      for (let i = 0; i < n; i++) {
        this.tileSlap(0.45 + i * 0.04, i * 0.032);
      }
    }

    tileSlam(strength = 1.25, delay = 0) {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        const vol = Math.max(0.1, Math.min(1.8, strength)) * seGain;

        if (!this.noiseCache || this.noiseCache.sampleRate !== audio.sampleRate) {
          this.noiseCache = createNoiseBuffer(audio, 0.25);
        }

        // 1) Razor-sharp urea-resin strike transient
        const noise = audio.createBufferSource();
        noise.buffer = this.noiseCache;
        const bp = audio.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(3450, t);
        bp.Q.value = 1.4;
        const ng = audio.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(0.46 * vol, t + 0.0015);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
        noise.connect(bp);
        bp.connect(ng);
        ng.connect(dest);
        noise.start(t);
        noise.stop(t + 0.034);

        // 2) Hard body wood/tile crack
        const snapOsc = audio.createOscillator();
        const snapGain = audio.createGain();
        snapOsc.type = "triangle";
        snapOsc.frequency.setValueAtTime(2050, t);
        snapOsc.frequency.exponentialRampToValueAtTime(520, t + 0.03);
        snapGain.gain.setValueAtTime(0.0001, t);
        snapGain.gain.linearRampToValueAtTime(0.34 * vol, t + 0.0015);
        snapGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.034);
        snapOsc.connect(snapGain);
        snapGain.connect(dest);
        snapOsc.start(t);
        snapOsc.stop(t + 0.038);

        // 3) Deep heavy felt table thump
        const thudOsc = audio.createOscillator();
        const thudGain = audio.createGain();
        thudOsc.type = "sine";
        thudOsc.frequency.setValueAtTime(150, t);
        thudOsc.frequency.exponentialRampToValueAtTime(46, t + 0.082);
        thudGain.gain.setValueAtTime(0.0001, t);
        thudGain.gain.linearRampToValueAtTime(0.42 * vol, t + 0.002);
        thudGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
        thudOsc.connect(thudGain);
        thudGain.connect(dest);
        thudOsc.start(t);
        thudOsc.stop(t + 0.096);
      } catch (_) {
        // Ignore SFX errors
      }
    }

    tileSlamAll() {
      const offsets = [0.0, 0.022, 0.044, 0.068, 0.095];
      offsets.forEach((d, idx) => {
        this.tileSlam(0.95 + idx * 0.1, d);
      });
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

    /**
     * Ascending crisp step tone for each revealed yaku row in the result modal.
     */
    resultStep(stepIndex = 0) {
      const freq = 580 * Math.pow(1.075, Math.min(Math.max(0, stepIndex), 8));
      this._tone(freq, 0.065, "triangle", 0.075, 0);
      this._tone(freq * 1.5, 0.05, "sine", 0.035, 0.01);
    }

    /**
     * Deeper confirmation chord when the total han / rank box reveals.
     */
    resultRank() {
      this._tone(440, 0.16, "triangle", 0.11, 0);
      this._tone(659.25, 0.18, "triangle", 0.10, 0.015);
      this._tone(880, 0.24, "sine", 0.09, 0.03);
    }

    /**
     * Crisp completion chime when tile recovery, score box, and NEXT reveal.
     */
    resultComplete() {
      this._tone(783.99, 0.12, "triangle", 0.085, 0);
      this._tone(1046.5, 0.22, "sine", 0.09, 0.04);
    }

    resultTick(accent = false) {
      if (accent) {
        this.resultRank();
      } else {
        this.resultStep(0);
      }
    }

    playCutinSe(variant = "kan") {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._duckBgm(variant === "tsumo" ? 880 : 1280);

      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime;

        if (!this.noiseCache || this.noiseCache.sampleRate !== audio.sampleRate) {
          this.noiseCache = createNoiseBuffer(audio, 0.25);
        }

        // Sharp metallic slash noise sweep
        const slash = audio.createBufferSource();
        slash.buffer = this.noiseCache;
        const bp = audio.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(1800, t);
        bp.frequency.exponentialRampToValueAtTime(4200, t + 0.11);
        bp.Q.value = 2.0;
        const sg = audio.createGain();
        sg.gain.setValueAtTime(0.0001, t);
        sg.gain.linearRampToValueAtTime(0.32 * seGain, t + 0.006);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        slash.connect(bp);
        bp.connect(sg);
        sg.connect(dest);
        slash.start(t);
        slash.stop(t + 0.14);
      } catch (_) {
        // Ignore noise slash error
      }

      // Heavy sub-bass drop
      this._tone(140, 0.36, "sawtooth", 0.26, 0, 36);
      this._tone(92, 0.42, "sine", 0.30, 0, 34);

      if (variant === "tsumo") {
        this._tone(587.33, 0.18, "triangle", 0.20, 0.01, 587.33);
        this._tone(880.0, 0.34, "sawtooth", 0.14, 0.02, 876.0);
        this._tone(1174.66, 0.42, "sine", 0.14, 0.05, 1174.66);
      } else if (variant === "secret" || variant === "yakuman") {
        this._tone(220.0, 0.65, "sawtooth", 0.20, 0.02, 218.0);
        this._tone(440.0, 0.72, "triangle", 0.18, 0.04, 442.0);
        this._tone(659.25, 0.76, "sine", 0.16, 0.07, 659.25);
        this._tone(987.77, 0.85, "sine", 0.15, 0.10, 987.77);
      } else if (variant === "san") {
        this._tone(293.66, 0.55, "sawtooth", 0.18, 0.02, 290.0);
        this._tone(587.33, 0.62, "triangle", 0.18, 0.05, 587.33);
        this._tone(880.0, 0.68, "sine", 0.14, 0.09, 880.0);
      } else {
        // Kan / Kakan metallic strike
        this._tone(329.63, 0.32, "triangle", 0.18, 0.01, 326.0);
        this._tone(659.25, 0.38, "sine", 0.13, 0.03, 656.0);
      }
    }
  }

  NS.Audio = {
    AudioEngine
  };
})(window.NkoMahjong = window.NkoMahjong || {});
