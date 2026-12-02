((NS) => {
  "use strict";

  /**
   * Pure Mahjong-like solo game logic (nko_mahjong.md rules preserved verbatim).
   * Zero DOM or 3D/FX dependencies so rules and simulations remain decoupled.
   */

  const TILE_TYPES = ["A", "B", "C", "D", "E", "F"];
  const ALL_TILE_TYPES = ["A", "B", "C", "D", "E", "F", "G"];
  const BASE_DECK_COUNTS = { A: 8, B: 8, C: 8, D: 12, E: 8, F: 4 };

  const TILES = {
    A: { type: "A", order: 0 },
    B: { type: "B", order: 1 },
    C: { type: "C", order: 2 },
    D: { type: "D", order: 3 },
    E: { type: "E", order: 4 },
    F: { type: "F", order: 5 },
    G: { type: "G", order: 6 }
  };

  const THREE_MELDS = [
    { id: "UNKO",   tiles: ["A", "D", "E"], romaji: "UNKO",   han: 1, size: 3 },
    { id: "MANKO",  tiles: ["B", "D", "E"], romaji: "MANKO",  han: 0, size: 3 },
    { id: "CHINKO", tiles: ["C", "D", "E"], romaji: "CHINKO", han: 0, size: 3 },
    { id: "UNCHI",  tiles: ["A", "D", "C"], romaji: "UNCHI",  han: 1, size: 3 }
  ];

  const KAN_MELDS = [
    { id: "OMANKO",   tiles: ["F", "B", "D", "E"], romaji: "OMANKO",   han: 1, size: 4, upgradesTo: null },
    { id: "OCHINKO",  tiles: ["F", "C", "D", "E"], romaji: "OCHINKO",  han: 1, size: 4, upgradesTo: "OSECHINKO" },
    { id: "MANMAN",   tiles: ["B", "D", "B", "D"], romaji: "MANMAN",   han: 2, size: 4, upgradesTo: "OMANMAN" },
    { id: "CHINCHIN", tiles: ["C", "D", "C", "D"], romaji: "CHINCHIN", han: 2, size: 4, upgradesTo: "OCHINCHIN" }
  ];

  const KAKAN_MELDS = {
    OMANMAN:   { id: "OMANMAN",   fromId: "MANMAN",   requiredTile: "F", tiles: ["F", "B", "D", "B", "D"], romaji: "OMANMAN",   han: 4,  size: 5, isSecret: false, isSecretYakuman: false },
    OCHINCHIN: { id: "OCHINCHIN", fromId: "CHINCHIN", requiredTile: "F", tiles: ["F", "C", "D", "C", "D"], romaji: "OCHINCHIN", han: 4,  size: 5, isSecret: false, isSecretYakuman: false },
    OSECHINKO: { id: "OSECHINKO", fromId: "OCHINKO",  requiredTile: "G", tiles: ["F", "G", "C", "D", "E"], romaji: "OSECHINKO", han: 13, size: 5, isSecret: true,  isSecretYakuman: true }
  };

  const UN_ISSHOKU_IDS = new Set(["UNCHI", "UNKO"]);
  const MAN_ISSHOKU_IDS = new Set(["MANKO", "OMANKO", "MANMAN", "OMANMAN"]);
  const CHIN_ISSHOKU_IDS = new Set(["CHINKO", "OCHINKO", "CHINCHIN", "OCHINCHIN", "OSECHINKO"]);

  const MELD_BASE_GROUPS = {
    UNKO: "UNKO",
    MANKO: "MANKO",
    OMANKO: "MANKO",
    CHINKO: "CHINKO",
    OCHINKO: "CHINKO",
    OSECHINKO: "CHINKO",
    UNCHI: "UNCHI",
    MANMAN: "MANMAN",
    OMANMAN: "MANMAN",
    CHINCHIN: "CHINCHIN",
    OCHINCHIN: "CHINCHIN"
  };

  const SAN_ALLOWED_GROUPS = new Set(["UNKO", "MANKO", "CHINKO", "UNCHI"]);

  const INITIAL_HAND_SIZE = 8;
  const INITIAL_WALL_SIZE = 30;
  const BASE_MAX_WALL_SIZE = 40;
  const MIN_MAX_WALL_SIZE = 20;
  const MAX_MELDS = 3;
  const OVERHEAL_POINTS_PER_TILE = 1000;
  const SECRET_START_ROUND = 20;
  const SECRET_TILE_PROB = 1 / 1024;
  const TENHO_WALL_BONUS = 4;
  const OSECHINKO_WALL_BONUS = 18;
  const OSECHINKO_MAX_WALL_BOOST = 5;

  let nextUid = 1;

  function createTile(type) {
    return { uid: nextUid++, type };
  }

  function shuffleArray(arr, rng = Math.random) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function countTileTypes(tiles) {
    const counts = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 };
    for (const t of tiles) {
      const key = typeof t === "string" ? t : t.type;
      if (counts[key] !== undefined) counts[key]++;
    }
    return counts;
  }

  function sortHand(hand) {
    return hand.slice().sort((a, b) => {
      const diff = TILES[a.type].order - TILES[b.type].order;
      return diff !== 0 ? diff : a.uid - b.uid;
    });
  }

  function getMeldBaseGroup(meldId) {
    return MELD_BASE_GROUPS[meldId] || meldId;
  }

  function evaluateHanTier(totalHan) {
    if (totalHan >= 13) {
      return { rankName: "数え役満", points: 36000, wallBonus: 18, isYakuman: true };
    }
    if (totalHan >= 11) {
      return { rankName: "三倍満", points: 24000, wallBonus: 12, isYakuman: false };
    }
    if (totalHan >= 8) {
      return { rankName: "倍満", points: 16000, wallBonus: 7, isYakuman: false };
    }
    if (totalHan >= 6) {
      return { rankName: "跳満", points: 12000, wallBonus: 5, isYakuman: false };
    }
    if (totalHan >= 4) {
      return { rankName: "満貫", points: 8000, wallBonus: 4, isYakuman: false };
    }
    return { rankName: "通常", points: 4000, wallBonus: 2, isYakuman: false };
  }

  function buildShuffledBaseDeck(rng = Math.random) {
    const deck = [];
    for (const t of TILE_TYPES) {
      const count = BASE_DECK_COUNTS[t];
      for (let i = 0; i < count; i++) {
        deck.push(createTile(t));
      }
    }
    return shuffleArray(deck, rng);
  }

  function createRoundDeck(wallSize, round = 0, rng = Math.random) {
    const totalNeeded = INITIAL_HAND_SIZE + wallSize;
    let pool = [];
    while (pool.length < totalNeeded) {
      pool = pool.concat(buildShuffledBaseDeck(rng));
    }
    const hand = sortHand(pool.slice(0, INITIAL_HAND_SIZE));
    const wall = pool.slice(INITIAL_HAND_SIZE, totalNeeded);

    if (round >= SECRET_START_ROUND && wall.length > 0 && rng() < SECRET_TILE_PROB) {
      const replaceIdx = Math.floor(rng() * wall.length);
      wall[replaceIdx] = createTile("G");
    }
    return { hand, wall };
  }

  function rollNkoDiceType(rng = Math.random) {
    return TILE_TYPES[Math.floor(rng() * TILE_TYPES.length)];
  }

  function drawRandomTileOutsideWall(rng = Math.random) {
    return createTile(rollNkoDiceType(rng));
  }

  function computeNextMaxWall(currentMaxWall, isYakumanWin, hasOsechinko = false) {
    let next = currentMaxWall;
    if (!isYakumanWin) {
      next = Math.max(MIN_MAX_WALL_SIZE, next - 1);
    }
    if (hasOsechinko) {
      next += OSECHINKO_MAX_WALL_BOOST;
    }
    return next;
  }

  function computeNextWallCount(remainingWall, totalWallBonus, nextMaxWall) {
    return Math.min(nextMaxWall, remainingWall + totalWallBonus);
  }

  function computeOverhealBonus(remainingWall, totalWallBonus, currentMaxWall) {
    const overflowTiles = Math.max(0, (remainingWall + totalWallBonus) - currentMaxWall);
    return {
      overflowTiles,
      overhealPoints: overflowTiles * OVERHEAL_POINTS_PER_TILE
    };
  }

  function removeTilesByType(hand, requiredTypes) {
    const remaining = hand.slice();
    for (const reqType of requiredTypes) {
      const idx = remaining.findIndex((t) => t.type === reqType);
      if (idx === -1) return null;
      remaining.splice(idx, 1);
    }
    return remaining;
  }

  function getAvailableKans(hand, confirmedMelds) {
    if (confirmedMelds.length >= MAX_MELDS) return [];
    const handCounts = countTileTypes(hand);
    return KAN_MELDS.filter((kanDef) => {
      const need = countTileTypes(kanDef.tiles);
      return ALL_TILE_TYPES.every((t) => handCounts[t] >= need[t]);
    });
  }

  function getAvailableKakans(hand, confirmedMelds) {
    const handCounts = countTileTypes(hand);
    const seenFromIds = new Set();
    const options = [];
    for (let i = 0; i < confirmedMelds.length; i++) {
      const meld = confirmedMelds[i];
      if (!meld.upgradesTo || seenFromIds.has(meld.id)) continue;
      const toMeld = KAKAN_MELDS[meld.upgradesTo];
      if (!toMeld) continue;
      if (handCounts[toMeld.requiredTile] >= 1) {
        seenFromIds.add(meld.id);
        options.push({
          targetMeldIndex: i,
          fromMeld: meld,
          toMeld
        });
      }
    }
    return options;
  }

  function scoreThreeMeldsPartition(handMelds, confirmedMelds, remainingWallCount, isRinshan = false, isFirstDraw = false, doraType = null) {
    const allMelds = [...confirmedMelds, ...handMelds];
    let baseHan = 0;
    let doraCount = 0;
    const groupCounts = Object.create(null);
    const hasOsechinko = allMelds.some((m) => m.id === "OSECHINKO");

    for (const m of allMelds) {
      baseHan += m.han;
      const bg = getMeldBaseGroup(m.id);
      groupCounts[bg] = (groupCounts[bg] || 0) + 1;
      if (doraType) {
        for (const t of m.tiles) {
          if (t === doraType) doraCount += 1;
        }
      }
    }

    const bonuses = [];
    let nonDoraYakuHan = 0;
    let isSan = false;
    let sanBase = "";
    let sanName = "";
    let sanCutinText = "";
    let sanAudioKey = "";

    // Exclusive priority: 三〇〇 (6翻, strict exact same 3-tile meld x3) -> 〇〇一色 (2翻) -> 一盃口 (1翻, relaxed family group)
    if (
      allMelds.length === 3 &&
      allMelds[0].size === 3 &&
      allMelds[0].id === allMelds[1].id &&
      allMelds[1].id === allMelds[2].id &&
      SAN_ALLOWED_GROUPS.has(allMelds[0].id)
    ) {
      isSan = true;
      sanBase = allMelds[0].id;
      sanName = `三${sanBase}`;
      sanCutinText = `SAN-${sanBase}`;
      sanAudioKey = `san_${sanBase.toLowerCase()}`;
      bonuses.push({
        kind: "san",
        sanBase,
        tiles: allMelds[0].tiles.slice(),
        romaji: sanCutinText,
        han: 6,
        hanText: "6翻"
      });
      nonDoraYakuHan += 6;
    } else {
      let prefixTiles = null;
      let romajiTag = null;
      if (allMelds.every((m) => UN_ISSHOKU_IDS.has(m.id))) {
        prefixTiles = ["A", "D"];
        romajiTag = "UN";
      } else if (allMelds.every((m) => MAN_ISSHOKU_IDS.has(m.id))) {
        prefixTiles = ["B", "D"];
        romajiTag = "MAN";
      } else if (allMelds.every((m) => CHIN_ISSHOKU_IDS.has(m.id))) {
        prefixTiles = ["C", "D"];
        romajiTag = "CHIN";
      }

      if (prefixTiles) {
        bonuses.push({
          kind: "isshoku",
          prefixTiles,
          romaji: romajiTag,
          han: 2,
          hanText: "2翻"
        });
        nonDoraYakuHan += 2;
      } else {
        const hasIpeko = Object.values(groupCounts).some((cnt) => cnt >= 2);
        if (hasIpeko) {
          bonuses.push({
            kind: "ipeko",
            label: "一盃口",
            han: 1,
            hanText: "1翻"
          });
          nonDoraYakuHan += 1;
        }
      }
    }

    if (isRinshan) {
      bonuses.push({
        kind: "rinshan",
        label: "嶺上開花",
        han: 1,
        hanText: "1翻"
      });
      nonDoraYakuHan += 1;
    }

    if (remainingWallCount === 0 && !isRinshan) {
      bonuses.push({
        kind: "haitei",
        label: "海底摸月",
        han: 1,
        hanText: "1翻"
      });
      nonDoraYakuHan += 1;
    }

    if (doraCount > 0) {
      bonuses.push({
        kind: "dora",
        label: `ドラ（${doraCount}翻）`,
        doraType,
        doraCount,
        han: doraCount,
        hanText: `${doraCount}翻`
      });
    }

    const isTenho = Boolean(isFirstDraw);
    const nonDoraHan = baseHan + nonDoraYakuHan;
    const isValidWin = hasOsechinko || isTenho || nonDoraHan >= 1;
    let rankName;
    let totalPoints;
    let totalWallBonus;
    let isYakuman;
    const totalHan = nonDoraHan + doraCount;

    if (hasOsechinko) {
      bonuses.push({
        kind: "secret_yakuman",
        tiles: ["F", "G", "C", "D", "E"],
        label: "シークレット役満",
        romaji: "OSECHINKO",
        han: 0,
        hanText: "役満"
      });
      rankName = "役満";
      totalPoints = 36000;
      totalWallBonus = OSECHINKO_WALL_BONUS;
      isYakuman = true;
    } else if (isTenho) {
      bonuses.push({
        kind: "tenho",
        label: "天和（役満）",
        romaji: "TENHO",
        han: 0,
        hanText: "役満"
      });
      rankName = "役満";
      totalPoints = 36000;
      totalWallBonus = TENHO_WALL_BONUS;
      isYakuman = true;
    } else {
      const tier = evaluateHanTier(totalHan);
      rankName = tier.rankName;
      totalPoints = tier.points;
      totalWallBonus = tier.wallBonus;
      isYakuman = tier.isYakuman;
    }

    const isKazoeYakuman = !hasOsechinko && !isTenho && rankName === "数え役満";

    return {
      allMelds,
      bonuses,
      baseHan,
      nonDoraHan,
      isValidWin,
      doraCount,
      totalHan,
      rankName,
      totalPoints,
      totalWallBonus,
      isYakuman,
      isKazoeYakuman,
      isTenho,
      hasOsechinko,
      isSan,
      sanName,
      sanBase,
      sanCutinText,
      sanAudioKey
    };
  }

  function findWinEvaluationWithShapeCheck(hand, confirmedMelds, remainingWallCount, isRinshan = false, isFirstDraw = false, doraType = null) {
    const needed = MAX_MELDS - confirmedMelds.length;
    if (needed < 0 || hand.length !== needed * 3) {
      return { best: null, hasCompletedShape: false };
    }

    const counts = countTileTypes(hand);
    if (counts.G > 0) {
      return { best: null, hasCompletedShape: false };
    }

    const currentMelds = [];
    let best = null;
    let hasCompletedShape = false;

    function canSubtract(cnt, meldDef) {
      const req = countTileTypes(meldDef.tiles);
      for (const t of TILE_TYPES) {
        if (cnt[t] < req[t]) return false;
      }
      return true;
    }

    function search(startIdx, remainMelds) {
      if (remainMelds === 0) {
        hasCompletedShape = true;
        const candidate = scoreThreeMeldsPartition(
          currentMelds,
          confirmedMelds,
          remainingWallCount,
          isRinshan,
          isFirstDraw,
          doraType
        );
        if (!candidate.isValidWin) return;
        if (
          !best ||
          candidate.totalPoints > best.totalPoints ||
          (candidate.totalPoints === best.totalPoints && candidate.totalWallBonus > best.totalWallBonus) ||
          (candidate.totalPoints === best.totalPoints && candidate.totalWallBonus === best.totalWallBonus && candidate.totalHan > best.totalHan)
        ) {
          best = candidate;
        }
        return;
      }

      for (let i = startIdx; i < THREE_MELDS.length; i++) {
        const meldDef = THREE_MELDS[i];
        if (!canSubtract(counts, meldDef)) continue;
        for (const t of meldDef.tiles) counts[t]--;
        currentMelds.push(meldDef);
        search(i, remainMelds - 1);
        currentMelds.pop();
        for (const t of meldDef.tiles) counts[t]++;
      }
    }

    search(0, needed);
    return { best, hasCompletedShape };
  }

  function findBestWinEvaluation(hand, confirmedMelds, remainingWallCount, isRinshan = false, isFirstDraw = false, doraType = null) {
    return findWinEvaluationWithShapeCheck(hand, confirmedMelds, remainingWallCount, isRinshan, isFirstDraw, doraType).best;
  }

  function isHandTenpai(hand, confirmedMelds, remainingWallCount, doraType = null, isRinshan = false, isFirstDraw = false) {
    const needed = MAX_MELDS - confirmedMelds.length;
    if (needed <= 0) return false;

    if (hand.length === needed * 3) {
      if (findBestWinEvaluation(hand, confirmedMelds, remainingWallCount, isRinshan, isFirstDraw, doraType) !== null) {
        return true;
      }
      if (remainingWallCount <= 0) return false;
      const nextWall = Math.max(0, remainingWallCount - 1);
      const triedDiscard = new Set();
      for (let i = 0; i < hand.length; i++) {
        const dType = hand[i].type;
        if (triedDiscard.has(dType)) continue;
        triedDiscard.add(dType);
        const subHand = hand.slice(0, i).concat(hand.slice(i + 1));
        for (const waitType of TILE_TYPES) {
          const cand = [...subHand, { uid: -1, type: waitType }];
          if (findBestWinEvaluation(cand, confirmedMelds, nextWall, false, false, doraType) !== null) {
            return true;
          }
        }
      }
      return false;
    }

    if (hand.length === needed * 3 - 1) {
      if (remainingWallCount <= 0) return false;
      const nextWall = Math.max(0, remainingWallCount - 1);
      for (const waitType of TILE_TYPES) {
        const cand = [...hand, { uid: -1, type: waitType }];
        if (findBestWinEvaluation(cand, confirmedMelds, nextWall, false, false, doraType) !== null) {
          return true;
        }
      }
      return false;
    }

    return false;
  }

  const LogicAPI = {
    TILE_TYPES,
    ALL_TILE_TYPES,
    BASE_DECK_COUNTS,
    TILES,
    THREE_MELDS,
    KAN_MELDS,
    KAKAN_MELDS,
    UN_ISSHOKU_IDS,
    MAN_ISSHOKU_IDS,
    CHIN_ISSHOKU_IDS,
    MELD_BASE_GROUPS,
    SAN_ALLOWED_GROUPS,
    INITIAL_HAND_SIZE,
    INITIAL_WALL_SIZE,
    BASE_MAX_WALL_SIZE,
    MIN_MAX_WALL_SIZE,
    MAX_MELDS,
    OVERHEAL_POINTS_PER_TILE,
    SECRET_START_ROUND,
    SECRET_TILE_PROB,
    TENHO_WALL_BONUS,
    OSECHINKO_WALL_BONUS,
    OSECHINKO_MAX_WALL_BOOST,
    createTile,
    shuffleArray,
    countTileTypes,
    sortHand,
    getMeldBaseGroup,
    evaluateHanTier,
    buildShuffledBaseDeck,
    createRoundDeck,
    rollNkoDiceType,
    drawRandomTileOutsideWall,
    computeNextMaxWall,
    computeNextWallCount,
    computeOverhealBonus,
    removeTilesByType,
    getAvailableKans,
    getAvailableKakans,
    scoreThreeMeldsPartition,
    findWinEvaluationWithShapeCheck,
    findBestWinEvaluation,
    isHandTenpai
  };

  function registerGlobalLogicDebug(extra = {}) {
    if (typeof window !== "undefined") {
      window.__MAHJONG_LOGIC__ = {
        ...LogicAPI,
        ...extra
      };
    }
  }

  NS.Logic = {
    ...LogicAPI,
    registerGlobalLogicDebug
  };
})(window.NkoMahjong = window.NkoMahjong || {});
