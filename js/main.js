((NS) => {
  "use strict";

  const {
    BASE_DECK_COUNTS,
    INITIAL_HAND_SIZE,
    INITIAL_WALL_SIZE,
    BASE_MAX_WALL_SIZE,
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

  const {
    TILE_SKINS,
    getSkinConfig,
    setActiveSkin,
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
  const PROGRESS_STORAGE_KEY = "nko_mahjong_progress_v1";
  const SKIN_ORDER = ["normal", "monotone", "gold", "black_gold"];

  const YAKU_CATALOG = [
    { id: "MANKO",          name: "MANKO",          hanText: `${HAN_MARK}0`, isGold: false },
    { id: "CHINKO",         name: "CHINKO",         hanText: `${HAN_MARK}0`, isGold: false },
    { id: "UNKO",           name: "UNKO",           hanText: `${HAN_MARK}1`, isGold: false },
    { id: "UNCHI",          name: "UNCHI",          hanText: `${HAN_MARK}1`, isGold: false },
    { id: "OMANKO",         name: "OMANKO",         hanText: `${HAN_MARK}1`, isGold: false },
    { id: "OCHINKO",        name: "OCHINKO",        hanText: `${HAN_MARK}1`, isGold: false },
    { id: "RYAN-MANKO",     name: "RYAN-MANKO",     hanText: `${HAN_MARK}1`, isGold: false },
    { id: "RYAN-CHINKO",    name: "RYAN-CHINKO",    hanText: `${HAN_MARK}1`, isGold: false },
    { id: "RINSHAN",        name: "RINSHAN",        hanText: `${HAN_MARK}1`, isGold: false },
    { id: "HAITEI",         name: "HAITEI",         hanText: `${HAN_MARK}1`, isGold: false },
    { id: "MANMAN",         name: "MANMAN",         hanText: `${HAN_MARK}2`, isGold: false },
    { id: "CHINCHIN",       name: "CHINCHIN",       hanText: `${HAN_MARK}2`, isGold: false },
    { id: "UN-ITSU",        name: "UN-ITSU",        hanText: `${HAN_MARK}2`, isGold: false },
    { id: "MAN-ITSU",       name: "MAN-ITSU",       hanText: `${HAN_MARK}2`, isGold: false },
    { id: "CHIN-ITSU",      name: "CHIN-ITSU",      hanText: `${HAN_MARK}2`, isGold: false },
    { id: "RYAN-UNKO",      name: "RYAN-UNKO",      hanText: `${HAN_MARK}3`, isGold: false },
    { id: "RYAN-UNCHI",     name: "RYAN-UNCHI",     hanText: `${HAN_MARK}3`, isGold: false },
    { id: "RYAN-OMANKO",    name: "RYAN-OMANKO",    hanText: `${HAN_MARK}3`, isGold: false },
    { id: "RYAN-OCHINKO",   name: "RYAN-OCHINKO",   hanText: `${HAN_MARK}3`, isGold: false },
    { id: "OMANMAN",        name: "OMANMAN",        hanText: `${HAN_MARK}4`, isGold: false },
    { id: "OCHINCHIN",      name: "OCHINCHIN",      hanText: `${HAN_MARK}4`, isGold: false },
    { id: "RYAN-MANMAN",    name: "RYAN-MANMAN",    hanText: `${HAN_MARK}5`, isGold: false },
    { id: "RYAN-CHINCHIN",  name: "RYAN-CHINCHIN",  hanText: `${HAN_MARK}5`, isGold: false },
    { id: "RYAN-OMANMAN",   name: "RYAN-OMANMAN",   hanText: `${HAN_MARK}9`, isGold: false },
    { id: "RYAN-OCHINCHIN", name: "RYAN-OCHINCHIN", hanText: `${HAN_MARK}9`, isGold: false },
    { id: "SAN-UNKO",       name: "SAN-UNKO",       hanText: `${HAN_MARK}10`, isGold: false },
    { id: "SAN-UNCHI",      name: "SAN-UNCHI",      hanText: `${HAN_MARK}10`, isGold: false },
    { id: "SAN-MANKO",      name: "SAN-MANKO",      hanText: `${HAN_MARK}10`, isGold: false },
    { id: "SAN-CHINKO",     name: "SAN-CHINKO",     hanText: `${HAN_MARK}10`, isGold: false },
    { id: "OSECHINKO",      name: "OSECHINKO",      hanText: "YAKUMAN",      isGold: true }
  ];

  const VALID_YAKU_IDS = new Set(YAKU_CATALOG.map((item) => item.id));

  function createDefaultProgress() {
    return {
      bestScore: 0,
      bestRound: 0,
      achievedYaku: [],
      unlockedSkins: ["normal"],
      selectedSkin: "normal"
    };
  }

  function loadProgress() {
    const def = createDefaultProgress();
    try {
      const raw = window.localStorage && window.localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      const bestScore = Number.isFinite(Number(parsed.bestScore)) ? Math.max(0, Math.floor(Number(parsed.bestScore))) : 0;
      const bestRound = Number.isFinite(Number(parsed.bestRound)) ? Math.max(0, Math.floor(Number(parsed.bestRound))) : 0;
      const achievedSet = new Set();
      if (Array.isArray(parsed.achievedYaku)) {
        for (const id of parsed.achievedYaku) {
          if (VALID_YAKU_IDS.has(id)) achievedSet.add(id);
        }
      }
      const skinSet = new Set(["normal"]);
      if (Array.isArray(parsed.unlockedSkins)) {
        for (const sid of parsed.unlockedSkins) {
          if (TILE_SKINS[sid]) skinSet.add(sid);
        }
      }
      const selectedSkin = skinSet.has(parsed.selectedSkin) ? parsed.selectedSkin : "normal";
      return {
        bestScore,
        bestRound,
        achievedYaku: Array.from(achievedSet),
        unlockedSkins: Array.from(skinSet),
        selectedSkin
      };
    } catch (_) {
      return def;
    }
  }

  function saveProgress(nextProgress) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(nextProgress));
      }
    } catch (_) {
      // Ignore storage errors
    }
  }

  let progress = loadProgress();

  function loadFastModeSetting() {
    try {
      const raw = window.localStorage && window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (typeof parsed.fastMode === "boolean") return parsed.fastMode;
      if (typeof parsed.effectsEnabled === "boolean") return !parsed.effectsEnabled;
      return false;
    } catch (_) {
      return false;
    }
  }

  function saveFastModeSetting(enabled) {
    try {
      if (window.localStorage) {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ fastMode: Boolean(enabled) }));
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
    fastMode: loadFastModeSetting(),
    phase: "title", // 'title' | 'player' | 'animating' | 'choosing' | 'roundClear' | 'gameOver'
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

  registerGlobalLogicDebug({ state, recordProgress });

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
    btnMenu: document.getElementById("btnMenu"),
    actionPopup: document.getElementById("actionPopup"),
    btnTsumo: document.getElementById("btnTsumo"),
    btnKan: document.getElementById("btnKan"),
    choiceBanner: document.getElementById("choiceBanner"),
    choiceTitle: document.getElementById("choiceTitle"),
    choiceList: document.getElementById("choiceList"),
    btnChoiceCancel: document.getElementById("btnChoiceCancel"),
    titleScreen: document.getElementById("titleScreen"),
    titleBestScore: document.getElementById("titleBestScore"),
    btnStartManual: document.getElementById("btnStartManual"),
    btnTitleSetting: document.getElementById("btnTitleSetting"),
    btnTitleGallery: document.getElementById("btnTitleGallery"),
    galleryModal: document.getElementById("galleryModal"),
    galleryCard: document.getElementById("galleryCard"),
    btnGalleryClose: document.getElementById("btnGalleryClose"),
    galleryTabBtns: Array.from(document.querySelectorAll("[data-gallery-tab]")),
    galleryYakuProgress: document.getElementById("galleryYakuProgress"),
    galleryPanelTiles: document.getElementById("galleryPanelTiles"),
    galleryPanelYaku: document.getElementById("galleryPanelYaku"),
    galleryYakuGrid: document.getElementById("galleryYakuGrid"),
    galleryPanelSkin: document.getElementById("galleryPanelSkin"),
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
    btnToggleFastMode: document.getElementById("btnToggleFastMode"),
    menuConfirmBox: document.getElementById("menuConfirmBox"),
    menuConfirmTitle: document.getElementById("menuConfirmTitle"),
    menuConfirmText: document.getElementById("menuConfirmText"),
    btnMenuConfirmNo: document.getElementById("btnMenuConfirmNo"),
    btnMenuConfirmYes: document.getElementById("btnMenuConfirmYes"),
    btnMenuRestart: document.getElementById("btnMenuRestart"),
    btnMenuTitle: document.getElementById("btnMenuTitle"),
    btnMenuGallery: document.getElementById("btnMenuGallery"),
    btnMenuResetData: document.getElementById("btnMenuResetData"),
    resetConfirmModal: document.getElementById("resetConfirmModal"),
    btnResetCancel: document.getElementById("btnResetCancel"),
    btnResetConfirm: document.getElementById("btnResetConfirm"),
    skinUnlockToast: document.getElementById("skinUnlockToast")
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
    const step = 20;
    while (elapsed < ms) {
      if (state.runId !== runId) return false;
      await waitMs(step);
      if (state.runId !== runId) return false;
      if (!state.paused) {
        elapsed += step;
      }
    }
    return true;
  }

  function applyFastModeToRenderer() {
    if (renderer && typeof renderer.setFastMode === "function") {
      renderer.setFastMode(state.fastMode);
    }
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
    if (dom.btnToggleFastMode) {
      dom.btnToggleFastMode.textContent = state.fastMode ? "ON" : "OFF";
      dom.btnToggleFastMode.classList.toggle("off", !state.fastMode);
    }
  }

  function renderTitleBestScore() {
    if (dom.titleBestScore) {
      dom.titleBestScore.textContent = `BEST SCORE ${progress.bestScore.toLocaleString()}`;
    }
  }

  const SKIN_UNLOCK_TOAST_LABELS = {
    monotone: "SKIN UNLOCKED: MONOTONE",
    gold: "SKIN UNLOCKED: GOLD",
    black_gold: "SKIN UNLOCKED: BLACK GOLD"
  };

  const skinToastQueue = [];
  let skinToastActive = false;
  let skinToastHideTimer = null;
  let skinToastNextTimer = null;

  function drainSkinToastQueue() {
    if (skinToastActive || skinToastQueue.length === 0 || !dom.skinUnlockToast) return;
    skinToastActive = true;
    const entry = skinToastQueue.shift();
    const holdMs = Math.max(800, Number(entry && entry.durationMs) || 2800);
    dom.skinUnlockToast.textContent = entry ? entry.text : "";
    dom.skinUnlockToast.classList.remove("visible");
    void dom.skinUnlockToast.offsetWidth;
    dom.skinUnlockToast.classList.add("visible");

    if (skinToastHideTimer) window.clearTimeout(skinToastHideTimer);
    if (skinToastNextTimer) window.clearTimeout(skinToastNextTimer);

    skinToastHideTimer = window.setTimeout(() => {
      skinToastHideTimer = null;
      if (dom.skinUnlockToast) {
        dom.skinUnlockToast.classList.remove("visible");
      }
    }, holdMs);

    skinToastNextTimer = window.setTimeout(() => {
      skinToastNextTimer = null;
      skinToastActive = false;
      drainSkinToastQueue();
    }, holdMs + 320);
  }

  function enqueueToast(text, durationMs = 2800) {
    if (!text) return;
    skinToastQueue.push({ text: String(text), durationMs });
    drainSkinToastQueue();
  }

  function enqueueSkinUnlockToast(skinId) {
    const label = SKIN_UNLOCK_TOAST_LABELS[skinId];
    if (!label) return;
    enqueueToast(label, 2800);
  }

  function recordProgress({ score = 0, round = 0, win = null } = {}) {
    let changed = false;
    const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
    const cleanRound = Math.max(0, Math.floor(Number(round) || 0));
    if (cleanScore > progress.bestScore) {
      progress.bestScore = cleanScore;
      changed = true;
    }
    if (cleanRound > progress.bestRound) {
      progress.bestRound = cleanRound;
      changed = true;
    }

    const skinSet = new Set(progress.unlockedSkins);
    const newlyUnlockedSkins = [];
    if (cleanRound >= 20 && !skinSet.has("monotone")) {
      skinSet.add("monotone");
      newlyUnlockedSkins.push("monotone");
      changed = true;
    }

    progress.achievedYaku = progress.achievedYaku.filter((id) => VALID_YAKU_IDS.has(id));

    if (win) {
      const yakuSet = new Set(progress.achievedYaku);
      const addYaku = (id) => {
        if (VALID_YAKU_IDS.has(id) && !yakuSet.has(id)) {
          yakuSet.add(id);
          changed = true;
        }
      };

      if (Array.isArray(win.allMelds)) {
        for (const m of win.allMelds) {
          if (m && m.id) addYaku(m.id);
        }
      }
      if (Array.isArray(win.bonuses)) {
        for (const b of win.bonuses) {
          if (!b) continue;
          if (b.kind === "ipeko" && b.twinId) addYaku(`RYAN-${b.twinId}`);
          else if (b.kind === "isshoku" && b.label) addYaku(b.label);
          else if (b.kind === "san" && b.sanBase) addYaku(`SAN-${b.sanBase}`);
          else if (b.kind === "rinshan") addYaku("RINSHAN");
          else if (b.kind === "haitei") addYaku("HAITEI");
        }
      }

      progress.achievedYaku = Array.from(yakuSet);
      if (win.hasOsechinko && !skinSet.has("gold")) {
        skinSet.add("gold");
        newlyUnlockedSkins.push("gold");
        changed = true;
      }
      if (progress.achievedYaku.length >= YAKU_CATALOG.length && !skinSet.has("black_gold")) {
        skinSet.add("black_gold");
        newlyUnlockedSkins.push("black_gold");
        changed = true;
      }
    }

    progress.unlockedSkins = Array.from(skinSet);
    if (changed) {
      saveProgress(progress);
      renderTitleBestScore();
    }
    for (const skinId of newlyUnlockedSkins) {
      enqueueSkinUnlockToast(skinId);
    }
  }

  function renderHUD() {
    dom.hudRound.textContent = `ROUND ${state.round}`;
    dom.hudScore.textContent = state.totalScore.toLocaleString();

    const isFinalPhase = state.round >= 20 && state.phase !== "title";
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
  }

  function renderActionPopup() {
    const canManualAct = state.phase === "player" && !state.paused;
    const canTsumo = canManualAct && state.actions.winEval !== null;
    const canKan = canManualAct && state.actions.kanActions.length > 0;

    if (!canManualAct || (!canTsumo && !canKan)) {
      dom.actionPopup.classList.remove("open");
      dom.btnTsumo.style.display = "none";
      dom.btnKan.style.display = "none";
      dom.btnKan.textContent = "KAN";
      dom.btnKan.classList.remove("secret-kan");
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
    const manualInteractive = state.phase === "player" && !state.paused;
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
    const fast = Boolean(state.fastMode);
    dom.roundSplashText.textContent = `ROUND ${roundNum}`;

    if (dom.roundSplashTiles) {
      dom.roundSplashTiles.innerHTML = "";
      dom.roundSplashTiles.appendChild(createSideTileIconSVG("side-tile-icon"));
      const countSpan = document.createElement("span");
      countSpan.textContent = `× ${startTotalTiles}`;
      dom.roundSplashTiles.appendChild(countSpan);
    }

    dom.roundSplash.classList.remove("active", "high-round", "fast-mode");
    if (isHigh) {
      dom.roundSplash.classList.add("high-round");
      SoundFX.roundBell();
    }
    if (fast) {
      dom.roundSplash.classList.add("fast-mode");
    }
    void dom.roundSplash.offsetWidth;
    dom.roundSplash.classList.add("active");

    const splashMs = fast ? (isHigh ? 370 : 350) : (isHigh ? 1120 : 900);
    const ok = await waitPausableMs(splashMs, runId);
    dom.roundSplash.classList.remove("active", "high-round", "fast-mode");
    return ok;
  }

  function playNkoDice(mode = "DORA", predeterminedType = null, runId = state.runId) {
    const resultType = predeterminedType || rollNkoDiceType();
    const target = DICE_TARGET_ROTATIONS[resultType];
    const isRinshan = mode === "RINSHAN";
    const fast = Boolean(state.fastMode);
    const rollMs = fast ? (isRinshan ? 220 : 240) : (isRinshan ? 560 : 580);
    const landMs = fast ? (isRinshan ? 220 : 240) : (isRinshan ? 560 : 580);
    const doneMs = fast ? (isRinshan ? 380 : 420) : (isRinshan ? 920 : 1020);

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
      SoundFX.diceRoll(fast);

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

  function playCutIn(romajiText, variant = "kan", runId = state.runId, options = {}) {
    return new Promise((resolve) => {
      if (state.runId !== runId) {
        resolve();
        return;
      }
      dom.cutinRomaji.textContent = romajiText;

      dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "cutin-yakuman-gold", "cutin-fast", "tsumo-fast");
      void dom.cutinOverlay.offsetWidth;

      const isTsumoFast = variant === "tsumo";
      const isSecret = variant === "secret";
      // Keep OSECHINKO (secret) full-speed even in Fast Mode; shorten all standard cut-ins
      const useFast = Boolean(state.fastMode) && !isSecret;

      if (isTsumoFast) dom.cutinOverlay.classList.add("tsumo-fast");
      if (useFast) dom.cutinOverlay.classList.add("cutin-fast");
      if (isSecret) dom.cutinOverlay.classList.add("secret");
      if (variant === "yakuman") dom.cutinOverlay.classList.add("yakuman");
      if (options && options.isYakumanGold) dom.cutinOverlay.classList.add("cutin-yakuman-gold");
      dom.cutinOverlay.classList.add("active");

      const shakeDur = useFast ? 0.18 : 0.36;
      if (renderer) renderer.triggerShake(variant === "kan" ? 0.72 : 1.0, shakeDur);

      if (!isTsumoFast) {
        SoundFX.playCutinSe(variant, romajiText);
      }

      let settled = false;
      let timerId = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) window.clearTimeout(timerId);
        if (isSecret) dom.cutinOverlay.removeEventListener("click", finish);
        dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "cutin-yakuman-gold", "cutin-fast", "tsumo-fast");
        resolve();
      };

      if (isSecret) {
        dom.cutinOverlay.addEventListener("click", finish);
      }

      const durationMs = useFast ? (isTsumoFast ? 360 : 420) : (isTsumoFast ? 940 : 1320);
      timerId = window.setTimeout(finish, durationMs);
    });
  }

  async function playOsechinkoIntro(runId = state.runId, rinshanFlags = null) {
    if (state.runId !== runId || !dom.osechinkoIntroOverlay || !dom.osechinkoIntroStage) return;

    const flags = Array.isArray(rinshanFlags) ? rinshanFlags : [];
    let skipped = false;
    const onSkip = () => {
      skipped = true;
    };
    const waitIntroStep = async (ms) => {
      let elapsed = 0;
      const step = 20;
      while (elapsed < ms) {
        if (skipped || state.runId !== runId) return false;
        await waitMs(step);
        if (skipped || state.runId !== runId) return false;
        if (!state.paused) elapsed += step;
      }
      return true;
    };

    const cleanup = () => {
      dom.osechinkoIntroOverlay.removeEventListener("click", onSkip);
      dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
      dom.osechinkoIntroStage.innerHTML = "";
    };

    dom.osechinkoIntroStage.innerHTML = "";
    const flash = document.createElement("div");
    flash.className = "osechinko-intro-flash";

    const row = document.createElement("div");
    row.className = "osechinko-intro-row";
    row.appendChild(createTileElement("F", "tile-lg", "", state.doraType === "F", Boolean(flags[0])));

    const insertSlot = document.createElement("div");
    insertSlot.className = "osechinko-insert-slot";
    const goldSlit = document.createElement("div");
    goldSlit.className = "osechinko-gold-slit";
    const dropWrap = document.createElement("div");
    dropWrap.className = "osechinko-drop-g";
    dropWrap.appendChild(createTileElement("G", "tile-lg", "", state.doraType === "G", Boolean(flags[1])));
    insertSlot.appendChild(goldSlit);
    insertSlot.appendChild(dropWrap);
    row.appendChild(insertSlot);

    const tailTypes = ["C", "D", "E"];
    for (let idx = 0; idx < tailTypes.length; idx++) {
      const type = tailTypes[idx];
      row.appendChild(createTileElement(type, "tile-lg", "", state.doraType === type, Boolean(flags[2 + idx])));
    }

    dom.osechinkoIntroStage.appendChild(flash);
    dom.osechinkoIntroStage.appendChild(row);

    dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
    void dom.osechinkoIntroOverlay.offsetWidth;
    dom.osechinkoIntroOverlay.addEventListener("click", onSkip);
    dom.osechinkoIntroOverlay.classList.add("active");

    if (!(await waitIntroStep(180))) {
      cleanup();
      return;
    }
    dom.osechinkoIntroOverlay.classList.add("phase-split");
    SoundFX.playOsechinkoSlideSe();

    if (!(await waitIntroStep(280))) {
      cleanup();
      return;
    }
    dom.osechinkoIntroOverlay.classList.add("phase-drop");

    if (!(await waitIntroStep(160))) {
      cleanup();
      return;
    }
    dom.osechinkoIntroOverlay.classList.add("phase-lock");
    SoundFX.playOsechinkoLockSe();
    if (renderer) renderer.triggerShake(1.05, 0.34);

    if (!(await waitIntroStep(260))) {
      cleanup();
      return;
    }
    cleanup();
  }

  async function startRound(wallSize, runId = state.runId) {
    if (state.runId !== runId) return;

    if (state.round >= 20) {
      recordProgress({ score: state.totalScore, round: state.round, win: null });
    }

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

    // Step 1: Roll NKO DICE to determine Dora FIRST
    const doraResult = await playNkoDice("DORA", null, runId);
    if (state.runId !== runId) return;

    state.doraType = doraResult;
    renderHUD();
    if (!(await waitPausableMs(state.fastMode ? 45 : 150, runId))) return;

    // Step 2: Mahjong-style rhythmic dealing (4 -> 4 unsorted -> ripai sort -> 1 drawn)
    const dealSource = deck.rawHand || deck.hand;
    const batch1 = dealSource.slice(0, 4);
    state.hand = batch1;
    state.undealtHandCount = Math.max(0, INITIAL_HAND_SIZE - batch1.length);
    SoundFX.dealBatch(4);
    renderAll(batch1.map((t) => t.uid));
    if (!(await waitPausableMs(state.fastMode ? 50 : 180, runId))) return;

    const batch2 = dealSource.slice(4, 8);
    state.hand = dealSource.slice();
    state.undealtHandCount = 0;
    SoundFX.dealBatch(4);
    renderAll(batch2.map((t) => t.uid));
    if (!(await waitPausableMs(state.fastMode ? 60 : 240, runId))) return;

    state.hand = sortHand(state.hand);
    renderAll(null);
    if (!(await waitPausableMs(state.fastMode ? 50 : 180, runId))) return;

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;
    SoundFX.dealBatch(1);
    renderAll(drawn.uid);
    if (!(await waitPausableMs(state.fastMode ? 70 : 210, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);
  }

  function startNewGame() {
    state.runId += 1;
    const myRunId = state.runId;
    state.paused = false;
    state.round = 0;
    state.clearedRounds = 0;
    state.totalScore = 0;
    state.bestRoundScore = 0;
    state.maxWallSize = BASE_MAX_WALL_SIZE;
    state.pendingNextWallCount = INITIAL_WALL_SIZE;
    state.pendingNextMaxWall = BASE_MAX_WALL_SIZE;

    galleryReturnToMenu = false;
    closeResetConfirmModal();
    dom.titleScreen.classList.remove("open");
    dom.menuModal.classList.remove("open");
    if (dom.galleryModal) dom.galleryModal.classList.remove("open");
    dom.menuConfirmBox.classList.remove("open");
    dom.roundClearModal.classList.remove("open");
    dom.gameOverModal.classList.remove("open");
    dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
    dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "cutin-yakuman-gold", "cutin-fast", "tsumo-fast");
    if (dom.osechinkoIntroOverlay) {
      dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
    }
    dom.roundSplash.classList.remove("active", "high-round", "fast-mode");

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

    galleryReturnToMenu = false;
    closeResetConfirmModal();
    dom.menuConfirmBox.classList.remove("open");
    dom.menuModal.classList.remove("open");
    if (dom.galleryModal) dom.galleryModal.classList.remove("open");
    dom.roundClearModal.classList.remove("open");
    dom.gameOverModal.classList.remove("open");
    dom.choiceBanner.classList.remove("open");
    dom.actionPopup.classList.remove("open");
    dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
    dom.cutinOverlay.classList.remove("active", "secret", "yakuman", "cutin-yakuman-gold", "cutin-fast", "tsumo-fast");
    if (dom.osechinkoIntroOverlay) {
      dom.osechinkoIntroOverlay.classList.remove("active", "phase-split", "phase-drop", "phase-lock");
    }
    dom.roundSplash.classList.remove("active", "high-round", "fast-mode");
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

    await playOsechinkoIntro(runId, consumed.rinshanFlags);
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
    if (!(await waitPausableMs(state.fastMode ? 90 : 210, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);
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
      await playOsechinkoIntro(runId, nextFlags);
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
    if (!(await waitPausableMs(state.fastMode ? 90 : 210, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);
  }

  function computeKanPreviewRinshanFlags(item) {
    if (!item || !item.meld) return [];
    if (item.kind === "kakan" && item.fromMeld && item.toMeld) {
      const baseFlags = Array.isArray(item.fromMeld.rinshanFlags)
        ? item.fromMeld.rinshanFlags.slice()
        : new Array(item.fromMeld.tiles.length).fill(false);
      const reqTile = item.toMeld.requiredTile || "F";
      const matched = state.hand.find((t) => t && t.type === reqTile);
      const reqFlag = Boolean(matched && matched.isRinshanTile);
      const insertIdx = item.toMeld.id === "OSECHINKO" ? 1 : 0;
      baseFlags.splice(insertIdx, 0, reqFlag);
      return baseFlags;
    }
    const consumed = consumeTilesKeepingHoles(state.hand, item.meld.tiles);
    return consumed ? consumed.rinshanFlags : new Array(item.meld.tiles.length).fill(false);
  }

  function openKanChoicePicker() {
    state.phase = "choosing";
    dom.choiceList.innerHTML = "";
    dom.choiceTitle.textContent = "SELECT KAN";

    for (const item of state.actions.kanActions) {
      const meld = item.meld;
      const previewFlags = computeKanPreviewRinshanFlags(item);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "choice-card";

      const preview = document.createElement("div");
      preview.className = "meld-tiles";
      for (let i = 0; i < meld.tiles.length; i++) {
        const t = meld.tiles[i];
        preview.appendChild(createTileElement(t, "tile-xs", "", state.doraType === t, Boolean(previewFlags[i])));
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
      const fast = Boolean(state.fastMode);
      const onSingleImpact = () => {
        if (state.runId !== runId) return;
        SoundFX.tsumoImpact();
        if (renderer) renderer.triggerShake(0.48, fast ? 0.09 : 0.16);
      };
      const onRestImpact = () => {
        if (state.runId !== runId) return;
        if (renderer) renderer.triggerShake(0.74, fast ? 0.12 : 0.22);
      };

      const cutinPromise = playCutIn("TSUMO", "tsumo", runId);
      const slamPromise = (async () => {
        if (renderer && typeof renderer.playTsumoRevealSingle === "function") {
          await renderer.playTsumoRevealSingle(onSingleImpact);
          if (state.runId !== runId) return;
        }
        if (!(await waitPausableMs(fast ? 70 : 180, runId))) return;
        if (renderer && typeof renderer.playTsumoRevealRest === "function") {
          await renderer.playTsumoRevealRest(onRestImpact);
        } else if (renderer && typeof renderer.playTsumoReveal === "function") {
          await renderer.playTsumoReveal();
        }
      })();

      await Promise.all([cutinPromise, slamPromise]);
      if (state.runId !== runId) return;

      // Linger after full reveal before result / special cut-ins
      if (!(await waitPausableMs(fast ? 220 : 680, runId))) return;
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

    recordProgress({ score: state.totalScore, round: state.round, win });

    // Stage 2: Special yaku cut-ins play strictly AFTER reveal linger (skip duplicate OSECHINKO cut-in & avoid YAKUMAN after SAN)
    if (!isInstantOsechinko && win.hasOsechinko) {
      await playCutIn("OSECHINKO", "secret", runId);
      if (state.runId !== runId) return;
    }
    if (win.isSan) {
      await playCutIn(win.sanCutinText, "san", runId, {
        isYakumanGold: Boolean(win.isKazoeYakuman)
      });
      if (state.runId !== runId) return;
    }
    if (win.isKazoeYakuman && !win.isSan) {
      await playCutIn("YAKUMAN", "yakuman", runId);
      if (state.runId !== runId) return;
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
      meldRows.push({
        label: `SAN-${win.sanBase}`,
        han: 10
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
    const fast = Boolean(state.fastMode);
    const rowStepMs = fast ? 75 : 240;
    const rankStepMs = fast ? 80 : 250;
    const completeStepMs = fast ? 85 : 280;

    // Sequential reveal (normal or accelerated 75-85ms Fast Mode) + tap-to-skip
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

    // 1) Auto-reveal yaku rows top-to-bottom
    for (let i = 0; i < yakuElements.length; i++) {
      if (skipped || state.runId !== runId) break;
      if (!(await waitPausableMs(rowStepMs, runId))) break;
      if (skipped || state.runId !== runId) break;
      yakuElements[i].classList.add("seq-visible");
      SoundFX.resultStep(i);
    }

    // 2) Reveal Han / Rank box
    if (!skipped && state.runId === runId) {
      if (await waitPausableMs(rankStepMs, runId)) {
        if (!skipped && state.runId === runId) {
          dom.clearRankBox.classList.add("seq-visible");
          SoundFX.resultRank();
        }
      }
    }

    // 3) Reveal Tile Recovery + Score Box + enable NEXT
    if (!skipped && state.runId === runId) {
      if (await waitPausableMs(completeStepMs, runId)) {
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

  function advanceToNextRound(runId = state.runId) {
    if (state.runId !== runId) return;
    dom.roundClearModal.classList.remove("open");
    state.round += 1;
    state.maxWallSize = state.pendingNextMaxWall;
    startRound(state.pendingNextWallCount, runId);
  }

  function showGameOverModal() {
    state.phase = "gameOver";
    recordProgress({ score: state.totalScore, round: state.clearedRounds, win: null });
    renderHUD();
    SoundFX.onGameOver();
    SoundFX.gameover();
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
    if (!(await waitPausableMs(state.fastMode ? 120 : 280, runId))) return;

    state.hand = sortHand(state.hand.filter(Boolean));
    state.preserveDrawnGap = false;

    if (state.wall.length === 0) {
      state.lastDrawnUid = null;
      state.actions = { winEval: null, kanActions: [] };
      renderAll(null);
      if (!(await waitPausableMs(state.fastMode ? 450 : 1000, runId))) return;
      showGameOverModal();
      return;
    }

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;
    renderAll(drawn.uid);
    if (!(await waitPausableMs(state.fastMode ? 100 : 230, runId))) return;

    state.phase = "player";
    refreshActions();
    renderAll(null);
  }

  let activeGalleryTab = "tiles";

  function renderGalleryTiles() {
    if (!dom.galleryPanelTiles) return;
    const grid = document.createElement("div");
    grid.className = "gallery-tiles-grid";

    const secretHeader = document.createElement("div");
    secretHeader.className = "gallery-secret-header";
    secretHeader.textContent = "SECRET";
    grid.appendChild(secretHeader);

    const tileCols = [];
    for (const type of ["A", "B", "C", "D", "E", "F"]) {
      const cols = Math.round((BASE_DECK_COUNTS[type] || 0) / 4);
      for (let c = 0; c < cols; c++) {
        tileCols.push(type);
      }
    }

    for (let colIdx = 0; colIdx < tileCols.length; colIdx++) {
      const type = tileCols[colIdx];
      for (let rowIdx = 0; rowIdx < 4; rowIdx++) {
        const el = createTileElement(type, "tile-gallery");
        el.style.gridColumn = String(colIdx + 1);
        el.style.gridRow = String(rowIdx + 2);
        grid.appendChild(el);
      }
    }

    const secretEl = document.createElement("div");
    secretEl.className = "tile gallery-secret-tile";
    secretEl.style.gridColumn = "15";
    secretEl.style.gridRow = "2";
    const secretQ = document.createElement("span");
    secretQ.className = "gallery-secret-q";
    secretQ.textContent = "?";
    secretEl.appendChild(secretQ);
    grid.appendChild(secretEl);

    dom.galleryPanelTiles.innerHTML = "";
    dom.galleryPanelTiles.appendChild(grid);
  }

  function renderGalleryYaku() {
    if (!dom.galleryPanelYaku || !dom.galleryYakuGrid) return;
    const achievedSet = new Set(progress.achievedYaku);
    const achievedCount = YAKU_CATALOG.reduce((acc, item) => acc + (achievedSet.has(item.id) ? 1 : 0), 0);

    if (dom.galleryYakuProgress) {
      dom.galleryYakuProgress.textContent = `${achievedCount} / ${YAKU_CATALOG.length}`;
    }

    const frag = document.createDocumentFragment();
    for (const item of YAKU_CATALOG) {
      const unlocked = achievedSet.has(item.id);
      const row = document.createElement("div");
      row.className = "gallery-yaku-row";
      if (!unlocked) row.classList.add("locked");
      if (item.isGold) row.classList.add("gold");

      const nameEl = document.createElement("span");
      nameEl.className = "gallery-yaku-name";
      nameEl.textContent = unlocked ? item.name : "?????";

      const hanEl = document.createElement("span");
      hanEl.className = "gallery-yaku-han";
      hanEl.textContent = item.hanText;

      row.append(nameEl, hanEl);
      frag.appendChild(row);
    }

    dom.galleryYakuGrid.innerHTML = "";
    dom.galleryYakuGrid.appendChild(frag);
  }

  function selectGallerySkin(skinId) {
    if (!progress.unlockedSkins.includes(skinId)) return;
    if (progress.selectedSkin === skinId) return;
    progress.selectedSkin = skinId;
    saveProgress(progress);
    setActiveSkin(skinId);
    if (renderer && typeof renderer.invalidateTileMaterials === "function") {
      renderer.invalidateTileMaterials();
    }
    renderHUD();
    renderGallery();
  }

  function renderGallerySkins() {
    if (!dom.galleryPanelSkin) return;
    const unlockedSet = new Set(progress.unlockedSkins);
    const grid = document.createElement("div");
    grid.className = "gallery-skin-grid";

    for (const skinId of SKIN_ORDER) {
      const skin = getSkinConfig(skinId);
      const unlocked = unlockedSet.has(skinId);
      const isSelected = progress.selectedSkin === skinId;

      const card = document.createElement("div");
      card.className = "gallery-skin-card";
      if (!unlocked) card.classList.add("locked");
      if (isSelected) card.classList.add("is-active");

      const preview = document.createElement("div");
      preview.className = "gallery-skin-preview";
      if (unlocked) {
        preview.dataset.skinPreview = skinId;
        const sampleTile = createTileElement("D", "tile-skin-sample", "", false, false);
        sampleTile.dataset.previewSkin = skinId;
        preview.appendChild(sampleTile);
      } else {
        const lockedTile = document.createElement("div");
        lockedTile.className = "tile tile-skin-sample skin-locked-tile";
        const q = document.createElement("span");
        q.className = "skin-locked-q";
        q.textContent = "?";
        lockedTile.appendChild(q);
        preview.appendChild(lockedTile);
      }

      const meta = document.createElement("div");
      meta.className = "gallery-skin-meta";

      const nameEl = document.createElement("div");
      nameEl.className = "gallery-skin-name";
      nameEl.textContent = unlocked ? skin.name : "?????";
      meta.appendChild(nameEl);

      if (!unlocked && skin.unlockLabel) {
        const condEl = document.createElement("div");
        condEl.className = "gallery-skin-cond";
        condEl.textContent = skin.unlockLabel;
        meta.appendChild(condEl);
      }

      const actionBtn = document.createElement("button");
      actionBtn.type = "button";
      actionBtn.className = "skin-action-btn";
      if (!unlocked) {
        actionBtn.textContent = "LOCKED";
        actionBtn.disabled = true;
      } else if (isSelected) {
        actionBtn.textContent = "ACTIVE";
        actionBtn.classList.add("is-active");
        actionBtn.disabled = true;
      } else {
        actionBtn.textContent = "SELECT";
        actionBtn.addEventListener("click", () => selectGallerySkin(skinId));
      }
      meta.appendChild(actionBtn);

      card.append(preview, meta);
      grid.appendChild(card);
    }

    dom.galleryPanelSkin.innerHTML = "";
    dom.galleryPanelSkin.appendChild(grid);
  }

  function renderGallery() {
    if (dom.galleryCard) {
      dom.galleryCard.dataset.activeTab = activeGalleryTab;
    }
    for (const btn of dom.galleryTabBtns) {
      const isAct = btn.dataset.galleryTab === activeGalleryTab;
      btn.classList.toggle("active", isAct);
    }
    if (dom.galleryPanelTiles) dom.galleryPanelTiles.classList.toggle("active", activeGalleryTab === "tiles");
    if (dom.galleryPanelYaku) dom.galleryPanelYaku.classList.toggle("active", activeGalleryTab === "yaku");
    if (dom.galleryPanelSkin) dom.galleryPanelSkin.classList.toggle("active", activeGalleryTab === "skin");

    renderGalleryTiles();
    renderGalleryYaku();
    renderGallerySkins();
  }

  function switchGalleryTab(tabId) {
    if (tabId !== "tiles" && tabId !== "yaku" && tabId !== "skin") return;
    activeGalleryTab = tabId;
    renderGallery();
  }

  let galleryReturnToMenu = false;

  function openGallery({ fromMenu = false } = {}) {
    progress = loadProgress();
    galleryReturnToMenu = Boolean(fromMenu);
    if (galleryReturnToMenu) {
      state.pendingConfirmAction = null;
      dom.menuConfirmBox.classList.remove("open");
      dom.menuModal.classList.remove("open");
    }
    activeGalleryTab = "tiles";
    renderGallery();
    dom.galleryModal.classList.add("open");
  }

  function closeGallery() {
    dom.galleryModal.classList.remove("open");
    if (galleryReturnToMenu) {
      galleryReturnToMenu = false;
      renderAudioMenuUI();
      dom.menuModal.classList.add("open");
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
    galleryReturnToMenu = false;
    dom.menuConfirmBox.classList.remove("open");
    dom.menuModal.classList.remove("open");
    if (dom.galleryModal) dom.galleryModal.classList.remove("open");
    closeResetConfirmModal();
    renderActionPopup();
    syncBoard(null);
  }

  function openResetConfirmModal() {
    state.pendingConfirmAction = null;
    if (dom.menuConfirmBox) dom.menuConfirmBox.classList.remove("open");
    if (dom.resetConfirmModal) dom.resetConfirmModal.classList.add("open");
  }

  function closeResetConfirmModal() {
    if (dom.resetConfirmModal) dom.resetConfirmModal.classList.remove("open");
  }

  function performDataReset() {
    try {
      if (window.localStorage) {
        window.localStorage.removeItem(PROGRESS_STORAGE_KEY);
      }
    } catch (_) {
      // Ignore storage removal errors
    }
    progress = createDefaultProgress();
    setActiveSkin("normal");
    if (renderer && typeof renderer.invalidateTileMaterials === "function") {
      renderer.invalidateTileMaterials();
    }
    renderTitleBestScore();
    renderHUD();
    renderGallery();
    closeResetConfirmModal();
    enqueueToast("DATA RESET", 2000);
  }

  function closeMenuConfirmModal() {
    state.pendingConfirmAction = null;
    if (dom.menuConfirmBox) dom.menuConfirmBox.classList.remove("open");
  }

  function askMenuConfirm(actionKey, titleText, bodyText, confirmLabel = "CONFIRM") {
    closeResetConfirmModal();
    state.pendingConfirmAction = actionKey;
    if (dom.menuConfirmTitle) dom.menuConfirmTitle.textContent = titleText;
    if (dom.menuConfirmText) dom.menuConfirmText.textContent = bodyText;
    if (dom.btnMenuConfirmYes) dom.btnMenuConfirmYes.textContent = confirmLabel;
    if (dom.menuConfirmBox) dom.menuConfirmBox.classList.add("open");
  }

  function bindEvents() {
    const ensureAudioOnGesture = () => {
      SoundFX.onUserGesture();
    };
    window.addEventListener("keydown", ensureAudioOnGesture, { passive: true });

    // Seamless title buttons
    dom.btnStartManual.addEventListener("click", () => {
      SoundFX.onUserGesture();
      startNewGame();
    });
    dom.btnTitleSetting.addEventListener("click", () => {
      SoundFX.onUserGesture();
      openMenu(true);
    });
    if (dom.btnTitleGallery) {
      dom.btnTitleGallery.addEventListener("click", () => {
        SoundFX.onUserGesture();
        openGallery();
      });
    }

    if (dom.btnGalleryClose) {
      dom.btnGalleryClose.addEventListener("click", closeGallery);
    }
    if (dom.galleryModal) {
      dom.galleryModal.addEventListener("click", (e) => {
        if (e.target === dom.galleryModal) closeGallery();
      });
    }
    for (const tabBtn of dom.galleryTabBtns) {
      tabBtn.addEventListener("click", () => {
        switchGalleryTab(tabBtn.dataset.galleryTab);
      });
    }

    // Manual action buttons
    dom.btnTsumo.addEventListener("click", () => {
      if (state.paused) return;
      handleTsumo(state.runId);
    });

    dom.btnKan.addEventListener("click", () => {
      if (state.paused || state.phase !== "player" || state.actions.kanActions.length === 0) return;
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
      advanceToNextRound(state.runId);
    });

    dom.btnRetry.addEventListener("click", () => startNewGame());
    dom.btnOverTitle.addEventListener("click", () => returnToTitle());

    // Menu / Setting modal
    dom.btnMenu.addEventListener("click", () => openMenu(false));
    if (dom.btnMenuGallery) {
      dom.btnMenuGallery.addEventListener("click", () => {
        openGallery({ fromMenu: true });
      });
    }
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

    if (dom.btnToggleFastMode) {
      dom.btnToggleFastMode.addEventListener("click", () => {
        state.fastMode = !state.fastMode;
        saveFastModeSetting(state.fastMode);
        applyFastModeToRenderer();
        renderAudioMenuUI();
      });
    }

    dom.btnMenuRestart.addEventListener("click", () => {
      askMenuConfirm("restart", "RESTART?", "CURRENT RUN WILL RESTART FROM ROUND 0.", "RESTART");
    });

    dom.btnMenuTitle.addEventListener("click", () => {
      askMenuConfirm("title", "BACK TO TITLE?", "CURRENT RUN PROGRESS WILL BE LOST.", "CONFIRM");
    });

    dom.btnMenuConfirmNo.addEventListener("click", closeMenuConfirmModal);
    if (dom.menuConfirmBox) {
      dom.menuConfirmBox.addEventListener("click", (e) => {
        if (e.target === dom.menuConfirmBox) closeMenuConfirmModal();
      });
    }

    dom.btnMenuConfirmYes.addEventListener("click", () => {
      const act = state.pendingConfirmAction;
      closeMenuConfirmModal();
      if (act === "restart") {
        startNewGame();
      } else if (act === "title") {
        returnToTitle();
      }
    });

    if (dom.btnMenuResetData) {
      dom.btnMenuResetData.addEventListener("click", openResetConfirmModal);
    }
    if (dom.btnResetCancel) {
      dom.btnResetCancel.addEventListener("click", closeResetConfirmModal);
    }
    if (dom.btnResetConfirm) {
      dom.btnResetConfirm.addEventListener("click", performDataReset);
    }
    if (dom.resetConfirmModal) {
      dom.resetConfirmModal.addEventListener("click", (e) => {
        if (e.target === dom.resetConfirmModal) closeResetConfirmModal();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (dom.menuConfirmBox && dom.menuConfirmBox.classList.contains("open")) {
          closeMenuConfirmModal();
          return;
        }
        if (dom.resetConfirmModal && dom.resetConfirmModal.classList.contains("open")) {
          closeResetConfirmModal();
          return;
        }
        if (dom.galleryModal && dom.galleryModal.classList.contains("open")) {
          closeGallery();
          return;
        }
        if (dom.menuModal.classList.contains("open")) {
          closeMenu();
        }
      }
    });
  }

  async function boot() {
    setActiveSkin(progress.selectedSkin);
    renderTitleBestScore();
    renderAudioMenuUI();
    bindEvents();

    const callbacks = {
      onDiscard: (uid) => {
        if (!state.paused) {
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

    applyFastModeToRenderer();
    renderAll(null);
  }

  boot();
})(window.NkoMahjong = window.NkoMahjong || {});
