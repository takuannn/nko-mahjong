((NS) => {
  "use strict";

  const {
    INITIAL_HAND_SIZE,
    INITIAL_WALL_SIZE,
    BASE_MAX_WALL_SIZE,
    SECRET_START_ROUND,
    createTile,
    sortHand,
    createRoundDeck,
    rollNkoDiceType,
    computeNextMaxWall,
    computeNextTotalTiles,
    computeNextWallCount,
    computeOverhealBonus,
    computeRoundBonus,
    KAKAN_MELDS,
    getAvailableKans,
    getAvailableKakans,
    canDirectOsechinko,
    buildInstantOsechinkoWin,
    findWinEvaluationWithShapeCheck,
    registerGlobalLogicDebug
  } = NS.Logic;

  const { chooseKanAction, chooseDiscardUid } = NS.CpuAI;

  const {
    injectTileSvgDefs,
    createTileElement,
    createSideTileIconSVG
  } = NS.TileAssets;

  const HAN_MARK = "\u2666\uFE0E";

  const { AudioEngine } = NS.Audio;
  const { TableRenderer3D, TableRendererLite } = NS;

  injectTileSvgDefs();

  const SoundFX = new AudioEngine();

  const DICE_TARGET_ROTATIONS = {
    A: { rx: 0, ry: 0 },
    B: { rx: 0, ry: -90 },
    C: { rx: 0, ry: 180 },
    D: { rx: 0, ry: 90 },
    E: { rx: -90, ry: 0 },
    F: { rx: 90, ry: 0 }
  };

  const SETTINGS_STORAGE_KEY = "nko_mahjong_settings_v1";

  function loadEffectsSetting() {
    try {
      const raw = window.localStorage && window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return true;
      const parsed = JSON.parse(raw);
      if (typeof parsed.effectsEnabled === "boolean") return parsed.effectsEnabled;
      if (typeof parsed.diceRollEnabled === "boolean") return parsed.diceRollEnabled;
      return true;
    } catch (_) {
      return true;
    }
  }

  function saveEffectsSetting(enabled) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ effectsEnabled: Boolean(enabled) }));
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  const state = {
    round: 0,
    clearedRounds: 0,
    totalScore: 0,
    bestRoundScore: 0,
    maxWallSize: BASE_MAX_WALL_SIZE,
    roundStartWallCount: INITIAL_WALL_SIZE + INITIAL_HAND_SIZE,
    undealtHandCount: 0,
    doraType: null,
    hand: [],
    wall: [],
    discards: [],
    melds: [],
    lastDrawnUid: null,
    preserveDrawnGap: false,
    isRinshan: false,
    effectsEnabled: loadEffectsSetting(),
    phase: "title", // 'title' | 'player' | 'animating' | 'choosing' | 'roundClear' | 'gameOver'
    playMode: "manual", // 'manual' | 'auto'
    autoSpeed: 1,       // 1 | 2
    paused: false,
    runId: 0,           // Monotonic generation token to abort stale async flows on restart/title return
    pendingConfirmAction: null,
    actions: {
      winEval: null,
      kanActions: []
    },
    pendingNextWallCount: INITIAL_WALL_SIZE,
    pendingNextMaxWall: BASE_MAX_WALL_SIZE
  };

  registerGlobalLogicDebug({ state });

  const dom = {
    appShell: document.getElementById("appShell"),
    stageViewport: document.getElementById("stageViewport"),
    pinchOverlay: document.getElementById("pinchOverlay"),
    finalPhaseAura: document.getElementById("finalPhaseAura"),
    roundSplash: document.getElementById("roundSplash"),
    roundSplashText: document.getElementById("roundSplashText"),
    roundSplashTiles: document.getElementById("roundSplashTiles"),
    hudRound: document.getElementById("hudRound"),
    hudScore: document.getElementById("hudScore"),
    hudWall: document.getElementById("hudWall"),
    wallCard: document.getElementById("wallCard"),
    wallMeterFill: document.getElementById("wallMeterFill"),
    hudDoraSlot: document.getElementById("hudDoraSlot"),
    autoControls: document.getElementById("autoControls"),
    btnAutoSpeed: document.getElementById("btnAutoSpeed"),
    btnMenu: document.getElementById("btnMenu"),
    actionPopup: document.getElementById("actionPopup"),
    btnTsumo: document.getElementById("btnTsumo"),
    btnKan: document.getElementById("btnKan"),
    choiceBanner: document.getElementById("choiceBanner"),
    choiceTitle: document.getElementById("choiceTitle"),
    choiceList: document.getElementById("choiceList"),
    btnChoiceCancel: document.getElementById("btnChoiceCancel"),
    titleScreen: document.getElementById("titleScreen"),
    btnStartManual: document.getElementById("btnStartManual"),
    btnStartAuto: document.getElementById("btnStartAuto"),
    btnTitleSetting: document.getElementById("btnTitleSetting"),
    diceOverlay: document.getElementById("diceOverlay"),
    diceBannerTitle: document.getElementById("diceBannerTitle"),
    diceCube: document.getElementById("diceCube"),
    osechinkoIntroOverlay: document.getElementById("osechinkoIntroOverlay"),
    osechinkoIntroStage: document.getElementById("osechinkoIntroStage"),
    cutinOverlay: document.getElementById("cutinOverlay"),
    cutinRomaji: document.getElementById("cutinRomaji"),
    roundClearModal: document.getElementById("roundClearModal"),
    roundClearCard: document.querySelector("#roundClearModal .modal-card"),
    clearRoundLabel: document.getElementById("clearRoundLabel"),
    clearHandStrip: document.getElementById("clearHandStrip"),
    clearMeldList: document.getElementById("clearMeldList"),
    clearBonusList: document.getElementById("clearBonusList"),
    clearRankBox: document.getElementById("clearRankBox"),
    clearTotalHan: document.getElementById("clearTotalHan"),
    clearWallCalc: document.getElementById("clearWallCalc"),
    clearScoreBox: document.getElementById("clearScoreBox"),
    btnNextRound: document.getElementById("btnNextRound"),
    gameOverModal: document.getElementById("gameOverModal"),
    overTotalScore: document.getElementById("overTotalScore"),
    overClearedRounds: document.getElementById("overClearedRounds"),
    btnRetry: document.getElementById("btnRetry"),
    btnOverTitle: document.getElementById("btnOverTitle"),
    menuModal: document.getElementById("menuModal"),
    menuCard: document.getElementById("menuCard"),
    menuModalTitle: document.getElementById("menuModalTitle"),
    btnMenuClose: document.getElementById("btnMenuClose"),
    btnMuteMaster: document.getElementById("btnMuteMaster"),
    sliderMaster: document.getElementById("sliderMaster"),
    btnMuteSe: document.getElementById("btnMuteSe"),
    sliderSe: document.getElementById("sliderSe"),
    btnMuteBgm: document.getElementById("btnMuteBgm"),
    sliderBgm: document.getElementById("sliderBgm"),
    btnToggleEffects: document.getElementById("btnToggleEffects"),
    menuConfirmBox: document.getElementById("menuConfirmBox"),
    menuConfirmText: document.getElementById("menuConfirmText"),
    btnMenuConfirmNo: document.getElementById("btnMenuConfirmNo"),
    btnMenuConfirmYes: document.getElementById("btnMenuConfirmYes"),
    btnMenuRestart: document.getElementById("btnMenuRestart"),
    btnMenuTitle: document.getElementById("btnMenuTitle")
  };

  let renderer = null;

  function waitMs(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  /**
   * Wait duration while respecting menu pause state and runId cancellation.
   */
  async function waitPausableMs(ms, runId) {
    let elapsed = 0;
    const step = 40;
    while (elapsed < ms) {
      if (state.runId !== runId) return false;
      await waitMs(step);
      if (state.runId !== runId) return false;
      if (!state.paused) {
        elapsed += step * (state.playMode === "auto" ? state.autoSpeed : 1);
      }
    }
    return true;
  }

  function renderAudioMenuUI() {
    const chMap = [
      ["master", dom.btnMuteMaster, dom.sliderMaster],
      ["se", dom.btnMuteSe, dom.sliderSe],
      ["bgm", dom.btnMuteBgm, dom.sliderBgm]
    ];
    for (const [key, btn, slider] of chMap) {
      const ch = SoundFX.channels[key];
      if (!ch) continue;
      btn.classList.toggle("muted", Boolean(ch.muted));
      btn.setAttribute("aria-pressed", String(Boolean(ch.muted)));
      slider.value = String(Math.round(ch.volume * 100));
    }
    dom.btnToggleEffects.textContent = state.effectsEnabled ? "ON" : "OFF";
    dom.btnToggleEffects.classList.toggle("off", !state.effectsEnabled);
  }

  function renderHUD() {
    dom.hudRound.textContent = `ROUND ${state.round}`;
    dom.hudScore.textContent = state.totalScore.toLocaleString();

    const isFinalPhase = state.round >= SECRET_START_ROUND && state.phase !== "title";
    dom.appShell.classList.toggle("is-title", state.phase === "title");
    dom.appShell.classList.toggle("final-phase", isFinalPhase);
    SoundFX.setFinalPhase(isFinalPhase);

    const w = state.wall.length;
    const visibleWall = state.phase === "title"
      ? (INITIAL_WALL_SIZE + INITIAL_HAND_SIZE)
      : (w + state.undealtHandCount);
    const maxTotal = state.maxWallSize + INITIAL_HAND_SIZE;
    dom.hudWall.textContent = `${visibleWall} / ${maxTotal}`;
    dom.wallMeterFill.style.width = `${Math.max(0, Math.min(100, (visibleWall / Math.max(1, maxTotal)) * 100))}%`;

    dom.wallCard.classList.remove("warn", "critical");
    dom.pinchOverlay.classList.remove("pinch-low", "pinch-last");

    if (state.phase !== "title" && state.phase !== "roundClear" && state.phase !== "gameOver" && state.undealtHandCount === 0) {
      if (w <= 1) {
        dom.wallCard.classList.add("critical");
        dom.pinchOverlay.classList.add("pinch-last");
      } else if (w <= 5) {
        dom.wallCard.classList.add("critical");
        dom.pinchOverlay.classList.add("pinch-low");
      } else if (w <= 10) {
        dom.wallCard.classList.add("warn");
      }
    }

    dom.hudDoraSlot.innerHTML = "";
    if (state.doraType) {
      dom.hudDoraSlot.appendChild(createTileElement(state.doraType, "tile-sm", "", true));
    } else {
      const placeholder = document.createElement("span");
      placeholder.style.color = "rgba(255,255,255,0.45)";
      placeholder.style.fontWeight = "800";
      placeholder.textContent = "—";
      dom.hudDoraSlot.appendChild(placeholder);
    }

    dom.autoControls.classList.toggle("active", state.playMode === "auto" && state.phase !== "title");
    dom.btnAutoSpeed.textContent = `${state.autoSpeed}x`;
  }

  function renderActionPopup() {
    const canManualAct = state.phase === "player" && state.playMode === "manual" && !state.paused;
    const canTsumo = canManualAct && state.actions.winEval !== null;
    const canKan = canManualAct && state.actions.kanActions.length > 0;

    if (!canManualAct || (!canTsumo && !canKan)) {
      dom.actionPopup.classList.remove("open");
      dom.btnTsumo.style.display = "none";
      dom.btnKan.style.display = "none";
      return;
    }

    dom.btnTsumo.style.display = canTsumo ? "inline-flex" : "none";
    dom.btnTsumo.disabled = !canTsumo;
    const hasOsechinko = canKan && state.actions.kanActions.some(
      (act) => act && act.meld && act.meld.id === "OSECHINKO"
    );
    dom.btnKan.textContent = hasOsechinko ? "OSECHINKO" : "KAN";
    dom.btnKan.classList.toggle("secret-kan", hasOsechinko);
    dom.btnKan.style.display = canKan ? "inline-flex" : "none";
    dom.btnKan.disabled = !canKan;
    dom.actionPopup.classList.add("open");
  }

  function syncBoard(animateDrawUids = null) {
    if (!renderer) return;
    const manualInteractive = state.phase === "player" && state.playMode === "manual" && !state.paused;
    renderer.syncState({
      hand: state.hand,
      discards: state.discards,
      melds: state.melds,
      wallCount: state.phase === "title" ? 0 : (state.wall.length + state.undealtHandCount),
      roundStartWallCount: state.roundStartWallCount,
      lastDrawnUid: state.lastDrawnUid,
      preserveDrawnGap: state.preserveDrawnGap,
      animateDrawUids,
      doraType: state.doraType,
      interactive: manualInteractive
    });
  }

  function renderAll(animateDrawUids = null) {
    renderHUD();
    renderActionPopup();
    syncBoard(animateDrawUids);
  }

  function refreshActions() {
    const cleanHand = state.hand.filter(Boolean);
    const res = findWinEvaluationWithShapeCheck(
      cleanHand,
      state.melds,
      state.wall.length,
      state.isRinshan,
      state.doraType
    );
    state.actions.winEval = res.best;

    const directOsechinko = canDirectOsechinko(cleanHand, state.melds)
      ? [{ kind: "direct_osechinko", meld: KAKAN_MELDS.OSECHINKO }]
      : [];
    const kans = getAvailableKans(cleanHand, state.melds).map((meld) => ({
      kind: "kan",
      meld
    }));
    const kakans = getAvailableKakans(cleanHand, state.melds).map((opt) => ({
      kind: "kakan",
      targetMeldIndex: opt.targetMeldIndex,
      fromMeld: opt.fromMeld,
      toMeld: opt.toMeld,
      meld: opt.toMeld
    }));
    state.actions.kanActions = [...directOsechinko, ...kans, ...kakans];
  }

  async function playRoundSplash(roundNum, startTotalTiles, runId) {
    if (state.runId !== runId) return false;
    const isHigh = roundNum >= 20;
    dom.roundSplashText.textContent = `ROUND ${roundNum}`;

    if (dom.roundSplashTiles) {
      dom.roundSplashTiles.innerHTML = "";
      dom.roundSplashTiles.appendChild(createSideTileIconSVG("side-tile-icon"));
      const countSpan = document.createElement("span");
      countSpan.textContent = `× ${startTotalTiles}`;
      dom.roundSplashTiles.appendChild(countSpan);
    }

    dom.roundSplash.classList.remove("active", "high-round");
    if (isHigh) {
      dom.roundSplash.classList.add("high-round");
      SoundFX.roundBell();
    }
    void dom.roundSplash.offsetWidth;
    dom.roundSplash.classList.add("active");

    const ok = await waitPausableMs(isHigh ? 1120 : 900, runId);
    dom.roundSplash.classList.remove("active", "high-round");
    return ok;
  }

  function playNkoDice(mode = "DORA", predeterminedType = null, runId = state.runId) {
    const resultType = predeterminedType || rollNkoDiceType();
    if (!state.effectsEnabled) {
      return Promise.resolve(resultType);
    }

    const target = DICE_TARGET_ROTATIONS[resultType];
    const isAuto = state.playMode === "auto";
    const rollMs = isAuto ? Math.round(920 / state.autoSpeed) : 920;
    const landMs = isAuto ? Math.round(920 / state.autoSpeed) : 920;
    const doneMs = isAuto ? Math.round(1680 / state.autoSpeed) : 1720;

    return new Promise((resolve) => {
      let settled = false;
      let landTimer = null;
      let doneTimer = null;

      dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
      if (mode === "RINSHAN") {
        dom.diceOverlay.classList.add("mode-rinshan");
        dom.diceBannerTitle.textContent = "RINSHAN";
      } else {
        dom.diceOverlay.classList.add("mode-dora");
        dom.diceBannerTitle.textContent = "DORA";
      }

      const startRx = Math.floor(Math.random() * 220) - 110;
      const startRy = Math.floor(Math.random() * 220) - 110;
      const finalRx = 720 + target.rx;
      const finalRy = 1080 + target.ry;

      dom.diceCube.style.transition = "none";
      dom.diceCube.style.transform = `rotateX(${startRx}deg) rotateY(${startRy}deg)`;
      dom.diceOverlay.classList.add("active");
      void dom.diceCube.offsetWidth;

      dom.diceCube.style.transition = `transform ${rollMs}ms cubic-bezier(0.16, 0.88, 0.22, 1)`;
      dom.diceCube.style.transform = `rotateX(${finalRx}deg) rotateY(${finalRy}deg)`;
      SoundFX.diceRoll();

      function finish(wasSkipped) {
        if (settled) return;
        settled = true;
        if (landTimer) window.clearTimeout(landTimer);
        if (doneTimer) window.clearTimeout(doneTimer);
        dom.diceOverlay.removeEventListener("click", onSkip);
        if (wasSkipped) {
          dom.diceCube.style.transition = "none";
          dom.diceCube.style.transform = `rotateX(${finalRx}deg) rotateY(${finalRy}deg)`;
        }
        dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
        resolve(resultType);
      }

      function onSkip() {
        finish(true);
      }

      dom.diceOverlay.addEventListener("click", onSkip);

      landTimer = window.setTimeout(() => {
        if (settled || state.runId !== runId) return;
        dom.diceOverlay.classList.add("landed");
      }, landMs);

      doneTimer = window.setTimeout(() => {
        finish(false);
      }, doneMs);
    });
  }

  function playCutIn(romajiText, variant = "kan", runId = state.runId) {
    return new Promise((resolve) => {
      if (state.runId !== runId) {
        resolve();
        return;
      }
      dom.cutinRomaji.textContent = romajiText;

      dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "tsumo-fast");
      void dom.cutinOverlay.offsetWidth;

      const isTsumoFast = variant === "tsumo";
      if (isTsumoFast) dom.cutinOverlay.classList.add("tsumo-fast");
      if (variant === "secret") dom.cutinOverlay.classList.add("secret");
      if (variant === "yakuman") dom.cutinOverlay.classList.add("yakuman");
      dom.cutinOverlay.classList.add("active");

      if (renderer) renderer.triggerShake(variant === "kan" ? 0.72 : 1.0, 0.36);

      if (!isTsumoFast) {
        SoundFX.playCutinSe(variant);
      }

      const durationMs = isTsumoFast ? 940 : 1320;
      window.setTimeout(() => {
        dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "tsumo-fast");
        resolve();
      }, durationMs);
    });
  }

  async function playOsechinkoIntro(runId = state.runId) {
    if (state.runId !== runId || !dom.osechinkoIntroOverlay || !dom.osechinkoIntroStage) return;

    const cleanup = () => {
      dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
      dom.osechinkoIntroStage.innerHTML = "";
    };

    dom.osechinkoIntroStage.innerHTML = "";
    const flash = document.createElement("div");
    flash.className = "osechinko-intro-flash";

    const row = document.createElement("div");
    row.className = "osechinko-intro-row";
    row.appendChild(createTileElement("F", "tile-lg", "", state.doraType === "F"));

    const insertSlot = document.createElement("div");
    insertSlot.className = "osechinko-insert-slot";
    const goldSlit = document.createElement("div");
    goldSlit.className = "osechinko-gold-slit";
    const dropWrap = document.createElement("div");
    dropWrap.className = "osechinko-drop-g";
    dropWrap.appendChild(createTileElement("G", "tile-lg", "", state.doraType === "G"));
    insertSlot.appendChild(goldSlit);
    insertSlot.appendChild(dropWrap);
    row.appendChild(insertSlot);

    for (const type of ["C", "D", "E"]) {
      row.appendChild(createTileElement(type, "tile-lg", "", state.doraType === type));
    }

    dom.osechinkoIntroStage.appendChild(flash);
    dom.osechinkoIntroStage.appendChild(row);

    dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
    void dom.osechinkoIntroOverlay.offsetWidth;
    dom.osechinkoIntroOverlay.classList.add("active");

    if (!(await waitPausableMs(180, runId))) {
      cleanup();
      return;
    }
    dom.osechinkoIntroOverlay.classList.add("phase-split");
    SoundFX.playOsechinkoSlideSe();

    if (!(await waitPausableMs(280, runId))) {
      cleanup();
      return;
    }
    dom.osechinkoIntroOverlay.classList.add("phase-drop");

    if (!(await waitPausableMs(160, runId))) {
      cleanup();
      return;
    }
    dom.osechinkoIntroOverlay.classList.add("phase-lock");
    SoundFX.playOsechinkoLockSe();
    if (renderer) renderer.triggerShake(1.05, 0.34);

    if (!(await waitPausableMs(260, runId))) {
      cleanup();
      return;
    }
    cleanup();
  }

  async function startRound(wallSize, runId = state.runId) {
    if (state.runId !== runId) return;

    const startTotalTiles = wallSize + INITIAL_HAND_SIZE;
    state.phase = "animating";
    state.hand = [];
    state.discards = [];
    state.melds = [];
    state.isRinshan = false;
    state.preserveDrawnGap = false;
    state.lastDrawnUid = null;
    state.doraType = null;
    state.roundStartWallCount = startTotalTiles;
    state.undealtHandCount = INITIAL_HAND_SIZE;
    dom.choiceBanner.classList.remove("open");

    const deck = createRoundDeck(wallSize, state.round);
    state.wall = deck.wall;
    state.actions = { winEval: null, kanActions: [] };

    // Stage 0: Show full pre-deal 3D wall (all round total tiles) and Round Start Splash
    renderAll(null);

    if (!(await playRoundSplash(state.round, startTotalTiles, runId))) return;
    if (state.runId !== runId) return;

    // Step 1: Roll NKO DICE to determine Dora FIRST (or instant if Dice Roll OFF)
    const doraResult = await playNkoDice("DORA", null, runId);
    if (state.runId !== runId) return;

    state.doraType = doraResult;
    renderHUD();
    if (!(await waitPausableMs(150, runId))) return;

    // Step 2: Mahjong-style rhythmic dealing (4 -> 4 unsorted -> ripai sort -> 1 drawn)
    const dealSource = deck.rawHand || deck.hand;
    const batch1 = dealSource.slice(0, 4);
    state.hand = batch1;
    state.undealtHandCount = Math.max(0, INITIAL_HAND_SIZE - batch1.length);
    SoundFX.dealBatch(4);
    renderAll(batch1.map((t) => t.uid));
    if (!(await waitPausableMs(180, runId))) return;

    const batch2 = dealSource.slice(4, 8);
    state.hand = dealSource.slice();
    state.undealtHandCount = 0;
    SoundFX.dealBatch(4);
    renderAll(batch2.map((t) => t.uid));
    if (!(await waitPausableMs(240, runId))) return;

    state.hand = sortHand(state.hand);
    renderAll(null);
    if (!(await waitPausableMs(180, runId))) return;

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;
    SoundFX.dealBatch(1);
    renderAll(drawn.uid);
    if (!(await waitPausableMs(210, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);

    if (state.playMode === "auto") {
      scheduleAutoStep(runId);
    }
  }

  function startNewGame(mode = state.playMode) {
    state.runId += 1;
    const myRunId = state.runId;
    state.playMode = mode;
    state.paused = false;
    state.round = 0;
    state.clearedRounds = 0;
    state.totalScore = 0;
    state.bestRoundScore = 0;
    state.maxWallSize = BASE_MAX_WALL_SIZE;
    state.pendingNextWallCount = INITIAL_WALL_SIZE;
    state.pendingNextMaxWall = BASE_MAX_WALL_SIZE;

    dom.titleScreen.classList.remove("open");
    dom.menuModal.classList.remove("open");
    dom.menuConfirmBox.classList.remove("open");
    dom.roundClearModal.classList.remove("open");
    dom.gameOverModal.classList.remove("open");
    dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
    dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "tsumo-fast");
    if (dom.osechinkoIntroOverlay) {
      dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
    }
    dom.roundSplash.classList.remove("active", "high-round");

    SoundFX.onGameReset();
    startRound(INITIAL_WALL_SIZE, myRunId);
  }

  function returnToTitle() {
    state.runId += 1;
    state.paused = false;
    state.phase = "title";
    state.hand = [];
    state.discards = [];
    state.melds = [];
    state.doraType = null;
    state.lastDrawnUid = null;
    state.preserveDrawnGap = false;
    state.round = 0;
    state.wall = [];
    state.maxWallSize = BASE_MAX_WALL_SIZE;
    state.roundStartWallCount = INITIAL_WALL_SIZE + INITIAL_HAND_SIZE;
    state.undealtHandCount = 0;

    dom.menuConfirmBox.classList.remove("open");
    dom.menuModal.classList.remove("open");
    dom.roundClearModal.classList.remove("open");
    dom.gameOverModal.classList.remove("open");
    dom.choiceBanner.classList.remove("open");
    dom.actionPopup.classList.remove("open");
    dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
    dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "tsumo-fast");
    if (dom.osechinkoIntroOverlay) {
      dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
    }
    dom.roundSplash.classList.remove("active", "high-round");
    dom.titleScreen.classList.add("open");

    SoundFX.onGameReset();
    renderAll(null);
  }

  function consumeTilesKeepingHoles(hand, requiredTypes) {
    const handWithHoles = hand.slice();
    const rinshanFlags = [];
    for (const reqType of requiredTypes) {
      const idx = handWithHoles.findIndex((t) => t && t.type === reqType);
      if (idx === -1) return null;
      rinshanFlags.push(Boolean(handWithHoles[idx].isRinshanTile));
      handWithHoles[idx] = null;
    }
    return { handWithHoles, rinshanFlags };
  }

  function runKanAction(action, runId = state.runId) {
    if (!action) return;
    if (action.kind === "direct_osechinko") {
      return executeDirectOsechinko(runId);
    }
    if (action.kind === "kakan") {
      return executeKakan(action, runId);
    }
    return executeKan(action.meld, runId);
  }

  async function executeDirectOsechinko(runId = state.runId) {
    if (state.runId !== runId) return;
    dom.choiceBanner.classList.remove("open");
    state.phase = "animating";
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    state.lastDrawnUid = null;

    const oseMeld = KAKAN_MELDS.OSECHINKO;
    const consumed = consumeTilesKeepingHoles(state.hand, oseMeld.tiles);
    if (!consumed) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = consumed.handWithHoles;
    const meldIdx = state.melds.length;
    state.melds.push({ ...oseMeld, rinshanFlags: consumed.rinshanFlags });
    renderAll(null);

    await playOsechinkoIntro(runId);
    if (state.runId !== runId) return;

    await playCutIn(oseMeld.romaji, "secret", runId);
    if (state.runId !== runId) return;

    if (!(await waitPausableMs(240, runId))) return;

    state.actions = {
      winEval: buildInstantOsechinkoWin(state.melds[meldIdx]),
      kanActions: []
    };
    state.phase = "player";
    await handleTsumo(runId, { isInstantOsechinko: true });
  }

  async function executeKan(kanDef, runId = state.runId) {
    if (state.runId !== runId) return;
    dom.choiceBanner.classList.remove("open");
    state.phase = "animating";
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    state.lastDrawnUid = null; // Clear pre-Kan drawn UID so post-cutin sort aligns cleanly

    const consumed = consumeTilesKeepingHoles(state.hand, kanDef.tiles);
    if (!consumed) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = consumed.handWithHoles;
    state.melds.push({ ...kanDef, rinshanFlags: consumed.rinshanFlags });
    renderAll(null);

    await playCutIn(kanDef.romaji, "kan", runId);
    if (state.runId !== runId) return;

    const bonusType = await playNkoDice("RINSHAN", null, runId);
    if (state.runId !== runId) return;

    state.hand = sortHand(state.hand.filter(Boolean));
    const bonusTile = createTile(bonusType, true);
    state.hand.push(bonusTile);
    state.lastDrawnUid = bonusTile.uid;
    state.isRinshan = true;
    SoundFX.dealBatch(1);
    renderAll(bonusTile.uid);
    if (!(await waitPausableMs(210, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);

    if (state.playMode === "auto") {
      scheduleAutoStep(runId);
    }
  }

  async function executeKakan(kakanOption, runId = state.runId) {
    if (state.runId !== runId) return;
    dom.choiceBanner.classList.remove("open");
    state.phase = "animating";
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    state.lastDrawnUid = null;

    const reqTile = kakanOption.toMeld.requiredTile || "F";
    const consumed = consumeTilesKeepingHoles(state.hand, [reqTile]);
    if (!consumed) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = consumed.handWithHoles;

    const prevFlags = Array.isArray(kakanOption.fromMeld.rinshanFlags)
      ? kakanOption.fromMeld.rinshanFlags.slice()
      : new Array(kakanOption.fromMeld.tiles.length).fill(false);
    const reqFlag = Boolean(consumed.rinshanFlags[0]);
    const insertIdx = kakanOption.toMeld.id === "OSECHINKO" ? 1 : 0;
    const nextFlags = prevFlags.slice();
    nextFlags.splice(insertIdx, 0, reqFlag);

    state.melds[kakanOption.targetMeldIndex] = { ...kakanOption.toMeld, rinshanFlags: nextFlags };
    renderAll(null);

    if (kakanOption.toMeld.id === "OSECHINKO") {
      await playOsechinkoIntro(runId);
      if (state.runId !== runId) return;

      await playCutIn(kakanOption.toMeld.romaji, "secret", runId);
      if (state.runId !== runId) return;

      if (!(await waitPausableMs(240, runId))) return;

      state.actions = {
        winEval: buildInstantOsechinkoWin(state.melds[kakanOption.targetMeldIndex]),
        kanActions: []
      };
      state.phase = "player";
      await handleTsumo(runId, { isInstantOsechinko: true });
      return;
    }

    const variant = kakanOption.toMeld.isSecret ? "secret" : "kakan";
    await playCutIn(kakanOption.toMeld.romaji, variant, runId);
    if (state.runId !== runId) return;

    const bonusType = await playNkoDice("RINSHAN", null, runId);
    if (state.runId !== runId) return;

    state.hand = sortHand(state.hand.filter(Boolean));
    const bonusTile = createTile(bonusType, true);
    state.hand.push(bonusTile);
    state.lastDrawnUid = bonusTile.uid;
    state.isRinshan = true;
    SoundFX.dealBatch(1);
    renderAll(bonusTile.uid);
    if (!(await waitPausableMs(210, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);

    if (state.playMode === "auto") {
      scheduleAutoStep(runId);
    }
  }

  function openKanChoicePicker() {
    state.phase = "choosing";
    dom.choiceList.innerHTML = "";
    dom.choiceTitle.textContent = "SELECT KAN";

    for (const item of state.actions.kanActions) {
      const meld = item.meld;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card";

      const preview = document.createElement("div");
      preview.className = "meld-tiles";
      for (const t of meld.tiles) {
        preview.appendChild(createTileElement(t, "tile-xs", "", state.doraType === t));
      }

      btn.appendChild(preview);
      btn.addEventListener("click", () => {
        runKanAction(item, state.runId);
      });
      dom.choiceList.appendChild(btn);
    }

    dom.actionPopup.classList.remove("open");
    dom.choiceBanner.classList.add("open");
    renderHUD();
    syncBoard(null);
  }

  async function handleTsumo(runId = state.runId, options = {}) {
    if (state.runId !== runId || state.phase !== "player" || !state.actions.winEval) return;
    const isInstantOsechinko = Boolean(options && options.isInstantOsechinko);
    const win = state.actions.winEval;
    state.phase = "animating";
    state.popupDismissed = false;
    renderAll(null);

    if (!isInstantOsechinko) {
      // Stage 1: Trigger TSUMO cut-in simultaneously with slamming the rightmost winning tile
      const onSingleImpact = () => {
        if (state.runId !== runId) return;
        SoundFX.tsumoImpact();
        if (renderer) renderer.triggerShake(0.48, 0.16);
      };
      const onRestImpact = () => {
        if (state.runId !== runId) return;
        if (renderer) renderer.triggerShake(0.74, 0.22);
      };

      const cutinPromise = playCutIn("TSUMO", "tsumo", runId);
      const slamPromise = (async () => {
        if (renderer && typeof renderer.playTsumoRevealSingle === "function") {
          await renderer.playTsumoRevealSingle(onSingleImpact);
          if (state.runId !== runId) return;
        }
        if (!(await waitPausableMs(180, runId))) return;
        if (renderer && typeof renderer.playTsumoRevealRest === "function") {
          await renderer.playTsumoRevealRest(onRestImpact);
        } else if (renderer && typeof renderer.playTsumoReveal === "function") {
          await renderer.playTsumoReveal();
        }
      })();

      await Promise.all([cutinPromise, slamPromise]);
      if (state.runId !== runId) return;

      // Extended linger (+0.5s) after full reveal before result / special cut-ins
      if (!(await waitPausableMs(680, runId))) return;
    }

    const remainingWall = state.wall.length;
    const currMaxWall = state.maxWallSize;
    const nextMaxWall = computeNextMaxWall(currMaxWall);
    const nextTotal = computeNextTotalTiles(remainingWall, win.totalWallBonus, nextMaxWall);
    const nextWallCount = computeNextWallCount(remainingWall, win.totalWallBonus, nextMaxWall);
    const roundBonus = computeRoundBonus(state.round);
    const winScore = win.totalPoints + roundBonus;
    const overheal = computeOverhealBonus(remainingWall, win.totalWallBonus, nextMaxWall);
    const earnedPoints = winScore + overheal.overhealPoints;

    state.totalScore += earnedPoints;
    state.clearedRounds += 1;
    if (earnedPoints > state.bestRoundScore) {
      state.bestRoundScore = earnedPoints;
    }

    state.pendingNextMaxWall = nextMaxWall;
    state.pendingNextWallCount = nextWallCount;

    // Stage 2: Special yaku cut-ins play strictly AFTER reveal linger (skip duplicate OSECHINKO cut-in)
    let playedCutin = false;
    if (!isInstantOsechinko && win.hasOsechinko) {
      await playCutIn("OSECHINKO", "secret", runId);
      if (state.runId !== runId) return;
      playedCutin = true;
    }
    if (win.isSan) {
      await playCutIn(win.sanCutinText, "san", runId);
      if (state.runId !== runId) return;
      playedCutin = true;
    }
    if (win.isKazoeYakuman) {
      await playCutIn("YAKUMAN", "yakuman", runId);
      if (state.runId !== runId) return;
      playedCutin = true;
    }

    showRoundClearModal({
      win,
      remainingWall,
      nextTotal,
      nextWallCount,
      nextMaxWall,
      winScore,
      overheal
    }, runId);
  }

  function buildUnifiedYakuRows(win) {
    const meldRows = [];
    const bonusRows = [];

    if (win.isSan) {
      const unitHan = win.allMelds[0] ? win.allMelds[0].han : 0;
      meldRows.push({
        label: `SAN-${win.sanBase}`,
        han: unitHan * 3 + 6
      });
    } else {
      const grouped = new Map();
      for (const m of win.allMelds) {
        if (!grouped.has(m.id)) {
          grouped.set(m.id, { meld: m, count: 0 });
        }
        grouped.get(m.id).count += 1;
      }

      const hasIpekoBonus = win.bonuses.some((b) => b.kind === "ipeko");
      let mergedIpeko = false;
      for (const { meld, count } of grouped.values()) {
        if (hasIpekoBonus && !mergedIpeko && count >= 2) {
          mergedIpeko = true;
          meldRows.push({
            label: `RYAN-${meld.id}`,
            han: meld.han * 2 + 1
          });
          if (count === 3 && meld.han > 0) {
            meldRows.push({
              label: meld.id,
              han: meld.han
            });
          }
        } else if (meld.han > 0) {
          for (let i = 0; i < count; i++) {
            meldRows.push({
              label: meld.id,
              han: meld.han
            });
          }
        }
      }
    }

    for (const b of win.bonuses) {
      if (b.kind === "san" || b.kind === "ipeko") continue;
      if (b.kind === "dora") {
        bonusRows.push({
          label: `DORA ×${b.doraCount || b.han}`,
          han: b.han
        });
      } else {
        bonusRows.push({
          label: b.label || b.romaji || "",
          han: b.han
        });
      }
    }

    return { meldRows, bonusRows };
  }

  function createResultTextRow(labelText, rightText, isGold = false) {
    const row = document.createElement("div");
    row.className = "result-row";

    const left = document.createElement("div");
    left.className = "result-row-left";
    const strong = document.createElement("strong");
    strong.className = "result-yaku-name";
    if (isGold) strong.style.color = "var(--gold)";
    strong.textContent = labelText;
    left.appendChild(strong);

    const right = document.createElement("div");
    right.className = "result-row-right";
    right.textContent = rightText;

    row.appendChild(left);
    row.appendChild(right);
    return row;
  }

  function createScoreRow(labelText, valText, isTotal = false) {
    const row = document.createElement("div");
    row.className = isTotal ? "score-row total-row" : "score-row";

    const lbl = document.createElement("span");
    lbl.className = "score-row-label";
    lbl.textContent = labelText;

    const val = document.createElement("span");
    val.className = "score-row-val";
    val.textContent = valText;

    row.append(lbl, val);
    return row;
  }

  async function showRoundClearModal(resultData, runId) {
    if (state.runId !== runId) return;
    const { win, remainingWall, nextTotal, nextMaxWall, winScore, overheal } = resultData;

    state.phase = "roundClear";
    renderHUD();

    dom.roundClearCard.classList.toggle("osechinko-clear", Boolean(win.hasOsechinko));
    if (dom.clearRoundLabel) {
      dom.clearRoundLabel.textContent = `ROUND ${state.round}`;
    }
    dom.clearHandStrip.innerHTML = "";
    dom.clearMeldList.innerHTML = "";
    dom.clearBonusList.innerHTML = "";

    let totalHandTiles = 0;
    for (const m of win.allMelds) {
      totalHandTiles += m.tiles.length;
    }
    dom.clearHandStrip.style.setProperty("--hand-tile-count", String(Math.max(1, totalHandTiles)));
    for (let mIdx = 0; mIdx < win.allMelds.length; mIdx++) {
      const m = win.allMelds[mIdx];
      for (let i = 0; i < m.tiles.length; i++) {
        const t = m.tiles[i];
        const isRin = Boolean(m.rinshanFlags && m.rinshanFlags[i]);
        const gapCls = (mIdx > 0 && i === 0) ? "meld-gap-left" : "";
        dom.clearHandStrip.appendChild(createTileElement(t, "tile-result-hand", gapCls, state.doraType === t, isRin));
      }
    }

    const yakuElements = [];
    if (win.hasOsechinko) {
      // Exclusive OSECHINKO display: hide all other melds & yaku rows
      dom.clearBonusList.style.display = "none";
      const showcase = document.createElement("div");
      showcase.className = "osechinko-showcase";

      const kicker = document.createElement("div");
      kicker.className = "osechinko-kicker";
      kicker.textContent = "SECRET YAKUMAN";
      showcase.appendChild(kicker);

      const title = document.createElement("div");
      title.className = "osechinko-title";
      title.textContent = "OSECHINKO";
      showcase.appendChild(title);

      const rank = document.createElement("div");
      rank.className = "result-yaku-name";
      rank.style.color = "#7cd4ae";
      rank.textContent = "YAKUMAN";
      showcase.appendChild(rank);

      dom.clearMeldList.appendChild(showcase);
      yakuElements.push(showcase);

      dom.clearTotalHan.textContent = "SECRET YAKUMAN";
    } else {
      const { meldRows, bonusRows } = buildUnifiedYakuRows(win);

      for (const r of meldRows) {
        const rowEl = createResultTextRow(r.label, `${HAN_MARK}${r.han}`);
        dom.clearMeldList.appendChild(rowEl);
        yakuElements.push(rowEl);
      }

      for (const r of bonusRows) {
        const rowEl = createResultTextRow(r.label, `${HAN_MARK}${r.han}`);
        dom.clearBonusList.appendChild(rowEl);
        yakuElements.push(rowEl);
      }

      dom.clearBonusList.style.display = dom.clearBonusList.children.length > 0 ? "" : "none";
      dom.clearTotalHan.textContent = win.rankName ? `${HAN_MARK}${win.totalHan} — ${win.rankName}` : `${HAN_MARK}${win.totalHan}`;
    }

    // Tile recovery single-row box: [side-tile] remainingWall (+recovery over ->) nextTotal (with MAX tag if capped)
    const nextMaxTotal = nextMaxWall + INITIAL_HAND_SIZE;
    const reachedCap = (remainingWall + win.totalWallBonus) >= nextMaxTotal;

    dom.clearWallCalc.innerHTML = "";
    dom.clearWallCalc.appendChild(createSideTileIconSVG("side-tile-icon"));

    const beforeSpan = document.createElement("span");
    beforeSpan.className = "wall-num-before";
    beforeSpan.textContent = String(remainingWall);
    dom.clearWallCalc.appendChild(beforeSpan);

    const arrowWrap = document.createElement("span");
    arrowWrap.className = "wall-arrow-wrap";
    const plusSpan = document.createElement("span");
    plusSpan.className = "wall-plus";
    plusSpan.textContent = `+${win.totalWallBonus}`;
    const arrowSpan = document.createElement("span");
    arrowSpan.className = "wall-arrow";
    arrowSpan.textContent = "\u2192";
    arrowWrap.append(plusSpan, arrowSpan);
    dom.clearWallCalc.appendChild(arrowWrap);

    const afterWrap = document.createElement("span");
    afterWrap.className = "wall-after-wrap";
    if (reachedCap) {
      const maxTag = document.createElement("span");
      maxTag.className = "wall-max-tag";
      maxTag.textContent = "MAX";
      afterWrap.appendChild(maxTag);
    }
    const afterSpan = document.createElement("span");
    afterSpan.className = reachedCap ? "wall-num-after at-cap" : "wall-num-after";
    afterSpan.textContent = String(nextTotal);
    afterWrap.appendChild(afterSpan);
    dom.clearWallCalc.appendChild(afterWrap);

    // Score box placed below tile recovery box (all white, no pt suffix)
    dom.clearScoreBox.innerHTML = "";
    dom.clearScoreBox.appendChild(createScoreRow("SCORE", `+${winScore.toLocaleString()}`));
    if (overheal && overheal.overflowTiles >= 1) {
      dom.clearScoreBox.appendChild(createScoreRow("OVERHEAL BONUS", `+${overheal.overhealPoints.toLocaleString()}`));
    }
    dom.clearScoreBox.appendChild(createScoreRow("TOTAL SCORE", state.totalScore.toLocaleString(), true));

    dom.btnNextRound.textContent = "NEXT";

    const seqBlocks = [...yakuElements, dom.clearRankBox, dom.clearWallCalc, dom.clearScoreBox, dom.btnNextRound];

    if (!state.effectsEnabled) {
      // EFFECTS OFF: display all result blocks immediately without sequential animation or step SEs
      for (const el of seqBlocks) {
        el.classList.remove("seq-hidden");
        el.classList.add("seq-visible");
      }
      dom.btnNextRound.disabled = false;
      dom.roundClearModal.classList.add("open");
    } else {
      // EFFECTS ON: automatic sequential reveal with ascending SEs (+ optional tap-to-skip)
      for (const el of seqBlocks) {
        el.classList.add("seq-hidden");
        el.classList.remove("seq-visible");
      }
      dom.btnNextRound.disabled = true;

      let revealDone = false;
      let skipped = false;

      const revealAllImmediate = () => {
        for (const el of seqBlocks) {
          el.classList.add("seq-visible");
        }
        dom.btnNextRound.disabled = false;
      };

      const onModalSkipClick = (e) => {
        if (state.runId !== runId || state.phase !== "roundClear") {
          dom.roundClearModal.removeEventListener("click", onModalSkipClick, true);
          return;
        }
        if (revealDone) return;
        e.preventDefault();
        e.stopPropagation();
        skipped = true;
        revealDone = true;
        revealAllImmediate();
        dom.roundClearModal.removeEventListener("click", onModalSkipClick, true);
      };
      dom.roundClearModal.addEventListener("click", onModalSkipClick, true);

      dom.roundClearModal.classList.add("open");

      // 1) Auto-reveal yaku rows top-to-bottom (~0.24s step)
      for (let i = 0; i < yakuElements.length; i++) {
        if (skipped || state.runId !== runId) break;
        if (!(await waitPausableMs(240, runId))) break;
        if (skipped || state.runId !== runId) break;
        yakuElements[i].classList.add("seq-visible");
        SoundFX.resultStep(i);
      }

      // 2) Reveal Han / Rank box (~0.25s later)
      if (!skipped && state.runId === runId) {
        if (await waitPausableMs(250, runId)) {
          if (!skipped && state.runId === runId) {
            dom.clearRankBox.classList.add("seq-visible");
            SoundFX.resultRank();
          }
        }
      }

      // 3) Reveal Tile Recovery + Score Box + enable NEXT (~0.28s later)
      if (!skipped && state.runId === runId) {
        if (await waitPausableMs(280, runId)) {
          if (!skipped && state.runId === runId) {
            dom.clearWallCalc.classList.add("seq-visible");
            dom.clearScoreBox.classList.add("seq-visible");
            dom.btnNextRound.classList.add("seq-visible");
            dom.btnNextRound.disabled = false;
            SoundFX.resultComplete();
          }
        }
      }

      revealDone = true;
      dom.roundClearModal.removeEventListener("click", onModalSkipClick, true);
      if (state.runId === runId && state.phase === "roundClear") {
        revealAllImmediate();
      } else {
        return;
      }
    }

    if (state.playMode === "auto") {
      if (!(await waitPausableMs(1500, runId))) return;
      if (state.phase === "roundClear" && state.runId === runId) {
        advanceToNextRound(runId);
      }
    }
  }

  function advanceToNextRound(runId = state.runId) {
    if (state.runId !== runId) return;
    dom.roundClearModal.classList.remove("open");
    state.round += 1;
    state.maxWallSize = state.pendingNextMaxWall;
    startRound(state.pendingNextWallCount, runId);
  }

  function showGameOverModal() {
    state.phase = "gameOver";
    renderHUD();
    SoundFX.onGameOver();
    dom.overTotalScore.textContent = state.totalScore.toLocaleString();
    dom.overClearedRounds.textContent = String(state.clearedRounds);
    dom.gameOverModal.classList.add("open");
  }

  async function handleDiscard(tileUid, runId = state.runId) {
    if (state.runId !== runId || state.phase !== "player") return;
    const idx = state.hand.findIndex((t) => t && t.uid === tileUid);
    if (idx === -1) return;

    const discarded = state.hand[idx];
    state.preserveDrawnGap = state.lastDrawnUid !== null;
    state.hand[idx] = null;
    state.discards.push(discarded);
    state.isRinshan = false;
    state.popupDismissed = false;
    state.phase = "animating";
    SoundFX.discard();

    renderAll(null);
    if (!(await waitPausableMs(280, runId))) return;

    state.hand = sortHand(state.hand.filter(Boolean));
    state.preserveDrawnGap = false;

    if (state.wall.length === 0) {
      state.lastDrawnUid = null;
      state.actions = { winEval: null, kanActions: [] };
      renderAll(null);
      if (!(await waitPausableMs(1000, runId))) return;
      showGameOverModal();
      return;
    }

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;
    renderAll(drawn.uid);
    if (!(await waitPausableMs(230, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);

    if (state.playMode === "auto") {
      scheduleAutoStep(runId);
    }
  }

  /**
   * Auto-mode step runner: evaluates Tsumo -> Kan -> CPU Discard with human-watchable delays & pause support.
   */
  async function scheduleAutoStep(runId) {
    if (state.runId !== runId || state.playMode !== "auto" || state.phase !== "player") return;

    if (!(await waitPausableMs(580, runId))) return;
    if (state.runId !== runId || state.playMode !== "auto" || state.phase !== "player") return;

    if (state.actions.winEval !== null) {
      await handleTsumo(runId);
      return;
    }

    if (state.actions.kanActions.length > 0) {
      const chosenKan = chooseKanAction(state.hand, state.melds, state.actions.kanActions);
      if (chosenKan) {
        await runKanAction(chosenKan, runId);
        return;
      }
    }

    const discardUid = chooseDiscardUid(state.hand, state.melds, state.doraType, state.wall.length);
    if (discardUid !== null) {
      await handleDiscard(discardUid, runId);
    }
  }

  function openMenu(fromTitle = false) {
    const isTitleMode = Boolean(fromTitle) || state.phase === "title";
    state.paused = !isTitleMode;
    state.pendingConfirmAction = null;
    dom.menuConfirmBox.classList.remove("open");
    dom.menuCard.classList.toggle("title-settings", isTitleMode);
    dom.menuModalTitle.textContent = isTitleMode ? "SETTING" : "MENU";
    dom.btnMenuClose.textContent = "CLOSE";
    renderAudioMenuUI();
    dom.menuModal.classList.add("open");
    renderActionPopup();
    syncBoard(null);
  }

  function closeMenu() {
    state.paused = false;
    state.pendingConfirmAction = null;
    dom.menuConfirmBox.classList.remove("open");
    dom.menuModal.classList.remove("open");
    renderActionPopup();
    syncBoard(null);
  }

  function askMenuConfirm(actionKey, message) {
    state.pendingConfirmAction = actionKey;
    dom.menuConfirmText.textContent = message;
    dom.menuConfirmBox.classList.add("open");
  }

  function bindEvents() {
    const ensureAudioOnGesture = () => {
      if (!SoundFX.isAudioActive()) {
        SoundFX.unlock();
      }
    };
    window.addEventListener("pointerdown", ensureAudioOnGesture, { passive: true });
    window.addEventListener("keydown", ensureAudioOnGesture, { passive: true });

    // Seamless title buttons
    dom.btnStartManual.addEventListener("click", () => {
      SoundFX.unlock();
      startNewGame("manual");
    });
    dom.btnStartAuto.addEventListener("click", () => {
      SoundFX.unlock();
      startNewGame("auto");
    });
    dom.btnTitleSetting.addEventListener("click", () => {
      SoundFX.unlock();
      openMenu(true);
    });

    // Auto speed toggle
    dom.btnAutoSpeed.addEventListener("click", () => {
      state.autoSpeed = state.autoSpeed === 1 ? 2 : 1;
      renderHUD();
    });

    // Manual action buttons
    dom.btnTsumo.addEventListener("click", () => {
      if (state.playMode !== "manual" || state.paused) return;
      handleTsumo(state.runId);
    });

    dom.btnKan.addEventListener("click", () => {
      if (state.playMode !== "manual" || state.paused || state.phase !== "player" || state.actions.kanActions.length === 0) return;
      const oseAction = state.actions.kanActions.find((act) => act && act.meld && act.meld.id === "OSECHINKO");
      const immediate = oseAction || (state.actions.kanActions.length === 1 ? state.actions.kanActions[0] : null);
      if (immediate) {
        runKanAction(immediate, state.runId);
      } else {
        openKanChoicePicker();
      }
    });

    dom.btnChoiceCancel.addEventListener("click", () => {
      if (state.phase !== "choosing") return;
      state.phase = "player";
      dom.choiceBanner.classList.remove("open");
      renderAll(null);
    });

    dom.btnNextRound.addEventListener("click", () => {
      if (state.playMode === "auto") return;
      advanceToNextRound(state.runId);
    });

    dom.btnRetry.addEventListener("click", () => startNewGame(state.playMode));
    dom.btnOverTitle.addEventListener("click", () => returnToTitle());

    // Menu / Setting modal
    dom.btnMenu.addEventListener("click", () => openMenu(false));
    dom.btnMenuClose.addEventListener("click", closeMenu);
    dom.menuModal.addEventListener("click", (e) => {
      if (e.target === dom.menuModal) closeMenu();
    });

    const channelBindings = [
      ["master", dom.btnMuteMaster, dom.sliderMaster],
      ["se", dom.btnMuteSe, dom.sliderSe],
      ["bgm", dom.btnMuteBgm, dom.sliderBgm]
    ];
    for (const [key, muteBtn, slider] of channelBindings) {
      muteBtn.addEventListener("click", () => {
        SoundFX.setChannelMuted(key, !SoundFX.channels[key].muted);
        renderAudioMenuUI();
      });
      slider.addEventListener("input", (e) => {
        SoundFX.setChannelVolume(key, Number(e.target.value) / 100);
      });
    }

    dom.btnToggleEffects.addEventListener("click", () => {
      state.effectsEnabled = !state.effectsEnabled;
      saveEffectsSetting(state.effectsEnabled);
      renderAudioMenuUI();
    });

    dom.btnMenuRestart.addEventListener("click", () => {
      askMenuConfirm("restart", "Restart from ROUND 0?");
    });

    dom.btnMenuTitle.addEventListener("click", () => {
      askMenuConfirm("title", "Return to Title Screen?");
    });

    dom.btnMenuConfirmNo.addEventListener("click", () => {
      state.pendingConfirmAction = null;
      dom.menuConfirmBox.classList.remove("open");
    });

    dom.btnMenuConfirmYes.addEventListener("click", () => {
      const act = state.pendingConfirmAction;
      state.pendingConfirmAction = null;
      dom.menuConfirmBox.classList.remove("open");
      if (act === "restart") {
        startNewGame(state.playMode);
      } else if (act === "title") {
        returnToTitle();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && dom.menuModal.classList.contains("open")) {
        closeMenu();
      }
    });
  }

  async function boot() {
    renderAudioMenuUI();
    bindEvents();

    const callbacks = {
      onDiscard: (uid) => {
        if (state.playMode === "manual" && !state.paused) {
          handleDiscard(uid, state.runId);
        }
      }
    };

    try {
      renderer = new TableRenderer3D();
      await renderer.init(dom.stageViewport, callbacks);
    } catch (_) {
      renderer = new TableRendererLite();
      await renderer.init(dom.stageViewport, callbacks);
    }

    renderAll(null);
  }

  boot();
})(window.NkoMahjong = window.NkoMahjong || {});
