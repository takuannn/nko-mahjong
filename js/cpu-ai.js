((NS) => {
  "use strict";

  /**
   * CPU Auto-Play AI ('balanced' strategy from balance simulator + G preservation for OSECHINKO).
   */

  const {
    TILE_TYPES,
    BASE_DECK_COUNTS,
    THREE_MELDS,
    KAN_MELDS,
    MAX_MELDS,
    countTileTypes
  } = NS.Logic;

  const MELD_VECS = THREE_MELDS.map((m) => countTileTypes(m.tiles));
  const KAN_VECS = KAN_MELDS.map((k) => ({ id: k.id, vec: countTileTypes(k.tiles) }));

  // Precompute all target 3-tile meld vector combinations for k in {0, 1, 2, 3}
  const TARGET_COMBOS = { 0: [countTileTypes([])], 1: [], 2: [], 3: [] };

  (function buildTargetCombos() {
    function gen(k, startIdx, acc) {
      if (k === 0) {
        const sumVec = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 };
        for (const v of acc) {
          for (const t of TILE_TYPES) sumVec[t] += v[t];
        }
        return [sumVec];
      }
      let res = [];
      for (let i = startIdx; i < MELD_VECS.length; i++) {
        res = res.concat(gen(k - 1, i, [...acc, MELD_VECS[i]]));
      }
      return res;
    }
    TARGET_COMBOS[1] = gen(1, 0, []);
    TARGET_COMBOS[2] = gen(2, 0, []);
    TARGET_COMBOS[3] = gen(3, 0, []);
  })();

  const deficitCache = new Map();

  function minDeficitAndUkeire(counts, needed) {
    if (needed <= 0) return { deficit: 0, ukeire: 0 };
    const key = `${needed}|${TILE_TYPES.map((t) => counts[t]).join(",")}`;
    if (deficitCache.has(key)) return deficitCache.get(key);

    let bestDef = 99;
    let ukeireSet = new Set();

    for (const vec of TARGET_COMBOS[needed]) {
      let d = 0;
      const neededTiles = [];
      for (const t of TILE_TYPES) {
        const diff = vec[t] - counts[t];
        if (diff > 0) {
          d += diff;
          neededTiles.push(t);
        }
      }
      if (d < bestDef) {
        bestDef = d;
        ukeireSet = new Set(neededTiles);
      } else if (d === bestDef) {
        for (const t of neededTiles) ukeireSet.add(t);
      }
    }

    let ukeire = 0;
    for (const t of ukeireSet) {
      ukeire += BASE_DECK_COUNTS[t] || 0;
    }

    const out = { deficit: bestDef, ukeire };
    deficitCache.set(key, out);
    return out;
  }

  function compareTuples(a, b) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
  }

  /**
   * Select Kan / Kakan action aggressively (prioritizes OSECHINKO above all else).
   */
  function chooseKanAction(hand, confirmedMelds, kanActions) {
    if (!kanActions || kanActions.length === 0) return null;

    for (const act of kanActions) {
      if (act.meld && act.meld.id === "OSECHINKO") {
        return act;
      }
    }

    const cleanHand = hand.filter(Boolean);
    const baseCounts = countTileTypes(cleanHand);
    let bestKey = null;
    let bestAct = kanActions[0];

    for (const act of kanActions) {
      const c = { ...baseCounts };
      let newMeldsLen = confirmedMelds.length;
      if (act.kind === "kakan") {
        const req = act.toMeld.requiredTile || "F";
        c[req] = Math.max(0, c[req] - 1);
      } else {
        for (const t of act.meld.tiles) {
          c[t] = Math.max(0, c[t] - 1);
        }
        newMeldsLen += 1;
      }

      const needed = Math.max(0, MAX_MELDS - newMeldsLen);
      const { deficit, ukeire } = minDeficitAndUkeire(c, needed);
      const pri = act.kind === "kakan" ? 1 : 0;
      const key = [pri, -deficit, ukeire, act.meld.han || 0];

      if (!bestKey || compareTuples(key, bestKey) > 0) {
        bestKey = key;
        bestAct = act;
      }
    }

    return bestAct;
  }

  /**
   * Choose discard tile UID maximizing wait acceptance (ukeire) and preserving OCHINKO route when holding secret G.
   */
  function chooseDiscardUid(hand, confirmedMelds, doraType) {
    const cleanHand = hand.filter(Boolean);
    if (cleanHand.length === 0) return null;

    const counts = countTileTypes(cleanHand);
    const needed = Math.max(0, MAX_MELDS - confirmedMelds.length);

    const hasOchinkoMeld = confirmedMelds.some((m) => m.id === "OCHINKO");
    const canStillFormOchinko = confirmedMelds.length < MAX_MELDS;
    const keepSecretG = counts.G > 0 && (hasOchinkoMeld || canStillFormOchinko);

    // If holding G when it can no longer upgrade OCHINKO, discard G immediately
    if (counts.G > 0 && !keepSecretG) {
      const gTile = cleanHand.find((t) => t.type === "G");
      if (gTile) return gTile.uid;
    }

    const presentTypes = [...new Set(cleanHand.map((t) => t.type))];
    const candidateTypes = (keepSecretG && presentTypes.length > 1)
      ? presentTypes.filter((t) => t !== "G")
      : presentTypes;

    let bestKey = null;
    let bestType = candidateTypes[0];

    for (const dType of candidateTypes) {
      const c = { ...counts };
      c[dType] -= 1;

      const { deficit, ukeire } = minDeficitAndUkeire(c, needed);
      let kanBonus = 0;
      if (confirmedMelds.length < MAX_MELDS) {
        for (const k of KAN_VECS) {
          let kdef = 0;
          for (const t of TILE_TYPES) {
            const diff = k.vec[t] - c[t];
            if (diff > 0) kdef += diff;
          }
          if (kdef === 0) kanBonus += 50;
          else if (kdef === 1) kanBonus += 6;

          if (keepSecretG && k.id === "OCHINKO") {
            if (kdef === 0) kanBonus += 80;
            else if (kdef === 1) kanBonus += 18;
          }
        }
      }

      const doraPen = (doraType && dType === doraType) ? 0 : 1;
      const key = [-deficit, ukeire, kanBonus, doraPen];
      if (!bestKey || compareTuples(key, bestKey) > 0) {
        bestKey = key;
        bestType = dType;
      }
    }

    const chosen = cleanHand.find((t) => t.type === bestType) || cleanHand[0];
    return chosen.uid;
  }

  NS.CpuAI = {
    chooseKanAction,
    chooseDiscardUid
  };
})(window.NkoMahjong = window.NkoMahjong || {});
