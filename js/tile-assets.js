((NS) => {
  "use strict";

  /**
   * Balanced geometric kamon tile glyphs, realistic Mahjong tile palette (orange backs, carved faces),
   * unified 2D SVG helpers (non-English labels for UI), and high-DPI 3D face + bump map textures.
   */

  const GLYPH_PATHS = {
    A: "M 60.0 12.8 L 69.5 26.8 L 60.0 40.8 L 50.5 26.8 Z M 32.7 42.8 L 88.2 43.0 L 101.0 65.8 L 80.8 101.7 L 39.3 101.3 L 33.8 91.5 L 74.7 91.2 L 89.0 66.2 L 81.7 53.2 L 38.5 53.2 L 32.2 65.0 L 19.8 65.0 Z",
    B: "M 54.2 20.8 L 66.0 20.8 L 66.0 30.7 L 88.8 30.7 L 94.2 40.0 L 94.2 41.0 L 66.0 41.0 L 66.3 50.3 L 100.0 50.3 L 105.5 60.3 L 66.3 60.3 L 66.0 69.5 L 99.8 69.5 L 94.5 79.8 L 66.0 79.8 L 66.0 99.3 L 37.3 99.3 L 20.3 69.5 L 54.2 69.5 L 54.2 60.3 L 24.8 60.7 L 14.7 59.7 L 20.3 50.3 L 54.2 50.3 L 54.2 41.0 L 26.0 41.0 L 31.8 30.7 L 54.2 30.7 Z M 38.3 79.8 L 43.2 89.0 L 54.2 89.0 L 54.2 79.8 Z",
    C: "M 51.3 19.3 L 63.0 19.3 L 63.0 39.7 L 92.8 39.7 L 98.3 49.3 L 98.3 50.2 L 63.0 50.2 L 63.0 60.0 L 104.2 60.0 L 81.2 100.8 L 33.5 100.8 L 27.7 91.0 L 75.2 90.5 L 86.5 71.2 L 51.3 70.5 L 51.3 50.2 L 16.0 50.2 L 21.8 39.7 L 51.3 39.7 Z",
    D: "M 64.2 18.2 L 76.3 18.5 L 55.3 55.2 L 82.8 55.5 L 62.3 91.5 L 78.3 91.5 L 91.7 68.2 L 97.7 79.2 L 84.7 102.0 L 44.3 102.0 L 65.3 65.8 L 49.3 65.0 L 28.3 100.8 L 22.5 90.0 Z",
    E: "M 39.3 24.2 L 81.2 24.2 L 101.0 58.8 L 89.0 59.2 L 75.3 34.5 L 33.5 34.5 Z M 19.2 60.8 L 31.5 60.8 L 45.3 85.7 L 87.2 85.8 L 81.3 96.0 L 39.3 96.0 Z",
    F: "M 86.5 11.8 L 96.5 25.0 L 86.5 38.2 L 76.5 25.0 Z M 94.5 40.3 L 99.7 49.3 L 99.8 50.7 L 66.0 50.7 L 66.0 59.8 L 105.5 59.8 L 83.7 98.7 L 82.8 99.5 L 76.8 89.0 L 87.8 70.2 L 66.0 70.2 L 66.0 99.3 L 37.3 99.3 L 14.7 60.2 L 54.2 59.8 L 54.2 50.7 L 20.3 50.7 L 26.0 40.3 L 54.2 40.3 L 54.2 20.8 L 66.0 20.8 L 66.0 40.3 Z M 32.7 70.2 L 43.2 89.0 L 54.2 89.0 L 54.2 70.2 Z",
    G: "M 54.2 25.2 L 65.8 25.2 L 54.8 45.0 L 77.5 45.0 L 83.2 34.8 L 94.7 34.8 L 89.5 45.0 L 100.7 45.0 L 106.2 54.3 L 103.7 54.8 L 83.5 55.0 L 72.0 75.2 L 65.8 65.8 L 71.3 55.2 L 48.8 55.2 L 37.7 73.8 L 37.8 76.5 L 42.7 84.7 L 88.8 84.7 L 83.7 95.0 L 37.0 95.0 L 25.5 75.7 L 36.8 55.2 L 14.0 55.2 L 19.7 45.0 L 42.8 45.0 Z"
  };

  // Muted Japanese-modern matte palette (D=#735D78, F=#9A6B16 deep amber for crisp contrast)
  const TILE_COLORS = {
    A: "#7A5C4D",
    B: "#A84A4A",
    C: "#4A6680",
    D: "#735D78",
    E: "#55755F",
    F: "#9A6B16",
    G: "#5E4010"
  };

  const MONOTONE_TILE_COLORS = {
    A: "#332924",
    B: "#472222",
    C: "#222E3A",
    D: "#332936",
    E: "#243329",
    F: "#453112",
    G: "#5E4010"
  };

  // Clean matte-white/ivory front + traditional orange back; Dora = subtle pale crimson aura; Rinshan = matte dusty cyan
  const TILE_BODY_PALETTE = {
    normal: {
      faceTop: "#FAF8F3",
      faceBottom: "#EFECE3",
      side: "#E8E3D8",
      back: "#C96E1E",
      rinshanBack: "#6FA8BA"
    },
    dora: {
      faceTop: "#FBF1F0",
      faceBottom: "#F2DFDC",
      side: "#EAD4D1",
      back: "#C96E1E",
      rinshanBack: "#6FA8BA"
    },
    gold: {
      faceTop: "#F3E2AC",
      faceMid: "#CFA952",
      faceBottom: "#A87F2E",
      side: "#B58D38",
      back: "#9A6C1B",
      rinshanBack: "#6FA8BA"
    }
  };

  const TILE_SKINS = {
    normal: {
      id: "normal",
      name: "DEFAULT",
      unlockLabel: "",
      normal: {
        faceTop: "#FAF8F3",
        faceBottom: "#EFECE3",
        side: "#E8E3D8",
        back: "#C96E1E",
        glyphColor: null,
        roughness: 0.80,
        metalness: 0.01,
        faceRoughness: 0.84,
        faceMetalness: 0.01,
        darkFace: false,
        metallic: false
      },
      rinshan: {
        faceTop: "#FAF8F3",
        faceBottom: "#EFECE3",
        side: "#E8E3D8",
        back: "#6FA8BA",
        glyphColor: null,
        roughness: 0.80,
        metalness: 0.01,
        faceRoughness: 0.84,
        faceMetalness: 0.01,
        darkFace: false,
        metallic: false
      }
    },
    monotone: {
      id: "monotone",
      name: "MONOTONE",
      unlockLabel: "REACH ROUND 20",
      normal: {
        faceTop: "#F8F8F8",
        faceBottom: "#ECECEC",
        side: "#E2E4E6",
        back: "#2C3035",
        glyphColor: null,
        glyphColorMap: MONOTONE_TILE_COLORS,
        roughness: 0.78,
        metalness: 0.02,
        faceRoughness: 0.80,
        faceMetalness: 0.02,
        darkFace: false,
        metallic: false
      },
      rinshan: {
        faceTop: "#EDE4D3",
        faceBottom: "#E2D5BE",
        side: "#DDD0B8",
        back: "#7A6348",
        glyphColor: null,
        glyphColorMap: MONOTONE_TILE_COLORS,
        roughness: 0.78,
        metalness: 0.02,
        faceRoughness: 0.80,
        faceMetalness: 0.02,
        darkFace: false,
        metallic: false
      }
    },
    gold: {
      id: "gold",
      name: "GOLD",
      unlockLabel: "FIND SECRET YAKUMAN",
      normal: {
        faceTop: "#F3E2AC",
        faceMid: "#CFA952",
        faceBottom: "#A87F2E",
        side: "#B58D38",
        back: "#9A6C1B",
        glyphColor: "#5E4010",
        roughness: 0.45,
        metalness: 0.45,
        faceRoughness: 0.42,
        faceMetalness: 0.42,
        darkFace: false,
        metallic: true
      },
      rinshan: {
        faceTop: "#EAECEF",
        faceMid: "#DFE3E8",
        faceBottom: "#D4D8DF",
        side: "#CFD4DC",
        back: "#C8CDD4",
        glyphColor: "#3A424D",
        roughness: 0.42,
        metalness: 0.48,
        faceRoughness: 0.40,
        faceMetalness: 0.44,
        darkFace: false,
        metallic: true
      }
    },
    black_gold: {
      id: "black_gold",
      name: "BLACK GOLD",
      unlockLabel: "COMPLETE ALL YAKU",
      normal: {
        faceTop: "#14171B",
        faceMid: "#1D2127",
        faceBottom: "#262B32",
        side: "#1E2228",
        back: "#101216",
        glyphColor: "#E8C56E",
        roughness: 0.40,
        metalness: 0.55,
        faceRoughness: 0.38,
        faceMetalness: 0.52,
        darkFace: true,
        metallic: true
      },
      rinshan: {
        faceTop: "#14171B",
        faceMid: "#1D2127",
        faceBottom: "#262B32",
        side: "#1E2228",
        back: "#101216",
        glyphColor: "#DCE3EC",
        roughness: 0.40,
        metalness: 0.55,
        faceRoughness: 0.38,
        faceMetalness: 0.52,
        darkFace: true,
        metallic: true
      }
    }
  };

  let activeSkinId = "normal";

  function getSkinConfig(skinId = activeSkinId) {
    return TILE_SKINS[skinId] || TILE_SKINS.normal;
  }

  function getActiveSkin() {
    return activeSkinId;
  }

  function setActiveSkin(skinId) {
    activeSkinId = TILE_SKINS[skinId] ? skinId : "normal";
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.dataset.tileSkin = activeSkinId;
    }
    return activeSkinId;
  }

  function injectTileSvgDefs() {
    if (document.getElementById("tileSvgDefs")) return;
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.id = "tileSvgDefs";
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;";

    const defs = document.createElementNS(svgNS, "defs");
    defs.innerHTML = `
      <linearGradient id="glyphGradG" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#6B4B10" />
        <stop offset="55%" stop-color="#563B0C" />
        <stop offset="100%" stop-color="#3E2806" />
      </linearGradient>
      <linearGradient id="glyphGoldMetallic" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#F5E6B3" />
        <stop offset="50%" stop-color="#C8A04B" />
        <stop offset="100%" stop-color="#8C6824" />
      </linearGradient>
      <linearGradient id="glyphBlackGoldRuby" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#C97878" />
        <stop offset="52%" stop-color="#9E4444" />
        <stop offset="100%" stop-color="#6B2828" />
      </linearGradient>
      <linearGradient id="glyphBlackGoldSapphire" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#84A3BD" />
        <stop offset="52%" stop-color="#517491" />
        <stop offset="100%" stop-color="#314D66" />
      </linearGradient>
    `;
    svg.appendChild(defs);

    for (const [type, d] of Object.entries(GLYPH_PATHS)) {
      const sym = document.createElementNS(svgNS, "symbol");
      sym.id = `tile-glyph-${type}`;
      sym.setAttribute("viewBox", "0 0 120 120");
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("fill-rule", "evenodd");
      path.setAttribute("d", d);
      if (type === "G") {
        path.setAttribute("fill", "url(#glyphGradG)");
        path.setAttribute("stroke", "url(#glyphGoldMetallic)");
        path.setAttribute("stroke-width", "1.6");
        path.setAttribute("stroke-linejoin", "miter");
      }
      sym.appendChild(path);
      svg.appendChild(sym);
    }

    document.body.prepend(svg);
  }

  function createTileGlyphSVG(type, className = "tile-glyph-svg") {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", "0 0 120 120");
    svg.setAttribute("aria-hidden", "true");
    const useEl = document.createElementNS(svgNS, "use");
    useEl.setAttribute("href", `#tile-glyph-${type}`);
    svg.appendChild(useEl);
    return svg;
  }

  function createTileElement(type, sizeClass = "tile-sm", extraClass = "", isDoraHighlight = false, isRinshanTile = false) {
    const classes = ["tile", `tile-${type}`, sizeClass];
    if (isDoraHighlight) classes.push("dora-tile");
    if (isRinshanTile) classes.push("rinshan-tile");
    if (extraClass) classes.push(extraClass);

    const el = document.createElement("div");
    el.className = classes.join(" ");
    el.dataset.tileType = type;

    if (type === "G") {
      const shimmer = document.createElement("span");
      shimmer.className = "tile-gold-shimmer";
      el.appendChild(shimmer);
    }

    const charSpan = document.createElement("span");
    charSpan.className = "tile-char";
    charSpan.appendChild(createTileGlyphSVG(type));
    el.appendChild(charSpan);
    return el;
  }

  function createSanLabelElement(tiles, tileSizeClass = "tile-xs") {
    const wrap = document.createElement("span");
    wrap.className = "yaku-san-wrap";

    const txt = document.createElement("span");
    txt.className = "san-prefix-text";
    txt.textContent = "san-";
    wrap.appendChild(txt);

    const icons = document.createElement("span");
    icons.className = "meld-tiles";
    for (const t of tiles) {
      icons.appendChild(createTileElement(t, tileSizeClass, "", false));
    }
    wrap.appendChild(icons);
    return wrap;
  }

  function createIsshokuLabelElement(prefixTiles, tileSizeClass = "tile-xs") {
    const wrap = document.createElement("span");
    wrap.className = "yaku-isshoku-wrap";

    const icons = document.createElement("span");
    icons.className = "meld-tiles";
    for (const t of prefixTiles) {
      icons.appendChild(createTileElement(t, tileSizeClass, "", false));
    }
    wrap.appendChild(icons);

    const txt = document.createElement("span");
    txt.className = "isshoku-suffix-text";
    txt.textContent = "-ITSU";
    wrap.appendChild(txt);
    return wrap;
  }

  /**
   * Monochrome crimson-red glyph silhouette SVG (no tile border/background) for result yaku rows.
   */
  function createRedSilhouetteSVG(type, className = "yaku-silhouette-svg") {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", "0 0 120 120");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("fill-rule", "evenodd");
    path.setAttribute("d", GLYPH_PATHS[type] || "");
    path.setAttribute("fill", "currentColor");
    svg.appendChild(path);
    return svg;
  }

  /**
   * Side-profile Mahjong tile mini SVG icon (warm orange back on top + ivory body below, matching 3D wall).
   */
  function createSideTileIconSVG(className = "side-tile-icon") {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", className);
    svg.setAttribute("viewBox", "0 0 28 20");
    svg.setAttribute("aria-hidden", "true");

    const skinNormal = getSkinConfig(activeSkinId).normal;

    const body = document.createElementNS(svgNS, "rect");
    body.setAttribute("class", "side-tile-body");
    body.setAttribute("x", "2");
    body.setAttribute("y", "7");
    body.setAttribute("width", "24");
    body.setAttribute("height", "11");
    body.setAttribute("rx", "2.5");
    body.setAttribute("fill", skinNormal.faceTop);
    body.setAttribute("stroke", skinNormal.darkFace ? "#474D57" : "#CFC8B8");
    body.setAttribute("stroke-width", "1");

    const back = document.createElementNS(svgNS, "rect");
    back.setAttribute("class", "side-tile-back");
    back.setAttribute("x", "2");
    back.setAttribute("y", "2");
    back.setAttribute("width", "24");
    back.setAttribute("height", "7");
    back.setAttribute("rx", "2.5");
    back.setAttribute("fill", skinNormal.back);

    const shine = document.createElementNS(svgNS, "line");
    shine.setAttribute("x1", "5");
    shine.setAttribute("y1", "4.2");
    shine.setAttribute("x2", "23");
    shine.setAttribute("y2", "4.2");
    shine.setAttribute("stroke", "rgba(255,255,255,0.42)");
    shine.setAttribute("stroke-width", "1.2");
    shine.setAttribute("stroke-linecap", "round");

    svg.append(body, back, shine);
    return svg;
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /**
   * Carved high-DPI front face texture canvas for 3D tiles.
   * Supports all unlocked skins (Normal + Rinshan variants) and Dora crimson aura.
   */
  function createTileFaceCanvas(type, isDora = false, isRinshanTile = false, skinId = activeSkinId) {
    const w = 256;
    const h = 340;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    const isSecretG = type === "G";
    const skin = getSkinConfig(skinId);
    const pal = isSecretG
      ? TILE_BODY_PALETTE.gold
      : (isRinshanTile ? skin.rinshan : skin.normal);

    if (pal.faceMid) {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, pal.faceTop);
      grad.addColorStop(0.5, pal.faceMid);
      grad.addColorStop(1, pal.faceBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (isDora && !isSecretG && skin.id === "normal") {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#FBF2F1");
      grad.addColorStop(0.5, "#F6E5E3");
      grad.addColorStop(1, "#EED7D4");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, pal.faceTop);
      grad.addColorStop(1, pal.faceBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    const isBlackGold = skin.id === "black_gold";
    const isGoldSkin = skin.id === "gold";

    if (isDora && !isSecretG) {
      if (isBlackGold) {
        // BLACK GOLD: no shimmer, no aura/glow; keep clean uniform dark inner border across all 4 states
        drawRoundedRectPath(ctx, 12, 12, w - 24, h - 24, 18);
        ctx.strokeStyle = "rgba(210, 218, 230, 0.14)";
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (isGoldSkin) {
        // GOLD: preserve pure gold / platinum silver surface; add thin enji or tetsukon border without glow/wash
        drawRoundedRectPath(ctx, 10, 10, w - 20, h - 20, 18);
        ctx.strokeStyle = isRinshanTile ? "#355678" : "#8A3030";
        ctx.lineWidth = 4;
        ctx.stroke();
      } else {
        const aura = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.16, w * 0.5, h * 0.5, h * 0.68);
        aura.addColorStop(0, "rgba(210, 48, 54, 0.03)");
        aura.addColorStop(1, pal.darkFace ? "rgba(224, 58, 64, 0.24)" : "rgba(205, 42, 48, 0.16)");
        ctx.fillStyle = aura;
        ctx.fillRect(0, 0, w, h);

        drawRoundedRectPath(ctx, 10, 10, w - 20, h - 20, 18);
        ctx.strokeStyle = "rgba(214, 52, 58, 0.55)";
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    } else {
      drawRoundedRectPath(ctx, 12, 12, w - 24, h - 24, 18);
      if (isBlackGold && !isSecretG) {
        ctx.strokeStyle = "rgba(210, 218, 230, 0.14)";
      } else {
        ctx.strokeStyle = pal.darkFace
          ? "rgba(232, 197, 110, 0.22)"
          : ((isSecretG || pal.metallic) ? "rgba(107, 75, 16, 0.24)" : "rgba(70, 56, 46, 0.10)");
      }
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    const gs = w * 0.84;
    const ox = (w - gs) * 0.5;
    const oy = (h - gs) * 0.5;
    const path2d = new Path2D(GLYPH_PATHS[type]);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(gs / 120, gs / 120);

    // 1) Lower lip catch-light
    ctx.save();
    ctx.translate(0, 1.35);
    if (isBlackGold && !isSecretG) {
      if (isDora && isRinshanTile) {
        ctx.fillStyle = "rgba(190, 212, 232, 0.20)";
      } else if (isDora) {
        ctx.fillStyle = "rgba(225, 175, 175, 0.20)";
      } else if (isRinshanTile) {
        ctx.fillStyle = "rgba(230, 240, 255, 0.22)";
      } else {
        ctx.fillStyle = "rgba(255, 240, 190, 0.20)";
      }
    } else {
      ctx.fillStyle = pal.darkFace
        ? "rgba(255, 240, 190, 0.20)"
        : ((isSecretG || pal.metallic) ? "rgba(255, 248, 210, 0.42)" : "rgba(255, 255, 255, 0.48)");
    }
    ctx.fill(path2d, "evenodd");
    ctx.restore();

    // 2) Deep upper wall shadow
    ctx.save();
    ctx.translate(0, -1.25);
    ctx.fillStyle = pal.darkFace ? "rgba(0, 0, 0, 0.70)" : "rgba(18, 12, 10, 0.34)";
    ctx.fill(path2d, "evenodd");
    ctx.restore();

    // 3) Carved ink fill
    if (isSecretG) {
      const fgGrad = ctx.createLinearGradient(0, 0, 120, 120);
      fgGrad.addColorStop(0, "#6B4B10");
      fgGrad.addColorStop(0.55, "#563B0C");
      fgGrad.addColorStop(1, "#3E2806");
      ctx.fillStyle = fgGrad;
      ctx.fill(path2d, "evenodd");
      const strokeGrad = ctx.createLinearGradient(0, 0, 120, 120);
      strokeGrad.addColorStop(0, "#F5E6B3");
      strokeGrad.addColorStop(1, "#8C6824");
      ctx.strokeStyle = strokeGrad;
      ctx.lineWidth = 1.6;
      ctx.stroke(path2d);
    } else if (isBlackGold && isDora) {
      const fgGrad = ctx.createLinearGradient(0, 0, 120, 120);
      if (isRinshanTile) {
        // Blued-Steel Metallic Ink (Rinshan + Dora)
        fgGrad.addColorStop(0.0, "#84A3BD");
        fgGrad.addColorStop(0.52, "#517491");
        fgGrad.addColorStop(1.0, "#314D66");
        ctx.strokeStyle = "rgba(18, 30, 44, 0.55)";
      } else {
        // Smoked-Garnet Metallic Ink (Normal + Dora)
        fgGrad.addColorStop(0.0, "#C97878");
        fgGrad.addColorStop(0.52, "#9E4444");
        fgGrad.addColorStop(1.0, "#6B2828");
        ctx.strokeStyle = "rgba(52, 16, 16, 0.55)";
      }
      ctx.fillStyle = fgGrad;
      ctx.fill(path2d, "evenodd");
      ctx.lineWidth = 1.6;
      ctx.stroke(path2d);
    } else if (isGoldSkin && isDora) {
      ctx.fillStyle = isRinshanTile ? "#2B4865" : "#7D2626";
      ctx.fill(path2d, "evenodd");
      ctx.strokeStyle = isRinshanTile ? "rgba(18, 32, 48, 0.42)" : "rgba(64, 16, 16, 0.40)";
      ctx.lineWidth = 1.6;
      ctx.stroke(path2d);
    } else {
      ctx.fillStyle = (pal.glyphColorMap && pal.glyphColorMap[type]) || pal.glyphColor || TILE_COLORS[type];
      ctx.fill(path2d, "evenodd");
      ctx.strokeStyle = (isBlackGold && isRinshanTile)
        ? "rgba(28, 34, 42, 0.55)"
        : (pal.darkFace ? "rgba(70, 48, 12, 0.45)" : "rgba(22, 16, 12, 0.38)");
      ctx.lineWidth = 1.6;
      ctx.stroke(path2d);
    }
    ctx.restore();

    return canvas;
  }

  /**
   * Grayscale height bump map (white = raised tile face, dark gray = engraved groove)
   * so 3D lighting produces genuine physical carving relief across the face.
   */
  function createTileBumpCanvas(type) {
    const w = 256;
    const h = 340;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    // Very soft edge bevel darkening around tile face perimeter
    drawRoundedRectPath(ctx, 10, 10, w - 20, h - 20, 18);
    ctx.strokeStyle = "#e6e6e6";
    ctx.lineWidth = 4;
    ctx.stroke();

    const gs = w * 0.84;
    const ox = (w - gs) * 0.5;
    const oy = (h - gs) * 0.5;
    const path2d = new Path2D(GLYPH_PATHS[type]);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(gs / 120, gs / 120);
    ctx.shadowColor = "#303030";
    ctx.shadowBlur = 3.5;
    ctx.fillStyle = "#242424";
    ctx.fill(path2d, "evenodd");
    ctx.restore();

    return canvas;
  }

  function createDiceFaceCanvas(type, skinId = activeSkinId) {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    const pal = getSkinConfig(skinId).normal;
    const grad = ctx.createLinearGradient(0, 0, size, size);
    if (pal.faceMid) {
      grad.addColorStop(0, pal.faceTop);
      grad.addColorStop(0.5, pal.faceMid);
      grad.addColorStop(1, pal.faceBottom);
    } else {
      grad.addColorStop(0, pal.faceTop);
      grad.addColorStop(1, pal.faceBottom);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = pal.darkFace ? "rgba(232, 197, 110, 0.28)" : "rgba(85, 76, 65, 0.24)";
    ctx.lineWidth = 5;
    ctx.strokeRect(12, 12, size - 24, size - 24);

    const gs = size * 0.78;
    const ox = (size - gs) * 0.5;
    const oy = (size - gs) * 0.5;
    const path2d = new Path2D(GLYPH_PATHS[type]);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(gs / 120, gs / 120);
    ctx.fillStyle = (pal.glyphColorMap && pal.glyphColorMap[type]) || pal.glyphColor || TILE_COLORS[type];
    ctx.fill(path2d, "evenodd");
    ctx.restore();

    return canvas;
  }

  NS.TileAssets = {
    GLYPH_PATHS,
    TILE_COLORS,
    MONOTONE_TILE_COLORS,
    TILE_BODY_PALETTE,
    TILE_SKINS,
    getSkinConfig,
    getActiveSkin,
    setActiveSkin,
    injectTileSvgDefs,
    createTileGlyphSVG,
    createTileElement,
    createRedSilhouetteSVG,
    createSanLabelElement,
    createIsshokuLabelElement,
    createSideTileIconSVG,
    createTileFaceCanvas,
    createTileBumpCanvas,
    createDiceFaceCanvas
  };
})(window.NkoMahjong = window.NkoMahjong || {});
