((NS) => {
  "use strict";

  /**
   * 3D Mahjong Tabletop Renderer (Three.js r149 UMD).
   * - Analytical frustum camera fitting for both desktop landscape and mobile portrait/landscape viewports.
   * - Adaptive table layout per orientation so hand, discards, and bottom-right vertical kan melds never clip.
   * - Authentic Mahjong tile geometry: rounded bevelled 2-piece ExtrudeGeometry (ivory/dora front + orange back) + carved bumpMap face.
   */

  const {
    TILE_BODY_PALETTE,
    createTileFaceCanvas,
    createTileBumpCanvas
  } = NS.TileAssets;

  const TILE_W = 1.18;
  const TILE_H = 1.60;
  const TILE_D = 0.86;
  const STAND_TILT_X = -Math.PI * 0.34; // ~28.8 deg above table horizontal -> faces camera cleanly
  const CAMERA_ELEV_RAD = (50 * Math.PI) / 180;

  const FELT_TEXTURE_SIZE = 512;

  function applySRGB(THREE, tex) {
    if ("SRGBColorSpace" in THREE) {
      tex.colorSpace = THREE.SRGBColorSpace;
    } else if ("sRGBEncoding" in THREE) {
      tex.encoding = THREE.sRGBEncoding;
    }
  }

  function createRoundedRectShape(THREE, width, height, radius) {
    const hw = width * 0.5;
    const hh = height * 0.5;
    const r = Math.min(radius, hw * 0.45, hh * 0.45);
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    return shape;
  }

  function createTileGeometries(THREE) {
    const bevelSize = 0.06;
    const bevelThick = 0.065;
    const innerW = TILE_W - bevelSize * 2;
    const innerH = TILE_H - bevelSize * 2;
    const cornerR = 0.10;
    const innerShape = createRoundedRectShape(THREE, innerW, innerH, cornerR);

    const frontInnerDepth = 0.585 - bevelThick * 2;
    const frontGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: frontInnerDepth,
      bevelEnabled: true,
      bevelThickness: bevelThick,
      bevelSize,
      bevelSegments: 4,
      curveSegments: 6
    });
    frontGeo.translate(0, 0, (TILE_D * 0.5) - (frontInnerDepth + bevelThick));

    const backInnerDepth = 0.275 - bevelThick * 2;
    const backGeo = new THREE.ExtrudeGeometry(innerShape, {
      depth: backInnerDepth,
      bevelEnabled: true,
      bevelThickness: bevelThick,
      bevelSize,
      bevelSegments: 4,
      curveSegments: 6
    });
    backGeo.translate(0, 0, -(TILE_D * 0.5) + bevelThick);

    const faceGeo = new THREE.ShapeGeometry(innerShape, 6);
    const pos = faceGeo.attributes.position;
    const uv = faceGeo.attributes.uv;
    const hw = innerW * 0.5;
    const hh = innerH * 0.5;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + hw) / innerW, (pos.getY(i) + hh) / innerH);
    }
    uv.needsUpdate = true;
    faceGeo.translate(0, 0, TILE_D * 0.5 + 0.002);

    return { frontGeo, backGeo, faceGeo };
  }

  function createMatteFeltTexture(THREE) {
    const canvas = document.createElement("canvas");
    canvas.width = FELT_TEXTURE_SIZE;
    canvas.height = FELT_TEXTURE_SIZE;
    const ctx = canvas.getContext("2d");

    const rad = ctx.createRadialGradient(
      FELT_TEXTURE_SIZE * 0.5,
      FELT_TEXTURE_SIZE * 0.45,
      FELT_TEXTURE_SIZE * 0.08,
      FELT_TEXTURE_SIZE * 0.5,
      FELT_TEXTURE_SIZE * 0.5,
      FELT_TEXTURE_SIZE * 0.68
    );
    rad.addColorStop(0, "#15362c");
    rad.addColorStop(0.55, "#0d231d");
    rad.addColorStop(1, "#06120e");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, FELT_TEXTURE_SIZE, FELT_TEXTURE_SIZE);

    let seed = 1337;
    for (let i = 0; i < 16000; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const x = seed % FELT_TEXTURE_SIZE;
      const y = (seed >>> 10) % FELT_TEXTURE_SIZE;
      const light = (seed & 1) === 0;
      ctx.fillStyle = light ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.03)";
      ctx.fillRect(x, y, 1, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    applySRGB(THREE, tex);
    tex.anisotropy = 4;
    return tex;
  }

  class TableRenderer3D {
    constructor() {
      this.THREE = null;
      this.container = null;
      this.callbacks = {};

      this.scene = null;
      this.camera = null;
      this.renderer = null;
      this.tableGroup = null;
      this.handGroup = null;
      this.discardGroup = null;
      this.meldGroup = null;

      this.tileGeos = null;
      this.materialCache = new Map();
      this.bumpTexCache = new Map();
      this.bodyMatCache = new Map();

      this.raycaster = null;
      this.pointerNDC = null;
      this.handMeshes = [];
      this.handPosCache = new Map();
      this.lastDiscardedStartPos = null;
      this.hoveredUid = null;
      this.touchSelectedUid = null;
      this.interactive = false;
      this.prevDiscardCount = 0;
      this.tileFlights = [];

      this.isPortrait = false;
      this.lastViewState = null;

      this.baseCamPos = { x: 0.45, y: 11.4, z: 9.6 };
      this.baseCamTarget = { x: 0.45, y: 0.0, z: 1.25 };
      this.shakeTimeLeft = 0;

      this.rafId = null;
      this.lastTime = 0;
      this.disposed = false;

      this._onResize = this._handleResize.bind(this);
      this._onPointerMove = this._handlePointerMove.bind(this);
      this._onPointerDown = this._handlePointerDown.bind(this);
      this._onPointerLeave = this._handlePointerLeave.bind(this);
      this._tick = this._animate.bind(this);
    }

    async init(container, callbacks = {}) {
      this.container = container;
      this.callbacks = callbacks;

      if (!window.THREE) {
        throw new Error("THREE not available");
      }
      this.THREE = window.THREE;

      this._setupScene();
      this._bindEvents();
      this._handleResize();

      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this._tick);
    }

    isPhysicsAvailable() {
      return false;
    }

    _setupScene() {
      const THREE = this.THREE;
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x040b09);

      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera = new THREE.PerspectiveCamera(44, w / Math.max(1, h), 0.1, 140);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if ("SRGBColorSpace" in THREE && "outputColorSpace" in this.renderer) {
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      } else if ("sRGBEncoding" in THREE && "outputEncoding" in this.renderer) {
        this.renderer.outputEncoding = THREE.sRGBEncoding;
      }
      this.renderer.toneMapping = THREE.LinearToneMapping;
      this.renderer.toneMappingExposure = 1.0;

      this.container.innerHTML = "";
      this.container.appendChild(this.renderer.domElement);

      const ambient = new THREE.AmbientLight(0xeef4f0, 0.56);
      this.scene.add(ambient);

      const spot = new THREE.SpotLight(0xfafcff, 1.95, 50, Math.PI * 0.44, 0.62, 1.0);
      spot.position.set(0.0, 15.5, 2.5);
      spot.target.position.set(0.0, 0.0, 1.0);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 4;
      spot.shadow.camera.far = 30;
      spot.shadow.bias = -0.0005;
      this.scene.add(spot);
      this.scene.add(spot.target);

      const frontFill = new THREE.DirectionalLight(0xffffff, 0.62);
      frontFill.position.set(0.4, 7.5, 11.0);
      this.scene.add(frontFill);

      this.tableGroup = new THREE.Group();
      this.scene.add(this.tableGroup);

      const feltTex = createMatteFeltTexture(THREE);
      const feltGeo = new THREE.BoxGeometry(19.2, 0.4, 15.2);
      const feltMat = new THREE.MeshStandardMaterial({
        map: feltTex,
        roughness: 0.96,
        metalness: 0.02
      });
      const feltMesh = new THREE.Mesh(feltGeo, feltMat);
      feltMesh.position.y = -0.2;
      feltMesh.receiveShadow = true;
      this.tableGroup.add(feltMesh);

      const rimMat = new THREE.MeshStandardMaterial({
        color: 0x111816,
        roughness: 0.88,
        metalness: 0.06
      });
      const rimBars = [
        { size: [20.4, 0.62, 0.6], pos: [0, -0.02, -7.9] },
        { size: [20.4, 0.62, 0.6], pos: [0, -0.02, 7.9] },
        { size: [0.6, 0.62, 15.2], pos: [-9.9, -0.02, 0] },
        { size: [0.6, 0.62, 15.2], pos: [9.9, -0.02, 0] }
      ];
      for (const r of rimBars) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(...r.size), rimMat);
        m.position.set(...r.pos);
        m.receiveShadow = true;
        this.tableGroup.add(m);
      }

      this.handGroup = new THREE.Group();
      this.discardGroup = new THREE.Group();
      this.meldGroup = new THREE.Group();
      this.scene.add(this.handGroup);
      this.scene.add(this.discardGroup);
      this.scene.add(this.meldGroup);

      this.tileGeos = createTileGeometries(THREE);

      this.raycaster = new THREE.Raycaster();
      this.pointerNDC = new THREE.Vector2(-99, -99);
    }

    _bindEvents() {
      window.addEventListener("resize", this._onResize);
      window.addEventListener("orientationchange", this._onResize);
      const domEl = this.renderer.domElement;
      domEl.addEventListener("pointermove", this._onPointerMove);
      domEl.addEventListener("pointerdown", this._onPointerDown);
      domEl.addEventListener("pointerleave", this._onPointerLeave);
    }

    /**
     * Analytical frustum camera solver: computes exact camera distance D so the full board width
     * and depth always fit inside both ultra-narrow mobile portrait and wide desktop viewports.
     */
    _handleResize() {
      if (!this.renderer || !this.camera || !this.container) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      const aspect = w / Math.max(1, h);

      const prevPortrait = this.isPortrait;
      this.isPortrait = aspect < 1.0;

      const fov = this.isPortrait ? 48 : 44;
      this.camera.fov = fov;
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();

      const targetX = this.isPortrait ? 0.0 : 0.45;
      const targetZ = this.isPortrait ? 0.70 : 1.25;
      const reqHalfW = this.isPortrait ? 6.35 : 8.45;
      const reqHalfH = this.isPortrait ? 6.60 : 5.80;

      const dirY = Math.sin(CAMERA_ELEV_RAD);
      const dirZ = Math.cos(CAMERA_ELEV_RAD);
      const tanHalfV = Math.tan((fov * Math.PI) / 360);
      const tanHalfH = Math.max(0.12, tanHalfV * aspect);

      const deltaHand = (5.05 - targetZ) * dirZ;
      const distW = (reqHalfW / tanHalfH) + deltaHand;
      const distH = reqHalfH / tanHalfV;
      const dist = Math.max(distW, distH, 14.5);

      this.baseCamTarget = { x: targetX, y: 0.0, z: targetZ };
      this.baseCamPos = {
        x: targetX,
        y: dist * dirY,
        z: targetZ + dist * dirZ
      };
      this.camera.position.set(this.baseCamPos.x, this.baseCamPos.y, this.baseCamPos.z);
      this.camera.lookAt(this.baseCamTarget.x, this.baseCamTarget.y, this.baseCamTarget.z);

      this.renderer.setSize(w, h);

      if (prevPortrait !== this.isPortrait && this.lastViewState) {
        this.syncState({ ...this.lastViewState, animateDrawUid: null });
      }
    }

    _updatePointerNDC(clientX, clientY) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointerNDC.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      this.pointerNDC.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }

    _resolveHandGroup(obj) {
      let cur = obj;
      while (cur && cur.parent && cur.parent !== this.handGroup) {
        cur = cur.parent;
      }
      return cur && cur.userData && cur.userData.uid !== undefined ? cur : null;
    }

    _pickHandTile() {
      if (!this.interactive || this.handMeshes.length === 0) return null;
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const hits = this.raycaster.intersectObjects(this.handMeshes, true);
      if (hits.length === 0) return null;
      return this._resolveHandGroup(hits[0].object);
    }

    _handlePointerMove(e) {
      if (e.pointerType === "touch") return;
      this._updatePointerNDC(e.clientX, e.clientY);
      const hit = this._pickHandTile();
      this.hoveredUid = hit ? hit.userData.uid : null;
      this.renderer.domElement.style.cursor = this.hoveredUid !== null ? "pointer" : "default";
    }

    _handlePointerLeave() {
      this.hoveredUid = null;
      this.renderer.domElement.style.cursor = "default";
    }

    _handlePointerDown(e) {
      if (!this.interactive) return;
      this._updatePointerNDC(e.clientX, e.clientY);
      const hit = this._pickHandTile();
      if (!hit) {
        this.touchSelectedUid = null;
        return;
      }
      const uid = hit.userData.uid;
      if (e.pointerType === "touch") {
        if (this.touchSelectedUid === uid) {
          this.touchSelectedUid = null;
          this._notifyDiscard(uid);
        } else {
          this.touchSelectedUid = uid;
        }
      } else {
        this.touchSelectedUid = null;
        this._notifyDiscard(uid);
      }
    }

    _notifyDiscard(uid) {
      const cached = this.handPosCache.get(uid);
      this.lastDiscardedStartPos = cached ? { ...cached } : null;
      if (this.callbacks.onDiscard) this.callbacks.onDiscard(uid);
    }

    _getTileAssets(type, isDora) {
      const key = `${type}_${isDora ? "dora" : "norm"}`;
      if (this.materialCache.has(key)) return this.materialCache.get(key);

      const THREE = this.THREE;
      const isGold = type === "G";
      const pal = isGold
        ? TILE_BODY_PALETTE.gold
        : (isDora ? TILE_BODY_PALETTE.dora : TILE_BODY_PALETTE.normal);

      const bodyKey = isGold ? "gold" : (isDora ? "dora" : "norm");
      let bodySet = this.bodyMatCache.get(bodyKey);
      if (!bodySet) {
        const frontMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(pal.side),
          roughness: isGold ? 0.36 : 0.72,
          metalness: isGold ? 0.62 : 0.03
        });
        const backMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(pal.back),
          roughness: isGold ? 0.40 : 0.64,
          metalness: isGold ? 0.54 : 0.04
        });
        bodySet = { frontMat, backMat };
        this.bodyMatCache.set(bodyKey, bodySet);
      }

      let bumpTex = this.bumpTexCache.get(type);
      if (!bumpTex) {
        bumpTex = new THREE.CanvasTexture(createTileBumpCanvas(type));
        bumpTex.anisotropy = 4;
        this.bumpTexCache.set(type, bumpTex);
      }

      const faceTex = new THREE.CanvasTexture(createTileFaceCanvas(type, isDora));
      applySRGB(THREE, faceTex);
      faceTex.anisotropy = 4;

      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        bumpMap: bumpTex,
        bumpScale: 0.04,
        roughness: isGold ? 0.34 : 0.76,
        metalness: isGold ? 0.58 : 0.02
      });

      const entry = {
        frontMat: bodySet.frontMat,
        backMat: bodySet.backMat,
        faceMat
      };
      this.materialCache.set(key, entry);
      return entry;
    }

    _createTileMesh(type, isDora) {
      const THREE = this.THREE;
      const mats = this._getTileAssets(type, isDora);
      const group = new THREE.Group();

      const frontBody = new THREE.Mesh(this.tileGeos.frontGeo, mats.frontMat);
      frontBody.castShadow = true;
      frontBody.receiveShadow = true;

      const backCap = new THREE.Mesh(this.tileGeos.backGeo, mats.backMat);
      backCap.castShadow = true;
      backCap.receiveShadow = true;

      const facePlate = new THREE.Mesh(this.tileGeos.faceGeo, mats.faceMat);
      facePlate.receiveShadow = true;

      group.add(frontBody, backCap, facePlate);
      return group;
    }

    _clearGroup(group) {
      while (group.children.length > 0) {
        group.remove(group.children[0]);
      }
    }

    syncState(viewState) {
      this.lastViewState = viewState;
      this.interactive = Boolean(viewState.interactive);
      if (!this.interactive) {
        this.hoveredUid = null;
        this.touchSelectedUid = null;
        if (this.renderer) this.renderer.domElement.style.cursor = "default";
      }

      const doraType = viewState.doraType;
      this.tileFlights = [];
      this._syncHand(
        viewState.hand,
        viewState.lastDrawnUid,
        doraType,
        viewState.animateDrawUid || null,
        Boolean(viewState.preserveDrawnGap)
      );
      this._syncDiscards(viewState.discards, doraType);
      this._syncMelds(viewState.melds, doraType);
    }

    _syncHand(hand, lastDrawnUid, doraType, animateDrawUid, preserveDrawnGap) {
      const prevPositions = new Map(this.handPosCache);
      this.handPosCache.clear();
      this._clearGroup(this.handGroup);
      this.handMeshes = [];

      const count = hand.length;
      if (count === 0) return;

      const stepX = this.isPortrait ? 1.22 : 1.24;
      const hasDrawnGap = preserveDrawnGap || (lastDrawnUid !== null && hand.some((t) => t && t.uid === lastDrawnUid));
      const gapOffset = hasDrawnGap ? TILE_W * 0.44 : 0;
      const totalSpan = (count - 1) * stepX + gapOffset;
      const centerShiftX = this.isPortrait ? 0.0 : -1.15;
      const startX = -totalSpan * 0.5 + centerShiftX;

      const theta = Math.abs(STAND_TILT_X);
      const baseY = (TILE_H * 0.5) * Math.cos(theta) + (TILE_D * 0.5) * Math.sin(theta);
      const baseZ = 5.05;

      for (let i = 0; i < count; i++) {
        const tile = hand[i];
        if (!tile) continue;

        const isDora = Boolean(doraType && tile.type === doraType);
        const isLastSlot = i === count - 1;
        const isDrawn = (tile.uid === lastDrawnUid) || (preserveDrawnGap && isLastSlot);
        const mesh = this._createTileMesh(tile.type, isDora);

        const targetX = startX + i * stepX + (isDrawn ? gapOffset : 0);
        mesh.rotation.set(STAND_TILT_X, 0, 0);
        mesh.userData = {
          uid: tile.uid,
          baseY,
          curLift: 0
        };

        this.handPosCache.set(tile.uid, { x: targetX, y: baseY, z: baseZ });

        if (animateDrawUid && tile.uid === animateDrawUid) {
          const sx = targetX + 0.55;
          const sy = baseY + 1.5;
          const sz = baseZ - 1.15;
          mesh.position.set(sx, sy, sz);
          this.tileFlights.push({
            mesh,
            startPos: { x: sx, y: sy, z: sz },
            endPos: { x: targetX, y: baseY, z: baseZ },
            arcHeight: 0.25,
            t: 0,
            duration: 0.23
          });
        } else {
          const prev = prevPositions.get(tile.uid);
          if (prev && Math.abs(prev.x - targetX) > 0.02) {
            mesh.position.set(prev.x, baseY, baseZ);
            this.tileFlights.push({
              mesh,
              startPos: { x: prev.x, y: baseY, z: baseZ },
              endPos: { x: targetX, y: baseY, z: baseZ },
              arcHeight: 0.0,
              t: 0,
              duration: 0.17
            });
          } else {
            mesh.position.set(targetX, baseY, baseZ);
          }
        }

        this.handGroup.add(mesh);
        this.handMeshes.push(mesh);
      }
    }

    _syncDiscards(discards, doraType) {
      const newDiscardAdded = discards.length === this.prevDiscardCount + 1;
      this.prevDiscardCount = discards.length;

      this._clearGroup(this.discardGroup);

      const scale = this.isPortrait ? 0.68 : 0.72;
      const colSpacing = TILE_W * scale * 1.07;
      const rowSpacing = TILE_H * scale * 1.07;
      const colsPerRow = 6;
      const centerShiftX = this.isPortrait ? 0.0 : -0.85;
      const startX = -((colsPerRow - 1) * colSpacing) * 0.5 + centerShiftX;
      const startZ = this.isPortrait ? -3.40 : -1.25;
      const flatY = (TILE_D * scale) * 0.5;

      for (let i = 0; i < discards.length; i++) {
        const tile = discards[i];
        const col = i % colsPerRow;
        const row = Math.floor(i / colsPerRow);
        const isDora = Boolean(doraType && tile.type === doraType);
        const mesh = this._createTileMesh(tile.type, isDora);
        mesh.scale.setScalar(scale);

        const tx = startX + col * colSpacing;
        const tz = startZ + row * rowSpacing;
        mesh.rotation.set(-Math.PI / 2, 0, 0);

        if (newDiscardAdded && i === discards.length - 1) {
          const from = this.lastDiscardedStartPos || { x: tx, y: flatY + 1.2, z: tz + 2.2 };
          mesh.position.set(from.x, from.y, from.z);
          this.tileFlights.push({
            mesh,
            startPos: { x: from.x, y: from.y, z: from.z },
            endPos: { x: tx, y: flatY, z: tz },
            arcHeight: 0.65,
            t: 0,
            duration: 0.21
          });
        } else {
          mesh.position.set(tx, flatY, tz);
        }

        this.discardGroup.add(mesh);
      }
    }

    _syncMelds(melds, doraType) {
      this._clearGroup(this.meldGroup);
      if (!melds || melds.length === 0) return;

      const scale = this.isPortrait ? 0.62 : 0.66;
      const flatY = (TILE_D * scale) * 0.5;
      const wFlat = TILE_W * scale;
      const hFlat = TILE_H * scale;
      const gap = 0.045;

      // Placed prominently bottom-right in front; ALL tiles remain vertical (zero 90-deg rotation)
      const anchorRightX = this.isPortrait ? 5.65 : 8.25;
      const baseZ = this.isPortrait ? 2.95 : 4.65;
      const rowStepZ = -(hFlat * 1.14);

      for (let mIdx = 0; mIdx < melds.length; mIdx++) {
        const meld = melds[mIdx];
        const zCenter = baseZ + mIdx * rowStepZ;
        const count = meld.tiles.length;
        const totalWidth = count * wFlat + (count - 1) * gap;
        let cursorX = anchorRightX - totalWidth;

        for (let i = 0; i < count; i++) {
          const type = meld.tiles[i];
          const isDora = Boolean(doraType && type === doraType);
          const mesh = this._createTileMesh(type, isDora);
          mesh.scale.setScalar(scale);
          mesh.rotation.set(-Math.PI / 2, 0, 0);
          mesh.position.set(cursorX + wFlat * 0.5, flatY, zCenter);
          this.meldGroup.add(mesh);
          cursorX += wFlat + gap;
        }
      }
    }

    triggerShake() {
      this.shakeTimeLeft = 0.44;
    }

    _animate(now) {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(this._tick);

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) * 0.001));
      this.lastTime = now;

      const activeUid = this.hoveredUid !== null ? this.hoveredUid : this.touchSelectedUid;
      for (const mesh of this.handMeshes) {
        const targetLift = (this.interactive && mesh.userData.uid === activeUid) ? 0.34 : 0;
        mesh.userData.curLift += (targetLift - mesh.userData.curLift) * Math.min(1, dt * 16);
        mesh.position.y = mesh.userData.baseY + mesh.userData.curLift;
      }

      for (let i = this.tileFlights.length - 1; i >= 0; i--) {
        const f = this.tileFlights[i];
        f.t = Math.min(1, f.t + dt / f.duration);
        const e = 1 - Math.pow(1 - f.t, 3);
        f.mesh.position.x = f.startPos.x + (f.endPos.x - f.startPos.x) * e;
        f.mesh.position.z = f.startPos.z + (f.endPos.z - f.startPos.z) * e;
        f.mesh.position.y = f.startPos.y + (f.endPos.y - f.startPos.y) * e + Math.sin(f.t * Math.PI) * f.arcHeight;
        if (f.t >= 1) {
          this.tileFlights.splice(i, 1);
        }
      }

      if (this.shakeTimeLeft > 0) {
        this.shakeTimeLeft = Math.max(0, this.shakeTimeLeft - dt);
        const amp = (this.shakeTimeLeft / 0.44) * 0.22;
        this.camera.position.set(
          this.baseCamPos.x + (Math.random() - 0.5) * amp,
          this.baseCamPos.y + (Math.random() - 0.5) * amp * 0.6,
          this.baseCamPos.z + (Math.random() - 0.5) * amp * 0.4
        );
      } else {
        this.camera.position.set(this.baseCamPos.x, this.baseCamPos.y, this.baseCamPos.z);
      }

      this.renderer.render(this.scene, this.camera);
    }

    dispose() {
      this.disposed = true;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("orientationchange", this._onResize);
      if (this.renderer && this.renderer.domElement) {
        this.renderer.domElement.removeEventListener("pointermove", this._onPointerMove);
        this.renderer.domElement.removeEventListener("pointerdown", this._onPointerDown);
        this.renderer.domElement.removeEventListener("pointerleave", this._onPointerLeave);
      }
      if (this.renderer) {
        this.renderer.dispose();
      }
    }
  }

  NS.TableRenderer3D = TableRenderer3D;
})(window.NkoMahjong = window.NkoMahjong || {});
