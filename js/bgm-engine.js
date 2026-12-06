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
      this.bgmMuffleFilter = null;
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
      this.isGameOverMuffled = false;
      this.isTearingDown = false;
      this.lifecycleBound = false;
      this._needsWakeCheck = false;
      this._zombieCheckTimer = null;
      this._lastGestureTs = 0;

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
      const target = this.isGameOverMuffled ? 0.0001 : this.getEffectiveBgmGain();
      this._safeTargetParam(this.bgmMasterGain.gain, target, now, rampSec, 0, 1);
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
          if (document.hidden || document.visibilityState === "hidden") {
            this._needsWakeCheck = true;
            this._pauseScheduler();
            return;
          }
          this._handleResumeEvent();
        });
      }

      window.addEventListener("pagehide", () => {
        this._needsWakeCheck = true;
        this._teardown();
      });
      window.addEventListener("beforeunload", () => this._teardown());
      window.addEventListener("focus", () => this._handleResumeEvent());
      window.addEventListener("blur", () => {
        this._needsWakeCheck = true;
      });
      window.addEventListener("pageshow", (e) => {
        this.isTearingDown = false;
        this._needsWakeCheck = true;
        if (e && e.persisted) {
          this._rebuildAudioContext();
          return;
        }
        this._handleResumeEvent();
      });

      const onGesture = () => this.onUserGesture();
      window.addEventListener("pointerdown", onGesture, { passive: true });
      window.addEventListener("touchstart", onGesture, { passive: true });
    }

    _playSilentUnlockBuffer(ctx) {
      if (!ctx || ctx.state === "closed") return;
      try {
        const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch (_) {
        // Ignore silent unlock failure
      }
    }

    _rebuildAudioContext() {
      if (this._zombieCheckTimer) {
        window.clearTimeout(this._zombieCheckTimer);
        this._zombieCheckTimer = null;
      }
      const oldCtx = this.ctx;
      this._stopBgmNodes();
      this.ctx = null;
      this.masterOut = null;
      this.noiseCache = null;
      this.bgmPreparing = false;
      this.unlocking = false;
      if (oldCtx && oldCtx.state !== "closed") {
        try {
          oldCtx.close().catch(() => {});
        } catch (_) {}
      }
      this._needsWakeCheck = false;
      const freshCtx = this._ensureCtx();
      if (freshCtx) {
        this._playSilentUnlockBuffer(freshCtx);
      }
      this.unlock().catch(() => {});
    }

    _scheduleZombieCheck() {
      if (this._zombieCheckTimer || this.isTearingDown || !this.ctx || this.ctx.state === "closed") {
        return;
      }
      if (this.getEffectiveBgmGain() <= 0.001 && this.getEffectiveSeGain() <= 0.001) {
        return;
      }
      const trackedCtx = this.ctx;
      const startTime = trackedCtx.currentTime;
      this._zombieCheckTimer = window.setTimeout(() => {
        this._zombieCheckTimer = null;
        if (typeof document !== "undefined" && document.hidden) return;
        if (this.isTearingDown || this.ctx !== trackedCtx || trackedCtx.state === "closed") return;
        if (this.getEffectiveBgmGain() <= 0.001 && this.getEffectiveSeGain() <= 0.001) return;
        if (trackedCtx.currentTime <= startTime + 0.0005) {
          this._rebuildAudioContext();
        } else {
          this._needsWakeCheck = false;
        }
      }, 150);
    }

    _handleResumeEvent() {
      if (typeof document !== "undefined" && document.hidden) return;
      this.isTearingDown = false;
      this._needsWakeCheck = true;
      if (!this.ctx || this.ctx.state === "closed") {
        this.unlock().catch(() => {});
        return;
      }
      if (this.masterOut && this.masterOut.context === this.ctx) {
        const curGain = this.masterOut.gain.value;
        if (!Number.isFinite(curGain) || curGain < 0.1) {
          try {
            const now = this.ctx.currentTime;
            this.masterOut.gain.cancelScheduledValues(now);
            this.masterOut.gain.setValueAtTime(0.78, now);
          } catch (_) {}
        }
      }
      const onResumed = () => {
        if (this.isTearingDown || !this.ctx || this.ctx.state !== "running") return;
        this._syncBgmGain(0.08);
        if (this.bgmStarted) {
          this.nextNoteTime = this.ctx.currentTime + 0.05;
          this._startScheduler();
        } else if (!this.bgmPreparing) {
          this._startBgmLoop();
        }
      };
      if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
        this.ctx.resume().then(onResumed).catch(() => {});
      } else {
        onResumed();
      }
    }

    onUserGesture() {
      const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (nowPerf - this._lastGestureTs < 40) return;
      this._lastGestureTs = nowPerf;
      if (typeof document !== "undefined" && document.hidden) return;
      this.isTearingDown = false;
      const ctx = this._ensureCtx();
      if (!ctx) return;

      if (ctx.state !== "running") {
        this._playSilentUnlockBuffer(ctx);
        try {
          ctx.resume().catch(() => {});
        } catch (_) {}
        this.unlock().catch(() => {});
      } else if (!this.isAudioActive()) {
        this.unlock().catch(() => {});
      } else if (this.bgmStarted && this.schedulerId === null) {
        this.nextNoteTime = ctx.currentTime + 0.05;
        this._startScheduler();
      }

      if (this._needsWakeCheck) {
        this._scheduleZombieCheck();
      }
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
      if (this.bgmMuffleFilter) {
        try { this.bgmMuffleFilter.disconnect(); } catch (_) {}
        this.bgmMuffleFilter = null;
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
      if (this._zombieCheckTimer) {
        window.clearTimeout(this._zombieCheckTimer);
        this._zombieCheckTimer = null;
      }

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

    isAudioActive() {
      return Boolean(this.ctx && this.ctx.state === "running" && this.bgmStarted && !this.isTearingDown);
    }

    async unlock() {
      if (this.unlocking) return;
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        this.isTearingDown = false;
      }
      if (this.isTearingDown) return;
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
        if (this.masterOut && this.masterOut.context === ctx) {
          const curGain = this.masterOut.gain.value;
          if (!Number.isFinite(curGain) || curGain < 0.1) {
            try {
              const now = ctx.currentTime;
              this.masterOut.gain.cancelScheduledValues(now);
              this.masterOut.gain.setValueAtTime(0.78, now);
            } catch (_) {}
          }
        }
        if (!this.bgmStarted && !this.bgmPreparing) {
          await this._startBgmLoop();
        } else if (this.bgmStarted && this.schedulerId === null) {
          this.nextNoteTime = ctx.currentTime + 0.06;
          this._startScheduler();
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
        if (!this.isGameOverMuffled) {
          this.bgmMasterGain.gain.linearRampToValueAtTime(targetGain, now + 0.18);
        }
        this.bgmMasterGain.connect(masterOut);

        this.bgmMuffleFilter = ctx.createBiquadFilter();
        this.bgmMuffleFilter.type = "lowpass";
        const openFreq = Math.min(18000, this.bgmMuffleFilter.frequency.maxValue || 18000);
        this.bgmMuffleFilter.frequency.value = this.isGameOverMuffled ? 320 : openFreq;
        this.bgmMuffleFilter.Q.value = 0.7;
        this.bgmMuffleFilter.connect(this.bgmMasterGain);

        this.bgmFilter = ctx.createBiquadFilter();
        this.bgmFilter.type = "lowshelf";
        this.bgmFilter.frequency.value = 110;
        this.bgmFilter.gain.value = this.isFinalPhase ? 5.5 : 0.0;
        this.bgmFilter.connect(this.bgmMuffleFilter);

        this.bgmBus = ctx.createGain();
        this.bgmBus.gain.value = 0.48;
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

    onGameOver() {
      this.isGameOverMuffled = true;
      if (this.duckTimer) {
        window.clearTimeout(this.duckTimer);
        this.duckTimer = null;
      }
      if (!this.ctx || this.isTearingDown) return;
      const now = this.ctx.currentTime;
      if (this.bgmMuffleFilter) {
        const curFreq = Number.isFinite(this.bgmMuffleFilter.frequency.value)
          ? Math.max(80, Math.min(20000, this.bgmMuffleFilter.frequency.value))
          : 18000;
        this.bgmMuffleFilter.frequency.cancelScheduledValues(now);
        this.bgmMuffleFilter.frequency.setValueAtTime(curFreq, now);
        this.bgmMuffleFilter.frequency.exponentialRampToValueAtTime(320, now + 0.9);
      }
      if (this.bgmMasterGain) {
        const curGain = Number.isFinite(this.bgmMasterGain.gain.value)
          ? Math.max(0.0001, Math.min(1, this.bgmMasterGain.gain.value))
          : 0.2;
        this.bgmMasterGain.gain.cancelScheduledValues(now);
        this.bgmMasterGain.gain.setValueAtTime(curGain, now);
        this.bgmMasterGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
      }
    }

    onGameReset() {
      if (this.isTearingDown) return;
      this.isGameOverMuffled = false;
      if (this.duckTimer) {
        window.clearTimeout(this.duckTimer);
        this.duckTimer = null;
      }
      this.setFinalPhase(false);
      if (this.bgmMuffleFilter && this.ctx) {
        const now = this.ctx.currentTime;
        const openFreq = Math.min(18000, this.bgmMuffleFilter.frequency.maxValue || 18000);
        this._safeTargetParam(this.bgmMuffleFilter.frequency, openFreq, now, 0.12, 80, openFreq);
      }
      this._syncBgmGain(0.08);
      if (!this.bgmStarted || (this.ctx && this.ctx.state !== "running")) {
        this.unlock().catch(() => {});
      } else if (this.bgmStarted && this.schedulerId === null && this.ctx) {
        this.nextNoteTime = this.ctx.currentTime + 0.06;
        this._startScheduler();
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

    _duckBgmBrief(depth = 0.12, holdMs = 100, recoverSec = 0.25) {
      const target = this.getEffectiveBgmGain();
      if (!this.bgmMasterGain || !this.ctx || this.isTearingDown || this.isGameOverMuffled || target <= 0.0005) {
        return;
      }
      const now = this.ctx.currentTime;
      const ducked = Math.max(0.0001, target * Math.max(0.01, Math.min(0.95, depth)));
      this._safeTargetParam(this.bgmMasterGain.gain, ducked, now, 0.012, 0.0001, 1);
      if (this.duckTimer) window.clearTimeout(this.duckTimer);
      const tc = Math.max(0.03, recoverSec / 3);
      this.duckTimer = window.setTimeout(() => {
        this.duckTimer = null;
        if (this.bgmMasterGain && this.ctx && !this.isTearingDown && !this.isGameOverMuffled) {
          const t = this.ctx.currentTime;
          this._safeTargetParam(this.bgmMasterGain.gain, this.getEffectiveBgmGain(), t, tc, 0, 1);
        }
      }, Math.max(20, holdMs));
    }

    _duckBgm(durationMs = 1300) {
      const target = this.getEffectiveBgmGain();
      if (!this.bgmMasterGain || !this.ctx || this.isTearingDown || this.isGameOverMuffled || target <= 0.0005) {
        return;
      }
      const now = this.ctx.currentTime;
      this._safeTargetParam(this.bgmMasterGain.gain, target * 0.16, now, 0.035, 0, 1);
      if (this.duckTimer) window.clearTimeout(this.duckTimer);
      this.duckTimer = window.setTimeout(() => {
        this.duckTimer = null;
        if (this.bgmMasterGain && this.ctx && !this.isTearingDown && !this.isGameOverMuffled) {
          const t = this.ctx.currentTime;
          this._safeTargetParam(this.bgmMasterGain.gain, this.getEffectiveBgmGain(), t, 0.18, 0, 1);
        }
      }, durationMs);
    }

    _seGain(gainVal, chGain) {
      return Math.min(0.85, Math.max(0.0002, gainVal * 1.45 * chGain));
    }

    _tone(freq, duration, type = "triangle", gainVal = 0.14, delay = 0, endFreq = null, lpFreq = 0) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const now = audio.currentTime + delay;
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        const scaledGain = this._seGain(gainVal, chGain);
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (endFreq !== null) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(scaledGain, now + Math.min(0.012, duration * 0.25));
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        if (lpFreq > 0) {
          const lp = audio.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.setValueAtTime(lpFreq, now);
          lp.Q.value = 0.8;
          osc.connect(lp);
          lp.connect(gain);
        } else {
          osc.connect(gain);
        }
        gain.connect(dest);
        osc.start(now);
        osc.stop(now + duration + 0.02);
      } catch (_) {
        // Ignore SFX errors
      }
    }

    _playNoiseBurst(freq, q, duration, gainVal, delay = 0, endFreq = null) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        if (!this.noiseCache || this.noiseCache.sampleRate !== audio.sampleRate) {
          this.noiseCache = createNoiseBuffer(audio, 0.45);
        }
        const src = audio.createBufferSource();
        src.buffer = this.noiseCache;
        const bp = audio.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.setValueAtTime(freq, t);
        if (endFreq !== null) {
          bp.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), t + duration);
        }
        bp.Q.value = q;
        const ng = audio.createGain();
        const scaledGain = this._seGain(gainVal, chGain);
        ng.gain.setValueAtTime(0.0001, t);
        ng.gain.linearRampToValueAtTime(scaledGain, t + Math.min(0.004, duration * 0.2));
        ng.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(dest);
        src.start(t);
        src.stop(t + duration + 0.015);
      } catch (_) {
        // Ignore noise burst error
      }
    }

    _clearChord(freqs, dur, gainVal, delay = 0, lpStart = 3400, lpEnd = 1200) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001 || !Array.isArray(freqs) || freqs.length === 0) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        const lp = audio.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(lpStart, t);
        lp.frequency.exponentialRampToValueAtTime(Math.max(240, lpEnd), t + Math.max(0.05, dur));
        lp.Q.value = 0.8;

        const bus = audio.createGain();
        const peak = this._seGain(gainVal, chGain);
        bus.gain.setValueAtTime(0.0001, t);
        bus.gain.linearRampToValueAtTime(peak, t + 0.01);
        bus.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        lp.connect(bus);
        bus.connect(dest);

        const perVoice = 1 / freqs.length;
        for (const f of freqs) {
          const tri = audio.createOscillator();
          const tg = audio.createGain();
          tri.type = "triangle";
          tri.frequency.setValueAtTime(f, t);
          tg.gain.value = 0.78 * perVoice;
          tri.connect(tg);
          tg.connect(lp);
          tri.start(t);
          tri.stop(t + dur + 0.02);

          const oct = audio.createOscillator();
          const og = audio.createGain();
          oct.type = "sine";
          oct.frequency.setValueAtTime(f * 2, t);
          og.gain.value = 0.30 * perVoice;
          oct.connect(og);
          og.connect(lp);
          oct.start(t);
          oct.stop(t + dur + 0.02);
        }
      } catch (_) {
        // Ignore clear chord error
      }
    }

    _sparkleBell(baseHz, dur, gainVal, delay = 0) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        const partials = [
          [1.0, 0.50],
          [2.0, 0.27],
          [2.76, 0.15],
          [4.07, 0.08]
        ];
        const peak = this._seGain(gainVal, chGain);
        for (const [ratio, weight] of partials) {
          const osc = audio.createOscillator();
          const g = audio.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(baseHz * ratio, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(Math.max(0.0002, peak * weight), t + 0.003);
          g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          osc.connect(g);
          g.connect(dest);
          osc.start(t);
          osc.stop(t + dur + 0.02);
        }
      } catch (_) {
        // Ignore bell error
      }
    }

    _bellHit(baseHz, dur, gainVal, delay = 0) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        const partials = [
          [1.0, 0.58],
          [2.0, 0.28],
          [2.76, 0.14]
        ];
        const peak = this._seGain(gainVal, chGain);
        for (const [ratio, weight] of partials) {
          const osc = audio.createOscillator();
          const g = audio.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(baseHz * ratio, t);
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(Math.max(0.0002, peak * weight), t + 0.003);
          g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          osc.connect(g);
          g.connect(dest);
          osc.start(t);
          osc.stop(t + dur + 0.02);
        }
      } catch (_) {
        // Ignore bell error
      }
    }

    _brassChord(freqs, dur, gainVal, delay = 0, lpStart = 3800, lpEnd = 1100) {
      const chGain = this.getEffectiveSeGain();
      if (chGain <= 0.001 || !Array.isArray(freqs) || freqs.length === 0) return;
      try {
        const audio = this._ensureCtx();
        const dest = this._getMasterOut(audio);
        if (!audio || !dest) return;
        const t = audio.currentTime + delay;
        const lp = audio.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(lpStart, t);
        lp.frequency.exponentialRampToValueAtTime(Math.max(120, lpEnd), t + Math.max(0.05, dur));
        lp.Q.value = 1.1;

        const bus = audio.createGain();
        const peak = this._seGain(gainVal, chGain);
        bus.gain.setValueAtTime(0.0001, t);
        bus.gain.linearRampToValueAtTime(peak, t + 0.018);
        bus.gain.exponentialRampToValueAtTime(0.0001, t + dur);

        lp.connect(bus);
        bus.connect(dest);

        const perVoice = 1 / freqs.length;
        for (const f of freqs) {
          const saw = audio.createOscillator();
          const sg = audio.createGain();
          saw.type = "sawtooth";
          saw.frequency.setValueAtTime(f, t);
          sg.gain.value = 0.55 * perVoice;
          saw.connect(sg);
          sg.connect(lp);
          saw.start(t);
          saw.stop(t + dur + 0.02);

          const tri = audio.createOscillator();
          const tg = audio.createGain();
          tri.type = "triangle";
          tri.frequency.setValueAtTime(f, t);
          tg.gain.value = 0.45 * perVoice;
          tri.connect(tg);
          tg.connect(lp);
          tri.start(t);
          tri.stop(t + dur + 0.02);
        }
      } catch (_) {
        // Ignore brass chord error
      }
    }

    roundBell() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      // Low bronze bell + solemn resonance for ROUND 20+ start
      this._tone(130.81, 0.95, "sine", 0.24, 0.0, 129.5);
      this._tone(196.0, 0.72, "triangle", 0.12, 0.01, 194.5, 680);
      this._tone(392.0, 0.48, "sine", 0.055, 0.02, 390.0);
    }

    tileSlap(strength = 1.0, delay = 0) {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      try {
        const vol = Math.max(0.05, Math.min(1.5, strength));
        const pj = 0.95 + Math.random() * 0.10;
        const fj = 0.92 + Math.random() * 0.16;

        // Heavy mid-low body urea-resin tile strike + restrained high click
        this._playNoiseBurst(1950 * fj, 1.7, 0.018, 0.34 * vol, delay, 1200);
        this._playNoiseBurst(3600 * fj, 2.2, 0.011, 0.18 * vol, delay);
        this._tone(460 * pj, 0.026, "triangle", 0.30 * vol, delay, 185 * pj, 1300);
        this._tone(115 * pj, 0.068, "sine", 0.46 * vol, delay, 44 * pj);
      } catch (_) {
        // Ignore SFX errors
      }
    }

    discard() {
      this.tileSlap(0.98, 0);
    }

    dealBatch(_count = 4) {
      // Unified single crisp tile slap sound matching normal discard weight
      this.tileSlap(0.98, 0);
    }

    tileSlam(strength = 1.25, delay = 0) {
      this.tileSlap(strength, delay);
    }

    tileSlamAll() {
      // Silenced: tsumoImpact provides unified impact without burst spam
    }

    diceBounce(speed = 1.0) {
      const amp = Math.max(0.02, Math.min(0.14, speed * 0.025));
      const jitter = 0.92 + Math.random() * 0.16;
      this._playNoiseBurst(1420 * jitter, 2.0, 0.018, amp * 1.4, 0);
      this._tone(580 * jitter, 0.024, "triangle", amp * 0.9, 0, 240, 1400);
      this._tone(135 * jitter, 0.045, "sine", amp, 0, 54);
    }

    diceRoll(fastMode = false) {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      const fast = Boolean(fastMode);
      const offsets = fast
        ? [0, 0.036, 0.082, 0.140, 0.205]
        : [0, 0.062, 0.128, 0.205, 0.295, 0.40, 0.52];
      const durScale = fast ? 0.72 : 1.0;
      offsets.forEach((d, idx) => {
        const decay = Math.pow(0.86, idx);
        const jitter = 0.93 + Math.random() * 0.14;
        const bpFreq = (1150 + (idx % 3) * 180 + Math.random() * 160) * jitter;
        // Heavy ivory body bounce + soft mat thud
        this._playNoiseBurst(Math.max(1150, Math.min(1670, bpFreq)), 2.0, 0.022 * durScale, 0.28 * decay, d);
        this._tone(620 * jitter, 0.028 * durScale, "triangle", 0.18 * decay, d, 240 * jitter, 1400);
        this._tone(135 * jitter, 0.052 * durScale, "sine", (idx >= offsets.length - 2 ? 0.22 : 0.12) * decay, d + 0.002, 54);
      });
    }

    diceLand() {
      // Landing thud integrated into diceRoll()
    }

    tsumoImpact() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._duckBgmBrief(0.14, 110, 0.35);
      this._playNoiseBurst(2200, 1.3, 0.034, 0.56, 0, 3800);
      this._tone(320, 0.09, "triangle", 0.44, 0, 110, 1100);
      this._tone(110, 0.22, "sine", 0.62, 0, 30);
    }

    tsumo() {
      // Silenced: replaced by tsumoImpact()
    }

    gameover() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      // 0.00s: Quiet dry tile turn-down click + sub drop (135Hz -> 48Hz, 0.14s)
      this._playNoiseBurst(1350, 2.2, 0.018, 0.24, 0, 720);
      this._tone(135, 0.14, "sine", 0.34, 0, 48);
      // 0.04s: Warm descending A3 (220Hz, triangle, LP 920Hz, 0.42s)
      this._tone(220.0, 0.42, "triangle", 0.24, 0.04, 218.8, 920);
      // 0.24s: Descending F3 (174.61Hz, triangle, LP 820Hz, 0.46s)
      this._tone(174.61, 0.46, "triangle", 0.26, 0.24, 173.8, 820);
      // 0.46s: Deep D minor landing chord ([73.42, 146.83, 174.61, 220.0], 1.45s, LP 1150 -> 480Hz) + low bronze bell (146.83Hz, 1.55s)
      this._clearChord([73.42, 146.83, 174.61, 220.0], 1.45, 0.32, 0.46, 1150, 480);
      this._bellHit(146.83, 1.55, 0.18, 0.46);
    }

    /**
     * Chic fixed-pitch watch/wood tick for each revealed yaku row in the result modal.
     */
    resultStep(_stepIndex = 0) {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._playNoiseBurst(950, 2.6, 0.016, 0.22, 0);
      this._tone(165, 0.028, "sine", 0.13, 0, 80);
    }

    /**
     * Calm, grounded fifth + subtle bronze resonance when the total han / rank box reveals.
     */
    resultRank() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._tone(146.83, 0.42, "triangle", 0.24, 0, 146.0, 1400);
      this._tone(220.0, 0.38, "triangle", 0.18, 0.015, 219.0, 1500);
      this._bellHit(293.66, 0.36, 0.11, 0.01);
    }

    /**
     * Minimal calm dry tap when tile recovery, score box, and NEXT reveal.
     */
    resultComplete() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._playNoiseBurst(1250, 2.4, 0.015, 0.16, 0);
      this._tone(190, 0.038, "sine", 0.13, 0, 105);
    }

    resultTick(accent = false) {
      if (accent) {
        this.resultRank();
      } else {
        this.resultStep(0);
      }
    }

    playCutinSe(variant = "kan", cutinKey = "") {
      if (variant === "tsumo") return;
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;

      const key = String(cutinKey || "").toUpperCase();

      if (variant === "secret") {
        this._duckBgm(2100);
        // Stage 1 (0.00s): Sub impact + P5/octave build + rising golden bells
        this._playNoiseBurst(380, 1.0, 0.36, 0.62, 0, 4800);
        this._tone(110, 0.58, "sine", 0.58, 0, 28);
        this._tone(73.42, 0.72, "sine", 0.54, 0, 26);
        this._clearChord([146.83, 220.0, 293.66, 440.0], 0.32, 0.38, 0.0, 4000, 1500);
        this._sparkleBell(880.0, 0.72, 0.24, 0.04);
        this._sparkleBell(1174.66, 0.80, 0.26, 0.14);

        // Stage 2 (0.20s): Full radiant D Major (with F#4 = 369.99Hz) + 3 bells + high golden shimmer
        this._clearChord([73.42, 146.83, 220.0, 293.66, 369.99, 440.0, 587.33, 739.99, 880.0], 1.55, 0.44, 0.20, 5200, 1400);
        this._brassChord([73.42, 146.83, 220.0, 293.66, 369.99, 440.0, 587.33, 880.0], 1.55, 0.28, 0.20, 4600, 1200);
        this._bellHit(293.66, 1.25, 0.22, 0.20);
        this._bellHit(587.33, 1.30, 0.20, 0.23);
        this._bellHit(880.0, 1.35, 0.18, 0.26);
        this._sparkleBell(1760.0, 0.90, 0.28, 0.24);
        this._sparkleBell(2349.32, 1.05, 0.28, 0.34);
        this._sparkleBell(1760.0, 1.15, 0.20, 0.50);
        this._sparkleBell(2349.32, 1.25, 0.22, 0.62);
        return;
      }

      if (variant === "san" || variant === "yakuman") {
        // Two-stage grand yakuman fanfare for both SAN-* and KAZOE YAKUMAN
        this._duckBgm(1600);
        // Stage 1 (0.00s): Sub drop (120Hz->30Hz) + P5/octave chord + ascending bells (880Hz -> 1174.66Hz)
        this._playNoiseBurst(620, 1.15, 0.24, 0.54, 0, 4400);
        this._tone(120, 0.46, "sine", 0.58, 0, 30);
        this._clearChord([146.83, 220.0, 293.66, 440.0], 0.36, 0.38, 0.0, 3600, 1400);
        this._sparkleBell(880.0, 0.42, 0.22, 0.0);
        this._sparkleBell(1174.66, 0.48, 0.24, 0.11);

        // Stage 2 (0.22s): Full 7-note octave chord (73.42..880Hz, 1.15s) + 2 bells + dual high bells + 0.44s shimmer
        this._tone(73.42, 0.85, "sine", 0.46, 0.22, 72.5);
        this._clearChord([73.42, 146.83, 220.0, 293.66, 440.0, 587.33, 880.0], 1.15, 0.42, 0.22, 4600, 1300);
        this._brassChord([73.42, 146.83, 220.0, 293.66, 440.0, 587.33, 880.0], 1.15, 0.24, 0.22, 4000, 1100);
        this._bellHit(293.66, 0.95, 0.20, 0.22);
        this._bellHit(587.33, 1.05, 0.18, 0.24);
        this._sparkleBell(1174.66, 0.78, 0.28, 0.22);
        this._sparkleBell(1760.0, 0.72, 0.22, 0.22);
        this._sparkleBell(1760.0, 0.92, 0.20, 0.44);
        return;
      }

      // Clear sparkling double-bell chimes paired for CHIN vs MAN families
      if (key === "OCHINCHIN") {
        this._duckBgm(1050);
        this._playNoiseBurst(1100, 1.4, 0.13, 0.32, 0, 4200);
        this._tone(146.83, 0.30, "sine", 0.38, 0, 73.42);
        this._tone(73.42, 0.65, "sine", 0.44, 0.12, 72.8);
        this._clearChord([146.83, 293.66, 440.0, 587.33, 880.0, 1174.66], 0.88, 0.40, 0.01, 4200, 1400);
        this._sparkleBell(1174.66, 0.55, 0.26, 0.01);
        this._sparkleBell(1760.0, 0.45, 0.12, 0.02);
        this._sparkleBell(1174.66, 0.78, 0.28, 0.145);
        this._sparkleBell(2349.32, 0.55, 0.12, 0.155);
        return;
      }

      if (key === "CHINCHIN") {
        this._duckBgm(700);
        this._playNoiseBurst(1400, 1.5, 0.09, 0.26, 0, 3800);
        this._tone(146.83, 0.30, "sine", 0.36, 0, 73.42);
        this._clearChord([293.66, 440.0, 587.33, 880.0], 0.56, 0.34, 0.01, 3800, 1300);
        this._sparkleBell(1174.66, 0.42, 0.22, 0.01);
        this._sparkleBell(1174.66, 0.54, 0.24, 0.135);
        return;
      }

      if (key === "OMANMAN") {
        this._duckBgm(1050);
        this._playNoiseBurst(950, 1.4, 0.13, 0.32, 0, 3600);
        this._tone(110.0, 0.30, "sine", 0.38, 0, 55.0);
        this._tone(55.0, 0.65, "sine", 0.44, 0.12, 54.5);
        this._clearChord([110.0, 220.0, 329.63, 440.0, 659.25, 880.0], 0.88, 0.40, 0.01, 3800, 1200);
        this._sparkleBell(880.0, 0.55, 0.26, 0.01);
        this._sparkleBell(1318.51, 0.45, 0.12, 0.02);
        this._sparkleBell(880.0, 0.78, 0.28, 0.145);
        this._sparkleBell(1760.0, 0.55, 0.12, 0.155);
        return;
      }

      if (key === "MANMAN") {
        this._duckBgm(700);
        this._playNoiseBurst(1100, 1.5, 0.09, 0.26, 0, 3400);
        this._tone(110.0, 0.30, "sine", 0.36, 0, 55.0);
        this._clearChord([220.0, 329.63, 440.0, 659.25], 0.56, 0.34, 0.01, 3400, 1200);
        this._sparkleBell(880.0, 0.42, 0.22, 0.01);
        this._sparkleBell(880.0, 0.54, 0.24, 0.135);
        return;
      }

      if (variant === "kakan") {
        this._duckBgm(1000);
        this._playNoiseBurst(1000, 1.4, 0.12, 0.30, 0, 3600);
        this._tone(146.83, 0.28, "sine", 0.38, 0, 73.42);
        this._clearChord([146.83, 220.0, 293.66, 440.0, 587.33], 0.76, 0.36, 0.01, 3600, 1200);
        this._sparkleBell(880.0, 0.48, 0.20, 0.01);
        this._sparkleBell(1174.66, 0.60, 0.22, 0.14);
        return;
      }

      // Other 4-tile Kan (OMANKO / OCHINKO): pure perfect-5th + octave harmony & bell
      this._duckBgm(650);
      this._playNoiseBurst(1200, 1.5, 0.09, 0.28, 0, 3400);
      this._tone(146.83, 0.32, "sine", 0.38, 0, 73.42);
      this._clearChord([146.83, 220.0, 293.66, 440.0, 587.33], 0.52, 0.34, 0.01, 3400, 1200);
      this._sparkleBell(880.0, 0.40, 0.16, 0.015);
    }

    playOsechinkoSlideSe() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._playNoiseBurst(380, 1.2, 0.26, 0.38, 0, 960);
      this._playNoiseBurst(1200, 1.8, 0.24, 0.34, 0.02, 3200);
      this._tone(104, 0.25, "triangle", 0.26, 0, 54, 520);
    }

    playOsechinkoLockSe() {
      const seGain = this.getEffectiveSeGain();
      if (seGain <= 0.001) return;
      this._duckBgmBrief(0.03, 120, 0.5);
      this._playNoiseBurst(3200, 2.1, 0.022, 0.55, 0);
      this._playNoiseBurst(6200, 2.4, 0.016, 0.42, 0);
      this._tone(240, 0.13, "triangle", 0.36, 0, 72, 620);
      this._tone(120, 0.26, "sine", 0.56, 0, 30);
      this._bellHit(880, 0.24, 0.18, 0.005);
    }
  }

  NS.Audio = {
    AudioEngine
  };
})(window.NkoMahjong = window.NkoMahjong || {});
