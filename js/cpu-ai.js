((NS) => {
  "use strict";

  /**
   * CPU Auto-Play AI ('balanced' strategy from balance simulator + G preservation for OSECHINKO).
   */

  const {
    ALL_TILE_TYPES,
    BASE_DECK_COUNTS,
    THREE_MELDS,
    KAN_MELDS,
    MAX_MELDS,
    countTileTypes
  } = NS.Logic;

  const MELD_ENTRIES = THREE_MELDS.map((m) => ({
    id: m.id,
    vec: countTileTypes(m.tiles),
    isOsechi: m.id === "OSECHI"
  }));
  const KAN_VECS = KAN_MELDS.map((k) => ({ id: k.id, vec: countTileTypes(k.tiles) }));

  // Precompute all target 3-tile meld vector combinations for k in {0, 1, 2, 3}
  // OSECHI is capped at max 1 per hand and filtered out dynamically when G is absent.
  const TARGET_COMBOS = { 0: [{ vec: countTileTypes([]), usesOsechi: false }], 1: [], 2: [], 3: [] };

  (function buildTargetCombos() {
    function gen(k, startIdx, acc, usedOsechi) {
      if (k === 0) {
        const sumVec = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 };
        for (const item of acc) {
          for (const t of ALL_TILE_TYPES) sumVec[t] += item.vec[t];
        }
        return [{ vec: sumVec, usesOsechi: usedOsechi }];
      }
      let res = [];
      for (let i = startIdx; i < MELD_ENTRIES.length; i++) {
        const entry = MELD_ENTRIES[i];
        if (entry.isOsechi && usedOsechi) continue;
        res = res.concat(gen(k - 1, i, [...acc, entry], usedOsechi || entry.isOsechi));
      }
      return res;
    }
    TARGET_COMBOS[1] = gen(1, 0, [], false);
    TARGET_COMBOS[2] = gen(2, 0, [], false);
    TARGET_COMBOS[3] = gen(3, 0, [], false);
  })();

  const deficitCache = new Map();

  function minDeficitAndUkeire(counts, needed) {
    if (needed <= 0) return { deficit: 0, ukeire: 0 };
    const key = `${needed}|${ALL_TILE_TYPES.map((t) => counts[t]).join(",")}`;
    if (deficitCache.has(key)) return deficitCache.get(key);

    const hasG = (counts.G || 0) > 0;
    let bestDef = 99;
    let ukeireSet = new Set();

    for (const target of TARGET_COMBOS[needed]) {
      if (!hasG && target.usesOsechi) continue;
      const vec = target.vec;
      let d = 0;
      const neededTiles = [];
      for (const t of ALL_TILE_TYPES) {
        const diff = vec[t] - (counts[t] || 0);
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
   * Select Kan / Kakan / Direct-OSECHINKO action aggressively (prioritizes OSECHINKO > OCHINKO and preserves F while holding G).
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
    const holdingG = baseCounts.G > 0;
    const hasOchinko = confirmedMelds.some((m) => m.id === "OCHINKO");

    let candidateActions = kanActions;
    if (holdingG && !hasOchinko) {
      const ochinkoAct = kanActions.find((act) => act.kind === "kan" && act.meld && act.meld.id === "OCHINKO");
      if (ochinkoAct) {
        return ochinkoAct;
      }
      // Preserve F for OCHINKO / OSECHI by avoiding other F-consuming Kan/Kakan
      candidateActions = kanActions.filter((act) => {
        if (act.kind === "kakan") {
          return (act.toMeld && act.toMeld.requiredTile) !== "F";
        }
        return !(act.meld && Array.isArray(act.meld.tiles) && act.meld.tiles.includes("F"));
      });
      if (candidateActions.length === 0) {
        return null;
      }
    }

    let bestKey = null;
    let bestAct = candidateActions[0];

    for (const act of candidateActions) {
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
   * Choose discard tile UID maximizing wait acceptance (ukeire), keeping G for OCHINKO/OSECHI unless low wall triggers retreat.
   */
  function chooseDiscardUid(hand, confirmedMelds, doraType, remainingWallCount = null) {
    const cleanHand = hand.filter(Boolean);
    if (cleanHand.length === 0) return null;

    const counts = countTileTypes(cleanHand);
    const needed = Math.max(0, MAX_MELDS - confirmedMelds.length);

    const hasOchinkoMeld = confirmedMelds.some((m) => m.id === "OCHINKO");
    const canStillFormOchinko = confirmedMelds.length < MAX_MELDS;
    const lowWallRetreat = typeof remainingWallCount === "number" && remainingWallCount <= 5;
    const keepSecretG = counts.G > 0 && (hasOchinkoMeld || (canStillFormOchinko && !lowWallRetreat));

    // If holding G when neither OCHINKO upgrade nor another meld slot is possible, discard G immediately
    if (counts.G > 0 && !hasOchinkoMeld && !canStillFormOchinko) {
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
          for (const t of ALL_TILE_TYPES) {
            const diff = (k.vec[t] || 0) - (c[t] || 0);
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
