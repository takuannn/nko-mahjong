((NS) => {
  "use strict";

  const {
    THREE_MELDS,
    KAN_MELDS,
    KAKAN_MELDS,
    INITIAL_WALL_SIZE,
    BASE_MAX_WALL_SIZE,
    OSECHINKO_MAX_WALL_BOOST,
    createTile,
    sortHand,
    createRoundDeck,
    rollNkoDiceType,
    computeNextMaxWall,
    computeNextWallCount,
    computeOverhealBonus,
    removeTilesByType,
    getAvailableKans,
    getAvailableKakans,
    findWinEvaluationWithShapeCheck,
    isHandTenpai,
    registerGlobalLogicDebug
  } = NS.Logic;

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
    doraType: null,
    hand: [],
    wall: [],
    discards: [],
    melds: [],
    lastDrawnUid: null,
    preserveDrawnGap: false,
    isRinshan: false,
    isFirstDraw: false,
    phase: "player",
    isTenpai: false,
    popupDismissed: false,
    actions: {
      winEval: null,
      noYakuComplete: false,
      kanActions: []
    },
    pendingNextWallCount: INITIAL_WALL_SIZE,
    pendingNextMaxWall: BASE_MAX_WALL_SIZE
  };

  registerGlobalLogicDebug({ AUDIO_FILES, state });

  const dom = {
    appShell: document.getElementById("appShell"),
    stageViewport: document.getElementById("stageViewport"),
    hudRound: document.getElementById("hudRound"),
    hudScore: document.getElementById("hudScore"),
    hudWall: document.getElementById("hudWall"),
    wallCard: document.getElementById("wallCard"),
    wallMeterFill: document.getElementById("wallMeterFill"),
    hudDoraSlot: document.getElementById("hudDoraSlot"),
    tenpaiIndicator: document.getElementById("tenpaiIndicator"),
    noYakuNotice: document.getElementById("noYakuNotice"),
    actionPopup: document.getElementById("actionPopup"),
    btnTsumo: document.getElementById("btnTsumo"),
    btnKan: document.getElementById("btnKan"),
    btnSkipPopup: document.getElementById("btnSkipPopup"),
    choiceBanner: document.getElementById("choiceBanner"),
    choiceTitle: document.getElementById("choiceTitle"),
    choiceList: document.getElementById("choiceList"),
    btnChoiceCancel: document.getElementById("btnChoiceCancel"),
    diceOverlay: document.getElementById("diceOverlay"),
    diceBannerTitle: document.getElementById("diceBannerTitle"),
    diceSubtitle: document.getElementById("diceSubtitle"),
    diceCube: document.getElementById("diceCube"),
    cutinOverlay: document.getElementById("cutinOverlay"),
    cutinRomaji: document.getElementById("cutinRomaji"),
    roundClearModal: document.getElementById("roundClearModal"),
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
    yakuModal: document.getElementById("yakuModal"),
    ref3Body: document.getElementById("ref3Body"),
    ref4Body: document.getElementById("ref4Body"),
    ref5Body: document.getElementById("ref5Body"),
    refSanCell: document.getElementById("refSanCell"),
    refIsshokuUn: document.getElementById("refIsshokuUn"),
    refIsshokuMan: document.getElementById("refIsshokuMan"),
    refIsshokuChin: document.getElementById("refIsshokuChin"),
    refIpekoCond: document.getElementById("refIpekoCond"),
    refDoubleTileInline: document.getElementById("refDoubleTileInline"),
    refDoubleTileInline2: document.getElementById("refDoubleTileInline2"),
    btnYakuList: document.getElementById("btnYakuList"),
    btnCloseYaku: document.getElementById("btnCloseYaku"),
    btnSound: document.getElementById("btnSound"),
    bgmVolumeSlider: document.getElementById("bgmVolumeSlider")
  };

  let renderer = null;

  function waitMs(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function renderHUD() {
    dom.hudRound.textContent = `${state.round}本場`;
    dom.hudScore.textContent = `${state.totalScore.toLocaleString()}点`;

    const w = state.wall.length;
    const currentMaxWall = state.maxWallSize;
    dom.hudWall.textContent = `${w} / ${currentMaxWall}`;
    dom.wallMeterFill.style.width = `${Math.max(0, Math.min(100, (w / Math.max(1, currentMaxWall)) * 100))}%`;

    dom.wallCard.classList.remove("warn", "critical");
    if (w <= 5) {
      dom.wallCard.classList.add("critical");
    } else if (w <= 10) {
      dom.wallCard.classList.add("warn");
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
    SoundFX.setTenpai(state.isTenpai && state.phase === "player");
  }

  function renderActionPopup() {
    const isPlayer = state.phase === "player";
    const canTsumo = isPlayer && state.actions.winEval !== null;
    const canKan = isPlayer && state.actions.kanActions.length > 0;
    const noYaku = isPlayer && state.actions.noYakuComplete;

    dom.noYakuNotice.classList.toggle("active", noYaku);

    if (!isPlayer || state.popupDismissed || (!canTsumo && !canKan)) {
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
    renderer.syncState({
      hand: state.hand,
      discards: state.discards,
      melds: state.melds,
      lastDrawnUid: state.lastDrawnUid,
      preserveDrawnGap: state.preserveDrawnGap,
      animateDrawUid,
      doraType: state.doraType,
      interactive: state.phase === "player"
    });
  }

  function renderAll(animateDrawUid = null) {
    renderHUD();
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
      state.isFirstDraw,
      state.doraType
    );
    state.actions.winEval = res.best;
    state.actions.noYakuComplete = res.hasCompletedShape && res.best === null;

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
      state.isRinshan,
      state.isFirstDraw
    );
  }

  /**
   * 2D centered popup dice overlay matched to the serious dark matte aesthetic.
   */
  function playNkoDice(mode = "DORA", predeterminedType = null) {
    const resultType = predeterminedType || rollNkoDiceType();
    const target = DICE_TARGET_ROTATIONS[resultType];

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

      dom.diceCube.style.transition = "transform 0.85s cubic-bezier(0.16, 0.88, 0.22, 1)";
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
          SoundFX.diceLand();
        }
        dom.diceOverlay.classList.remove("active", "landed", "mode-dora", "mode-rinshan");
        resolve(resultType);
      }

      function onSkip() {
        finish(true);
      }

      dom.diceOverlay.addEventListener("click", onSkip);

      landTimer = window.setTimeout(() => {
        if (settled) return;
        dom.diceOverlay.classList.add("landed");
        SoundFX.diceLand();
      }, 840);

      doneTimer = window.setTimeout(() => {
        finish(false);
      }, 1100);
    });
  }

  function playCutIn(romajiText, audioKey, variant = "kan") {
    return new Promise((resolve) => {
      dom.cutinRomaji.textContent = romajiText;

      dom.cutinOverlay.classList.remove("active", "tenho", "secret", "yakuman");
      void dom.cutinOverlay.offsetWidth;

      if (variant === "tenho") dom.cutinOverlay.classList.add("tenho");
      if (variant === "secret") dom.cutinOverlay.classList.add("secret");
      if (variant === "yakuman") dom.cutinOverlay.classList.add("yakuman");
      dom.cutinOverlay.classList.add("active");

      if (renderer) renderer.triggerShake();

      const isHeavy = variant !== "kan";
      SoundFX.playCutinVoice(audioKey, romajiText, isHeavy);

      window.setTimeout(() => {
        dom.cutinOverlay.classList.remove("active", "tenho", "secret", "yakuman");
        resolve();
      }, 1380);
    });
  }

  async function startRound(wallSize) {
    state.phase = "animating";
    state.discards = [];
    state.melds = [];
    state.isRinshan = false;
    state.isFirstDraw = true;
    state.isTenpai = false;
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    state.doraType = null;
    dom.choiceBanner.classList.remove("open");

    const deck = createRoundDeck(wallSize, state.round);
    state.hand = deck.hand;
    state.wall = deck.wall;

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;

    state.actions = { winEval: null, noYakuComplete: false, kanActions: [] };
    renderAll(drawn.uid);
    await waitMs(220);

    const doraResult = await playNkoDice("DORA");
    state.doraType = doraResult;
    state.phase = "player";
    refreshActions();
    renderAll(null);
  }

  function startNewGame() {
    state.round = 0;
    state.clearedRounds = 0;
    state.totalScore = 0;
    state.bestRoundScore = 0;
    state.maxWallSize = BASE_MAX_WALL_SIZE;
    state.pendingNextWallCount = INITIAL_WALL_SIZE;
    state.pendingNextMaxWall = BASE_MAX_WALL_SIZE;
    dom.roundClearModal.classList.remove("open");
    dom.gameOverModal.classList.remove("open");
    startRound(INITIAL_WALL_SIZE);
  }

  async function executeKan(kanDef) {
    dom.choiceBanner.classList.remove("open");
    state.phase = "animating";
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    renderAll(null);

    const nextHand = removeTilesByType(state.hand.filter(Boolean), kanDef.tiles);
    if (!nextHand) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = sortHand(nextHand);
    state.melds.push({ ...kanDef });
    syncBoard(null);

    await playCutIn(kanDef.romaji, kanDef.id.toLowerCase(), "kan");

    const bonusType = await playNkoDice("RINSHAN");
    const bonusTile = createTile(bonusType);
    state.hand.push(bonusTile);
    state.lastDrawnUid = bonusTile.uid;
    state.isRinshan = true;
    state.isFirstDraw = false;
    renderAll(bonusTile.uid);
    await waitMs(230);

    state.phase = "player";
    refreshActions();
    renderAll(null);
  }

  async function executeKakan(kakanOption) {
    dom.choiceBanner.classList.remove("open");
    state.phase = "animating";
    state.popupDismissed = false;
    state.preserveDrawnGap = false;
    renderAll(null);

    const reqTile = kakanOption.toMeld.requiredTile || "F";
    const nextHand = removeTilesByType(state.hand.filter(Boolean), [reqTile]);
    if (!nextHand) {
      state.phase = "player";
      renderAll(null);
      return;
    }
    state.hand = sortHand(nextHand);
    state.melds[kakanOption.targetMeldIndex] = { ...kakanOption.toMeld };
    syncBoard(null);

    const variant = kakanOption.toMeld.isSecret ? "secret" : "kan";
    await playCutIn(kakanOption.toMeld.romaji, kakanOption.toMeld.id.toLowerCase(), variant);

    const bonusType = await playNkoDice("RINSHAN");
    const bonusTile = createTile(bonusType);
    state.hand.push(bonusTile);
    state.lastDrawnUid = bonusTile.uid;
    state.isRinshan = true;
    state.isFirstDraw = false;
    renderAll(bonusTile.uid);
    await waitMs(230);

    state.phase = "player";
    refreshActions();
    renderAll(null);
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
          executeKakan(item);
        } else {
          executeKan(item.meld);
        }
      });
      dom.choiceList.appendChild(btn);
    }

    dom.actionPopup.classList.remove("open");
    dom.choiceBanner.classList.add("open");
    renderHUD();
    syncBoard(null);
  }

  async function handleTsumo() {
    if (state.phase !== "player" || !state.actions.winEval) return;
    const win = state.actions.winEval;
    state.phase = "animating";
    state.popupDismissed = false;
    renderAll(null);

    const remainingWall = state.wall.length;
    const currMaxWall = state.maxWallSize;
    const overheal = computeOverhealBonus(remainingWall, win.totalWallBonus, currMaxWall);
    const earnedPoints = win.totalPoints + overheal.overhealPoints;

    state.totalScore += earnedPoints;
    state.clearedRounds += 1;
    if (earnedPoints > state.bestRoundScore) {
      state.bestRoundScore = earnedPoints;
    }

    const nextMaxWall = computeNextMaxWall(currMaxWall, win.isYakuman, win.hasOsechinko);
    const nextWallCount = computeNextWallCount(remainingWall, win.totalWallBonus, nextMaxWall);
    state.pendingNextMaxWall = nextMaxWall;
    state.pendingNextWallCount = nextWallCount;

    let playedCutin = false;
    if (win.isTenho) {
      await playCutIn("TENHO", "tenho", "tenho");
      playedCutin = true;
    }
    if (win.isSan) {
      await playCutIn(win.sanCutinText, win.sanAudioKey, "san");
      playedCutin = true;
    }
    if (win.isKazoeYakuman) {
      await playCutIn("YAKUMAN", "yakuman", "yakuman");
      playedCutin = true;
    }
    if (!playedCutin) {
      SoundFX.tsumo();
    }

    showRoundClearModal(win, remainingWall, nextWallCount, currMaxWall, nextMaxWall, overheal, earnedPoints);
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

  function showRoundClearModal(win, remainingWall, nextWallCount, currMaxWall, nextMaxWall, overheal, earnedPoints) {
    state.phase = "roundClear";
    state.isTenpai = false;
    renderHUD();

    dom.clearMeldList.innerHTML = "";
    for (const m of win.allMelds) {
      const row = document.createElement("div");
      row.className = "result-row";

      const left = document.createElement("div");
      left.className = "result-row-left";
      for (const t of m.tiles) {
        left.appendChild(createTileElement(t, "tile-xs", "", state.doraType === t));
      }

      const right = document.createElement("div");
      right.className = "result-row-right";
      right.textContent = m.isSecretYakuman ? "役満" : `${m.han}翻`;

      row.appendChild(left);
      row.appendChild(right);
      dom.clearMeldList.appendChild(row);
    }

    dom.clearBonusList.innerHTML = "";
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

    if (win.hasOsechinko) {
      dom.clearTotalHan.textContent = "役満（シークレット）";
    } else if (win.isTenho) {
      dom.clearTotalHan.textContent = "役満（天和）";
    } else {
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
    if (win.hasOsechinko) {
      notes.push(`※シークレット役満効果：最大山枚数が +${OSECHINKO_MAX_WALL_BOOST}枚（${nextMaxWall}枚）に増加！`);
    } else if (win.isYakuman) {
      notes.push(`※${win.rankName}上がりのため、次局の山上限（${nextMaxWall}枚）は減少しません。`);
    }
    const bonusSourceLabel = win.hasOsechinko ? "シークレット役満" : (win.isTenho ? "天和" : win.rankName);
    dom.clearWallCalc.innerHTML = `
      次局の山の枚数：残り <strong>${remainingWall}枚</strong> ＋ ${bonusSourceLabel}ボーナス <strong>+${win.totalWallBonus}枚</strong>
      → <strong>${nextWallCount} / ${nextMaxWall}枚</strong> ${capNote}${notes.length ? "<br />" + notes.join("<br />") : ""}
    `;

    dom.btnNextRound.textContent = `次の局へ（${nextRound}本場）`;
    dom.roundClearModal.classList.add("open");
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

  /**
   * Two-phase discard flow:
   * 1) Keep discarded slot blank & preserve other tile positions until next tile is drawn.
   * 2) After brief pause, collapse blank & sort hand while dropping the newly drawn tile into place.
   */
  async function handleDiscard(tileUid) {
    if (state.phase !== "player") return;
    const idx = state.hand.findIndex((t) => t && t.uid === tileUid);
    if (idx === -1) return;

    const discarded = state.hand[idx];
    state.preserveDrawnGap = state.lastDrawnUid !== null;
    state.hand[idx] = null;
    state.discards.push(discarded);
    state.isRinshan = false;
    state.isFirstDraw = false;
    state.popupDismissed = false;
    state.phase = "animating";
    SoundFX.discard();

    renderAll(null);
    await waitMs(280);

    state.hand = sortHand(state.hand.filter(Boolean));
    state.preserveDrawnGap = false;

    if (state.wall.length === 0) {
      state.lastDrawnUid = null;
      state.actions = { winEval: null, noYakuComplete: false, kanActions: [] };
      state.isTenpai = false;
      renderAll(null);
      showGameOverModal();
      return;
    }

    const drawn = state.wall.shift();
    state.hand.push(drawn);
    state.lastDrawnUid = drawn.uid;
    renderAll(drawn.uid);
    await waitMs(230);

    state.phase = "player";
    refreshActions();
    renderAll(null);
  }

  function renderYakuReferenceTables() {
    function fillBody(tbody, melds) {
      tbody.innerHTML = "";
      for (const m of melds) {
        const tr = document.createElement("tr");
        const tdTiles = document.createElement("td");
        const wrap = document.createElement("div");
        wrap.className = "meld-tiles";
        for (const t of m.tiles) {
          wrap.appendChild(createTileElement(t, "tile-xs"));
        }
        tdTiles.appendChild(wrap);

        const tdHan = document.createElement("td");
        tdHan.textContent = `${m.han}翻`;

        tr.appendChild(tdTiles);
        tr.appendChild(tdHan);
        tbody.appendChild(tr);
      }
    }

    fillBody(dom.ref3Body, THREE_MELDS);
    fillBody(dom.ref4Body, KAN_MELDS);
    fillBody(dom.ref5Body, Object.values(KAKAN_MELDS).filter((m) => !m.isSecret));

    dom.refSanCell.innerHTML = "";
    const sanGrid = document.createElement("div");
    sanGrid.className = "ref-san-grid";
    for (const m of THREE_MELDS) {
      sanGrid.appendChild(createSanLabelElement(m.tiles, "tile-xs"));
    }
    dom.refSanCell.appendChild(sanGrid);

    dom.refIsshokuUn.innerHTML = "";
    dom.refIsshokuUn.appendChild(createIsshokuLabelElement(["A", "D"], "tile-xs"));
    dom.refIsshokuMan.innerHTML = "";
    dom.refIsshokuMan.appendChild(createIsshokuLabelElement(["B", "D"], "tile-xs"));
    dom.refIsshokuChin.innerHTML = "";
    dom.refIsshokuChin.appendChild(createIsshokuLabelElement(["C", "D"], "tile-xs"));

    dom.refIpekoCond.innerHTML = "同系統の組を2組含む（";
    dom.refIpekoCond.appendChild(createTileElement("F", "tile-xs"));
    dom.refIpekoCond.append(" の有無は不問）");

    dom.refDoubleTileInline.innerHTML = "";
    dom.refDoubleTileInline.appendChild(createTileElement("D", "tile-xs"));
    dom.refDoubleTileInline2.innerHTML = "";
    dom.refDoubleTileInline2.appendChild(createTileElement("F", "tile-xs"));
  }

  function bindEvents() {
    const unlockOnce = () => {
      SoundFX.unlock();
      window.removeEventListener("pointerdown", unlockOnce);
      window.removeEventListener("keydown", unlockOnce);
    };
    window.addEventListener("pointerdown", unlockOnce, { passive: true });
    window.addEventListener("keydown", unlockOnce, { passive: true });

    dom.btnTsumo.addEventListener("click", handleTsumo);

    dom.btnKan.addEventListener("click", () => {
      if (state.phase !== "player" || state.actions.kanActions.length === 0) return;
      if (state.actions.kanActions.length === 1) {
        const item = state.actions.kanActions[0];
        if (item.kind === "kakan") {
          executeKakan(item);
        } else {
          executeKan(item.meld);
        }
      } else {
        openKanChoicePicker();
      }
    });

    dom.btnSkipPopup.addEventListener("click", () => {
      if (state.phase !== "player") return;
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
      dom.roundClearModal.classList.remove("open");
      state.round += 1;
      state.maxWallSize = state.pendingNextMaxWall;
      startRound(state.pendingNextWallCount);
    });

    dom.btnRetry.addEventListener("click", startNewGame);

    dom.btnYakuList.addEventListener("click", () => {
      dom.yakuModal.classList.add("open");
    });

    dom.btnCloseYaku.addEventListener("click", () => {
      dom.yakuModal.classList.remove("open");
    });

    dom.yakuModal.addEventListener("click", (e) => {
      if (e.target === dom.yakuModal) {
        dom.yakuModal.classList.remove("open");
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && dom.yakuModal.classList.contains("open")) {
        dom.yakuModal.classList.remove("open");
      }
    });

    dom.btnSound.addEventListener("click", () => {
      SoundFX.setMuted(SoundFX.soundEnabled);
      dom.btnSound.textContent = SoundFX.soundEnabled ? "音ON" : "ミュート";
    });

    dom.bgmVolumeSlider.addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      SoundFX.setBgmVolume(val);
    });
  }

  async function boot() {
    renderYakuReferenceTables();
    bindEvents();

    const callbacks = {
      onDiscard: (uid) => handleDiscard(uid)
    };

    try {
      renderer = new TableRenderer3D();
      await renderer.init(dom.stageViewport, callbacks);
    } catch (_) {
      renderer = new TableRendererLite();
      await renderer.init(dom.stageViewport, callbacks);
    }

    startNewGame();
  }

  boot();
})(window.NkoMahjong = window.NkoMahjong || {});
