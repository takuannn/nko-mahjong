((NS) => {
  "use strict";

  const {
    INITIAL_WALL_SIZE,
    BASE_MAX_WALL_SIZE,
    SECRET_START_ROUND,
    createTile,
    sortHand,
    createRoundDeck,
    rollNkoDiceType,
    computeNextMaxWall,
    computeNextWallCount,
    computeOverhealBonus,
    consumeTilesByType,
    getAvailableKans,
    getAvailableKakans,
    findWinEvaluationWithShapeCheck,
    isHandTenpai,
    getWaitingTileTypesAfterDiscard,
    registerGlobalLogicDebug
  } = NS.Logic;

  const { chooseKanAction, chooseDiscardUid } = NS.CpuAI;

  const {
    injectTileSvgDefs,
    createTileElement,
    createSanLabelElement,
    createIsshokuLabelElement
  } = NS.TileAssets;

  const { AudioEngine, AUDIO_FILES } = NS.Audio;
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

  const state = {
    round: 0,
    clearedRounds: 0,
    totalScore: 0,
    bestRoundScore: 0,
    maxWallSize: BASE_MAX_WALL_SIZE,
    roundStartWallCount: INITIAL_WALL_SIZE,
    doraType: null,
    hand: [],
    wall: [],
    discards: [],
    melds: [],
    lastDrawnUid: null,
    preserveDrawnGap: false,
    previewTileUid: null,
    isRinshan: false,
    phase: "title", // 'title' | 'player' | 'animating' | 'choosing' | 'roundClear' | 'gameOver'
    playMode: "manual", // 'manual' | 'auto'
    autoSpeed: 1,       // 1 | 2
    paused: false,
    runId: 0,           // Monotonic generation token to abort stale async flows on restart/title return
    isTenpai: false,
    popupDismissed: false,
    pendingConfirmAction: null,
    actions: {
      winEval: null,
      kanActions: []
    },
    pendingNextWallCount: INITIAL_WALL_SIZE,
    pendingNextMaxWall: BASE_MAX_WALL_SIZE
  };

  registerGlobalLogicDebug({ AUDIO_FILES, state });

  const dom = {
    appShell: document.getElementById("appShell"),
    stageViewport: document.getElementById("stageViewport"),
    pinchOverlay: document.getElementById("pinchOverlay"),
    finalPhaseAura: document.getElementById("finalPhaseAura"),
    finalPhaseBanner: document.getElementById("finalPhaseBanner"),
    hudRound: document.getElementById("hudRound"),
    hudScore: document.getElementById("hudScore"),
    hudWall: document.getElementById("hudWall"),
    wallCard: document.getElementById("wallCard"),
    wallMeterFill: document.getElementById("wallMeterFill"),
    hudDoraSlot: document.getElementById("hudDoraSlot"),
    tenpaiIndicator: document.getElementById("tenpaiIndicator"),
    autoControls: document.getElementById("autoControls"),
    btnAutoSpeed: document.getElementById("btnAutoSpeed"),
    btnMenu: document.getElementById("btnMenu"),
    waitPreview: document.getElementById("waitPreview"),
    waitTiles: document.getElementById("waitTiles"),
    actionPopup: document.getElementById("actionPopup"),
    btnTsumo: document.getElementById("btnTsumo"),
    btnKan: document.getElementById("btnKan"),
    btnSkipPopup: document.getElementById("btnSkipPopup"),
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
    diceSubtitle: document.getElementById("diceSubtitle"),
    diceCube: document.getElementById("diceCube"),
    cutinOverlay: document.getElementById("cutinOverlay"),
    cutinRomaji: document.getElementById("cutinRomaji"),
    roundClearModal: document.getElementById("roundClearModal"),
    roundClearCard: document.querySelector("#roundClearModal .modal-card"),
    clearMeldList: document.getElementById("clearMeldList"),
    clearBonusList: document.getElementById("clearBonusList"),
    clearTotalHan: document.getElementById("clearTotalHan"),
    clearPoints: document.getElementById("clearPoints"),
    clearTotalScore: document.getElementById("clearTotalScore"),
    clearWallCalc: document.getElementById("clearWallCalc"),
    btnNextRound: document.getElementById("btnNextRound"),
    gameOverModal: document.getElementById("gameOverModal"),
    overTotalScore: document.getElementById("overTotalScore"),
    overClearedRounds: document.getElementById("overClearedRounds"),
    overBestRound: document.getElementById("overBestRound"),
    btnRetry: document.getElementById("btnRetry"),
    btnOverTitle: document.getElementById("btnOverTitle"),
    menuModal: document.getElementById("menuModal"),
    menuCard: document.getElementById("menuCard"),
    menuModalTitle: document.getElementById("menuModalTitle"),
    btnMenuClose: document.getElementById("btnMenuClose"),
    btnMenuSound: document.getElementById("btnMenuSound"),
    menuBgmSlider: document.getElementById("menuBgmSlider"),
    menuSeSlider: document.getElementById("menuSeSlider"),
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
    dom.btnMenuSound.textContent = SoundFX.soundEnabled ? "音ON" : "ミュート";
    dom.menuBgmSlider.value = String(Math.round(SoundFX.bgmVolume * 100));
    dom.menuSeSlider.value = String(Math.round(SoundFX.seVolume * 100));
  }

  function renderHUD() {
    dom.hudRound.textContent = `${state.round}本場`;
    dom.hudScore.textContent = `${state.totalScore.toLocaleString()}点`;

    const isFinalPhase = state.round >= SECRET_START_ROUND && state.phase !== "title";
    dom.appShell.classList.toggle("is-title", state.phase === "title");
    dom.appShell.classList.toggle("final-phase", isFinalPhase);
    SoundFX.setFinalPhase(isFinalPhase);

    const w = state.wall.length;
    const currentMaxWall = state.maxWallSize;
    dom.hudWall.textContent = `${w} / ${currentMaxWall}`;
    dom.wallMeterFill.style.width = `${Math.max(0, Math.min(100, (w / Math.max(1, currentMaxWall)) * 100))}%`;

    dom.wallCard.classList.remove("warn", "critical");
    dom.pinchOverlay.classList.remove("pinch-low", "pinch-last");

    if (state.phase !== "title" && state.phase !== "roundClear" && state.phase !== "gameOver") {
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

    const showTenpai = state.isTenpai && (state.phase === "player" || state.phase === "choosing");
    dom.tenpaiIndicator.classList.toggle("active", showTenpai);

    dom.autoControls.classList.toggle("active", state.playMode === "auto" && state.phase !== "title");
    dom.btnAutoSpeed.textContent = `${state.autoSpeed}x`;
  }

  function renderWaitPreview(uid) {
    state.previewTileUid = uid === undefined ? null : uid;
    if (
      state.previewTileUid === null ||
      state.phase !== "player" ||
      state.playMode !== "manual" ||
      state.paused
    ) {
      dom.waitPreview.classList.remove("open");
      dom.waitTiles.innerHTML = "";
      return;
    }

    const waits = getWaitingTileTypesAfterDiscard(
      state.hand,
      state.previewTileUid,
      state.melds,
      state.wall.length,
      state.doraType
    );

    if (waits.length === 0) {
      dom.waitPreview.classList.remove("open");
      dom.waitTiles.innerHTML = "";
      return;
    }

    dom.waitTiles.innerHTML = "";
    for (const t of waits) {
      dom.waitTiles.appendChild(createTileElement(t, "tile-xs", "", state.doraType === t, false));
    }
    dom.waitPreview.classList.add("open");
  }

  function renderActionPopup() {
    const canManualAct = state.phase === "player" && state.playMode === "manual" && !state.paused;
    const canTsumo = canManualAct && state.actions.winEval !== null;
    const canKan = canManualAct && state.actions.kanActions.length > 0;

    if (!canManualAct || state.popupDismissed || (!canTsumo && !canKan)) {
      dom.actionPopup.classList.remove("open");
      dom.btnTsumo.style.display = "none";
      dom.btnKan.style.display = "none";
      return;
    }

    dom.btnTsumo.style.display = canTsumo ? "inline-flex" : "none";
    dom.btnTsumo.disabled = !canTsumo;
    dom.btnKan.style.display = canKan ? "inline-flex" : "none";
    dom.btnKan.disabled = !canKan;
    dom.actionPopup.classList.add("open");
  }

  function syncBoard(animateDrawUid = null) {
    if (!renderer) return;
    const manualInteractive = state.phase === "player" && state.playMode === "manual" && !state.paused;
    renderer.syncState({
      hand: state.hand,
      discards: state.discards,
      melds: state.melds,
      wallCount: state.wall.length,
      roundStartWallCount: state.roundStartWallCount,
      lastDrawnUid: state.lastDrawnUid,
      preserveDrawnGap: state.preserveDrawnGap,
      animateDrawUid,
      doraType: state.doraType,
      interactive: manualInteractive
    });
  }

  function renderAll(animateDrawUid = null) {
    renderHUD();
    renderWaitPreview(null);
    renderActionPopup();
    syncBoard(animateDrawUid);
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
    state.actions.kanActions = [...kans, ...kakans];

    state.isTenpai = isHandTenpai(
      cleanHand,
      state.melds,
      state.wall.length,
      state.doraType,
      state.isRinshan
    );
  }

  function playFinalPhaseBanner(runId) {
    return new Promise((resolve) => {
      if (state.runId !== runId) {
        resolve();
        return;
      }
      dom.finalPhaseBanner.classList.remove("active");
      void dom.finalPhaseBanner.offsetWidth;
      dom.finalPhaseBanner.classList.add("active");
      window.setTimeout(() => {
        dom.finalPhaseBanner.classList.remove("active");
        resolve();
      }, 1900);
    });
  }

  function playNkoDice(mode = "DORA", predeterminedType = null, runId = state.runId) {
    const resultType = predeterminedType || rollNkoDiceType();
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
        dom.diceBannerTitle.textContent = "嶺上補充ダイス";
        dom.diceSubtitle.textContent = "カンによる補充牌を抽選";
      } else {
        dom.diceOverlay.classList.add("mode-dora");
        dom.diceBannerTitle.textContent = "ドラ抽選ダイス";
        dom.diceSubtitle.textContent = "今局のドラ牌を抽選";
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
          if (state.runId === runId) SoundFX.diceLand();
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
        SoundFX.diceLand();
      }, landMs);

      doneTimer = window.setTimeout(() => {
        finish(false);
      }, doneMs);
    });
  }

  function playCutIn(romajiText, audioKey, variant = "kan", runId = state.runId) {
    return new Promise((resolve) => {
      if (state.runId !== runId) {
        resolve();
        return;
      }
      dom.cutinRomaji.textContent = romajiText;

      dom.cutinOverlay.classList.remove("active", "secret", "yakuman");
      void dom.cutinOverlay.offsetWidth;

      if (variant === "secret") dom.cutinOverlay.classList.add("secret");
      if (variant === "yakuman") dom.cutinOverlay.classList.add("yakuman");
      dom.cutinOverlay.classList.add("active");

      if (renderer) renderer.triggerShake();

      const isHeavy = variant !== "kan";
      SoundFX.playCutinVoice(audioKey, romajiText, isHeavy);

      window.setTimeout(() => {
        dom.cutinOverlay.classList.remove("active", "secret", "yakuman");
        resolve();
      }, 1380);
    });
  }

  async function startRound(wallSize, runId = state.runId) {
    if (state.runId !== runId) return;

    state.phase = "animating";
    state.hand = [];
    state.discards = [];
    state.melds = [];
    state.isRinshan = false;
    state.isTenpai = false;
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    state.lastDrawnUid = null;
    state.doraType = null;
    state.roundStartWallCount = wallSize;
    dom.choiceBanner.classList.remove("open");

    const deck = createRoundDeck(wallSize, state.round);
    state.wall = deck.wall;
    state.actions = { winEval: null, kanActions: [] };

    // Stage 0: Show empty table + stacked 3D wall before Dora Dice
    renderAll(null);

    if (state.round === SECRET_START_ROUND) {
      await playFinalPhaseBanner(runId);
      if (state.runId !== runId) return;
    }

    if (!(await waitPausableMs(200, runId))) return;

    // Step 1: Roll NKO DICE to determine Dora FIRST
    const doraResult = await playNkoDice("DORA", null, runId);
    if (state.runId !== runId) return;

    state.doraType = doraResult;
    renderHUD();
    if (!(await waitPausableMs(160, runId))) return;

    // Step 2: Deal initial 8-tile hand (with Dora styling already active), then draw 1st tile from wall
    state.hand = deck.hand;
    renderAll(null);
    if (!(await waitPausableMs(220, runId))) return;

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;
    renderAll(drawn.uid);
    if (!(await waitPausableMs(240, runId))) return;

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
    dom.cutinOverlay.classList.remove("active", "secret", "yakuman");
    dom.finalPhaseBanner.classList.remove("active");

    startRound(INITIAL_WALL_SIZE, myRunId);
  }

  function returnToTitle() {
    state.runId += 1;
    state.paused = false;
    state.phase = "title";
    state.isTenpai = false;
    state.hand = [];
    state.discards = [];
    state.melds = [];
    state.doraType = null;
    state.lastDrawnUid = null;
    state.preserveDrawnGap = false;
    state.round = 0;
    state.wall = [];
    state.maxWallSize = BASE_MAX_WALL_SIZE;
    state.roundStartWallCount = INITIAL_WALL_SIZE;

    dom.menuConfirmBox.classList.remove("open");
    dom.menuModal.classList.remove("open");
    dom.roundClearModal.classList.remove("open");
    dom.gameOverModal.classList.remove("open");
    dom.choiceBanner.classList.remove("open");
    dom.actionPopup.classList.remove("open");
    dom.waitPreview.classList.remove("open");
    dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
    dom.cutinOverlay.classList.remove("active", "secret", "yakuman");
    dom.finalPhaseBanner.classList.remove("active");
    dom.titleScreen.classList.add("open");

    renderAll(null);
  }

  async function executeKan(kanDef, runId = state.runId) {
    if (state.runId !== runId) return;
    dom.choiceBanner.classList.remove("open");
    state.phase = "animating";
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    state.lastDrawnUid = null; // Clear pre-Kan drawn UID so sorted tiles never trigger index-0 gap offset

    const consumed = consumeTilesByType(state.hand.filter(Boolean), kanDef.tiles);
    if (!consumed) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = sortHand(consumed.remaining);
    state.melds.push({ ...kanDef, rinshanFlags: consumed.rinshanFlags });
    renderAll(null);

    await playCutIn(kanDef.romaji, kanDef.id.toLowerCase(), "kan", runId);
    if (state.runId !== runId) return;

    const bonusType = await playNkoDice("RINSHAN", null, runId);
    if (state.runId !== runId) return;

    const bonusTile = createTile(bonusType, true);
    state.hand.push(bonusTile);
    state.lastDrawnUid = bonusTile.uid;
    state.isRinshan = true;
    renderAll(bonusTile.uid);
    if (!(await waitPausableMs(230, runId))) return;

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
    const consumed = consumeTilesByType(state.hand.filter(Boolean), [reqTile]);
    if (!consumed) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = sortHand(consumed.remaining);

    const prevFlags = Array.isArray(kakanOption.fromMeld.rinshanFlags)
      ? kakanOption.fromMeld.rinshanFlags.slice()
      : new Array(kakanOption.fromMeld.tiles.length).fill(false);
    const reqFlag = Boolean(consumed.rinshanFlags[0]);
    const insertIdx = kakanOption.toMeld.id === "OSECHINKO" ? 1 : 0;
    const nextFlags = prevFlags.slice();
    nextFlags.splice(insertIdx, 0, reqFlag);

    state.melds[kakanOption.targetMeldIndex] = { ...kakanOption.toMeld, rinshanFlags: nextFlags };
    renderAll(null);

    const variant = kakanOption.toMeld.isSecret ? "secret" : "kan";
    await playCutIn(kakanOption.toMeld.romaji, kakanOption.toMeld.id.toLowerCase(), variant, runId);
    if (state.runId !== runId) return;

    const bonusType = await playNkoDice("RINSHAN", null, runId);
    if (state.runId !== runId) return;

    const bonusTile = createTile(bonusType, true);
    state.hand.push(bonusTile);
    state.lastDrawnUid = bonusTile.uid;
    state.isRinshan = true;
    renderAll(bonusTile.uid);
    if (!(await waitPausableMs(230, runId))) return;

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
    dom.choiceTitle.textContent = "カンする組を選択";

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

      const info = document.createElement("div");
      info.className = "choice-info";
      const suffix = item.kind === "kakan" ? "・5枚強化" : "";
      const hanDisp = meld.isSecretYakuman ? "役満" : `${meld.han}翻`;
      info.textContent = `${hanDisp}${suffix}`;

      btn.appendChild(preview);
      btn.appendChild(info);
      btn.addEventListener("click", () => {
        if (item.kind === "kakan") {
          executeKakan(item, state.runId);
        } else {
          executeKan(item.meld, state.runId);
        }
      });
      dom.choiceList.appendChild(btn);
    }

    dom.actionPopup.classList.remove("open");
    dom.choiceBanner.classList.add("open");
    renderHUD();
    syncBoard(null);
  }

  async function handleTsumo(runId = state.runId) {
    if (state.runId !== runId || state.phase !== "player" || !state.actions.winEval) return;
    const win = state.actions.winEval;
    state.phase = "animating";
    state.popupDismissed = false;
    renderAll(null);

    // Stage 1: "TSUMO!" voice + flip ONLY the rightmost winning tile flat
    SoundFX.playTsumoVoice();
    if (renderer && typeof renderer.playTsumoRevealSingle === "function") {
      await renderer.playTsumoRevealSingle();
      if (state.runId !== runId) return;
    }

    // Stage 2: Crisp tile-hit SE + brief beat (~0.19s)
    SoundFX.tileSlap(1.0);
    if (!(await waitPausableMs(190, runId))) return;

    // Stage 3: Flip all remaining hand tiles + cascade tile slap SEs
    SoundFX.tileSlapAll();
    if (renderer && typeof renderer.playTsumoRevealRest === "function") {
      await renderer.playTsumoRevealRest();
      if (state.runId !== runId) return;
    } else if (renderer && typeof renderer.playTsumoReveal === "function") {
      await renderer.playTsumoReveal();
      if (state.runId !== runId) return;
    }

    if (!(await waitPausableMs(160, runId))) return;

    const remainingWall = state.wall.length;
    const currMaxWall = state.maxWallSize;
    const overheal = computeOverhealBonus(remainingWall, win.totalWallBonus, currMaxWall);
    const earnedPoints = win.totalPoints + overheal.overhealPoints;

    state.totalScore += earnedPoints;
    state.clearedRounds += 1;
    if (earnedPoints > state.bestRoundScore) {
      state.bestRoundScore = earnedPoints;
    }

    const nextMaxWall = computeNextMaxWall(currMaxWall);
    const nextWallCount = computeNextWallCount(remainingWall, win.totalWallBonus, nextMaxWall);
    state.pendingNextMaxWall = nextMaxWall;
    state.pendingNextWallCount = nextWallCount;

    // Stage 4: Cut-ins play strictly AFTER every tile has finished revealing
    let playedCutin = false;
    if (win.hasOsechinko) {
      await playCutIn("OSECHINKO", "osechinko", "secret", runId);
      if (state.runId !== runId) return;
      playedCutin = true;
    }
    if (win.isSan) {
      await playCutIn(win.sanCutinText, win.sanAudioKey, "san", runId);
      if (state.runId !== runId) return;
      playedCutin = true;
    }
    if (win.isKazoeYakuman) {
      await playCutIn("YAKUMAN", "yakuman", "yakuman", runId);
      if (state.runId !== runId) return;
      playedCutin = true;
    }
    if (!playedCutin) {
      SoundFX.tsumo();
    }

    showRoundClearModal(win, remainingWall, nextWallCount, currMaxWall, nextMaxWall, overheal, earnedPoints, runId);
  }

  function buildBonusRowLeftElement(bonus) {
    const wrap = document.createElement("div");
    wrap.className = "result-row-left";

    if (bonus.kind === "san") {
      wrap.appendChild(createSanLabelElement(bonus.tiles, "tile-xs"));
      return wrap;
    }
    if (bonus.kind === "isshoku") {
      wrap.appendChild(createIsshokuLabelElement(bonus.prefixTiles, "tile-xs"));
      return wrap;
    }
    if (bonus.kind === "secret_yakuman") {
      const tilesWrap = document.createElement("span");
      tilesWrap.className = "meld-tiles";
      for (const t of bonus.tiles) {
        tilesWrap.appendChild(createTileElement(t, "tile-xs", "", state.doraType === t));
      }
      wrap.appendChild(tilesWrap);
      const lbl = document.createElement("strong");
      lbl.textContent = "シークレット役満";
      wrap.appendChild(lbl);
      return wrap;
    }

    const lbl = document.createElement("strong");
    lbl.textContent = bonus.label;
    wrap.appendChild(lbl);
    return wrap;
  }

  async function showRoundClearModal(win, remainingWall, nextWallCount, currMaxWall, nextMaxWall, overheal, earnedPoints, runId) {
    if (state.runId !== runId) return;
    state.phase = "roundClear";
    state.isTenpai = false;
    renderHUD();

    dom.roundClearCard.classList.toggle("osechinko-clear", Boolean(win.hasOsechinko));
    dom.clearMeldList.innerHTML = "";
    dom.clearBonusList.innerHTML = "";

    if (win.hasOsechinko) {
      // Exclusive OSECHINKO display: hide all other melds & yaku rows
      dom.clearBonusList.style.display = "none";
      const oseMeld = win.allMelds.find((m) => m.id === "OSECHINKO") || { tiles: ["F", "G", "C", "D", "E"], rinshanFlags: [] };
      const showcase = document.createElement("div");
      showcase.className = "osechinko-showcase";

      const kicker = document.createElement("div");
      kicker.className = "osechinko-kicker";
      kicker.textContent = "シークレット役満 達成";
      showcase.appendChild(kicker);

      const title = document.createElement("div");
      title.className = "osechinko-title";
      title.textContent = "OSECHINKO";
      showcase.appendChild(title);

      const tilesWrap = document.createElement("div");
      tilesWrap.className = "meld-tiles";
      for (let i = 0; i < oseMeld.tiles.length; i++) {
        const t = oseMeld.tiles[i];
        const isRin = Boolean(oseMeld.rinshanFlags && oseMeld.rinshanFlags[i]);
        tilesWrap.appendChild(createTileElement(t, "tile-sm", "", state.doraType === t, isRin));
      }
      showcase.appendChild(tilesWrap);
      dom.clearMeldList.appendChild(showcase);

      dom.clearTotalHan.textContent = "シークレット役満";
    } else {
      dom.clearBonusList.style.display = "";
      for (const m of win.allMelds) {
        const row = document.createElement("div");
        row.className = "result-row";

        const left = document.createElement("div");
        left.className = "result-row-left";
        for (let i = 0; i < m.tiles.length; i++) {
          const t = m.tiles[i];
          const isRin = Boolean(m.rinshanFlags && m.rinshanFlags[i]);
          left.appendChild(createTileElement(t, "tile-xs", "", state.doraType === t, isRin));
        }

        const right = document.createElement("div");
        right.className = "result-row-right";
        right.textContent = m.isSecretYakuman ? "役満" : `${m.han}翻`;

        row.appendChild(left);
        row.appendChild(right);
        dom.clearMeldList.appendChild(row);
      }

      for (const b of win.bonuses) {
        const row = document.createElement("div");
        row.className = "result-row";
        row.appendChild(buildBonusRowLeftElement(b));

        const right = document.createElement("div");
        right.className = "result-row-right";
        right.textContent = b.hanText || `${b.han}翻`;
        row.appendChild(right);

        dom.clearBonusList.appendChild(row);
      }

      if (overheal && overheal.overflowTiles >= 1) {
        const ohRow = document.createElement("div");
        ohRow.className = "result-row";
        const left = document.createElement("div");
        left.className = "result-row-left";
        const strong = document.createElement("strong");
        strong.style.color = "var(--gold)";
        strong.textContent = `オーバーヒールボーナス（超過 ${overheal.overflowTiles}枚）`;
        left.appendChild(strong);
        const right = document.createElement("div");
        right.className = "result-row-right";
        right.textContent = `+${overheal.overhealPoints.toLocaleString()}点`;
        ohRow.appendChild(left);
        ohRow.appendChild(right);
        dom.clearBonusList.appendChild(ohRow);
      }

      dom.clearTotalHan.textContent = `${win.totalHan}翻（${win.rankName}）`;
    }

    dom.clearPoints.textContent = `+${earnedPoints.toLocaleString()}点`;
    dom.clearTotalScore.textContent = `${state.totalScore.toLocaleString()}点`;

    const nextRound = state.round + 1;
    const rawSum = remainingWall + win.totalWallBonus;
    const capNote = rawSum > nextMaxWall ? `（上限${nextMaxWall}枚のため調整）` : "";
    const notes = [];
    if (overheal && overheal.overflowTiles >= 1) {
      notes.push(`※オーバーヒール：現上限 ${currMaxWall}枚 を ${overheal.overflowTiles}枚 超過 → +${overheal.overhealPoints.toLocaleString()}点獲得！`);
    }
    const bonusSourceLabel = win.hasOsechinko ? "シークレット役満" : win.rankName;
    dom.clearWallCalc.innerHTML = `
      次局の山の枚数：残り <strong>${remainingWall}枚</strong> ＋ ${bonusSourceLabel}ボーナス <strong>+${win.totalWallBonus}枚</strong>
      → <strong>${nextWallCount} / ${nextMaxWall}枚</strong> ${capNote}${notes.length ? "<br />" + notes.join("<br />") : ""}
    `;

    dom.btnNextRound.textContent = state.playMode === "auto"
      ? `自動進行中… 次局（${nextRound}本場）`
      : `次の局へ（${nextRound}本場）`;
    dom.roundClearModal.classList.add("open");

    if (state.playMode === "auto") {
      if (!(await waitPausableMs(2000, runId))) return;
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
    state.isTenpai = false;
    renderHUD();
    SoundFX.gameover();
    dom.overTotalScore.textContent = `${state.totalScore.toLocaleString()}点`;
    dom.overClearedRounds.textContent = `${state.clearedRounds}本場`;
    dom.overBestRound.textContent = `${state.bestRoundScore.toLocaleString()}点`;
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
      state.isTenpai = false;
      renderAll(null);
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
        if (chosenKan.kind === "kakan") {
          await executeKakan(chosenKan, runId);
        } else {
          await executeKan(chosenKan.meld, runId);
        }
        return;
      }
    }

    const discardUid = chooseDiscardUid(state.hand, state.melds, state.doraType);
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
    dom.menuModalTitle.textContent = isTitleMode ? "設定" : "メニュー";
    dom.btnMenuClose.textContent = isTitleMode ? "閉じる" : "対局に戻る";
    renderAudioMenuUI();
    dom.menuModal.classList.add("open");
    renderWaitPreview(null);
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
    const unlockOnce = () => {
      SoundFX.unlock();
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    window.addEventListener("keydown", unlockOnce, { passive: true });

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
      if (state.actions.kanActions.length === 1) {
        const item = state.actions.kanActions[0];
        if (item.kind === "kakan") {
          executeKakan(item, state.runId);
        } else {
          executeKan(item.meld, state.runId);
        }
      } else {
        openKanChoicePicker();
      }
    });

    dom.btnSkipPopup.addEventListener("click", () => {
      if (state.phase !== "player" || state.playMode !== "manual") return;
      state.popupDismissed = true;
      renderActionPopup();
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

    dom.btnMenuSound.addEventListener("click", () => {
      SoundFX.setMuted(SoundFX.soundEnabled);
      renderAudioMenuUI();
    });

    dom.menuBgmSlider.addEventListener("input", (e) => {
      SoundFX.setBgmVolume(Number(e.target.value) / 100);
    });

    dom.menuSeSlider.addEventListener("input", (e) => {
      SoundFX.setSeVolume(Number(e.target.value) / 100);
    });

    dom.btnMenuRestart.addEventListener("click", () => {
      askMenuConfirm("restart", "0本場から最初からやり直しますか？");
    });

    dom.btnMenuTitle.addEventListener("click", () => {
      askMenuConfirm("title", "現在の対局を終了してタイトルへ戻りますか？");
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
      },
      onPreviewTile: (uid) => {
        renderWaitPreview(uid);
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
