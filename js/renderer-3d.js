((NS) => {
  "use strict";

  /**
   * 3D Mahjong Tabletop Renderer (Three.js r149 UMD).
   * - Anti-glare matte tile materials & calibrated lighting so yellow/gold/pale tiles stay razor-sharp.
   * - Standing hand tiles (~68 deg above table) with hinge-accurate Tsumo Reveal animation.
   * - Strict unified layoutHandTiles() pitch calculation preventing Kan-discard overlap bugs.
   */

  const {
    TILE_BODY_PALETTE,
    getSkinConfig,
    getActiveSkin,
    createTileFaceCanvas,
    createTileBumpCanvas
  } = NS.TileAssets;

  const TILE_W = 1.18;
  const TILE_H = 1.60;
  const TILE_D = 0.86;
  const STAND_TILT_X = -Math.PI * (7 / 180); // ~83 deg upright above table horizontal
  const CAMERA_ELEV_RAD = (44 * Math.PI) / 180; // 44 deg elevation: shows upright tile faces cleanly alongside river/melds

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
    rad.addColorStop(0, "#1A352C");
    rad.addColorStop(0.56, "#142A23");
    rad.addColorStop(1, "#091511");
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

  function standingBaseY(tiltX) {
    const theta = Math.abs(tiltX);
    return (TILE_H * 0.5) * Math.cos(theta) + (TILE_D * 0.5) * Math.sin(theta);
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
      this.wallGroup = null;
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
      this.dragState = null;
      this.interactive = false;
      this.prevDiscardCount = 0;

      // Separate hand and discard flight arrays so Kan re-layout cancels stale hand moves cleanly
      this.handFlights = [];
      this.discardFlights = [];
      this.tsumoRevealAnim = null;

      this.isPortrait = false;
      this.hasMelds = false;
      this.handScale = 1.0;
      this.animSpeed = 1.0;
      this.lastViewState = null;

      this.baseCamPos = { x: 0.0, y: 10.0, z: 12.6 };
      this.baseCamTarget = { x: 0.0, y: 0.0, z: 0.85 };
      this.shakeTimeLeft = 0;
      this.shakeDuration = 0.40;
      this.shakeIntensity = 1.0;

      this.rafId = null;
      this.lastTime = 0;
      this.disposed = false;
      this._orientationTimer = null;

      this._onResize = this._handleResize.bind(this);
      this._onOrientationChange = this._handleOrientationChange.bind(this);
      this._onPointerMove = this._handlePointerMove.bind(this);
      this._onPointerDown = this._handlePointerDown.bind(this);
      this._onPointerUp = this._handlePointerUp.bind(this);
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
      this.scene.background = new THREE.Color(0x030807);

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
      this.renderer.toneMappingExposure = 0.90;

      this.container.innerHTML = "";
      this.container.appendChild(this.renderer.domElement);

      // Moody parlor lighting: subdued ambient + soft warm center spotlight + gentle low front fill for upright tile legibility
      const ambient = new THREE.AmbientLight(0xdbe4df, 0.36);
      this.scene.add(ambient);

      const spot = new THREE.SpotLight(0xfff4e0, 1.32, 48, Math.PI * 0.36, 0.78, 1.15);
      spot.position.set(0.0, 17.5, 4.5);
      spot.target.position.set(0.0, 0.0, 2.0);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 4;
      spot.shadow.camera.far = 32;
      spot.shadow.bias = -0.0001;
      spot.shadow.normalBias = 0.015;
      spot.shadow.radius = 2.0;
      this.scene.add(spot);
      this.scene.add(spot.target);

      const frontFill = new THREE.DirectionalLight(0xf2efe8, 0.26);
      frontFill.position.set(0.3, 6.2, 12.2);
      this.scene.add(frontFill);

      this.tableGroup = new THREE.Group();
      this.scene.add(this.tableGroup);

      const feltTex = createMatteFeltTexture(THREE);
      const feltGeo = new THREE.BoxGeometry(19.6, 0.4, 15.4);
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
        metalness: 0.05
      });
      const rimBars = [
        { size: [20.8, 0.62, 0.6], pos: [0, -0.02, -8.0] },
        { size: [20.8, 0.62, 0.6], pos: [0, -0.02, 8.0] },
        { size: [0.6, 0.62, 15.4], pos: [-10.1, -0.02, 0] },
        { size: [0.6, 0.62, 15.4], pos: [10.1, -0.02, 0] }
      ];
      for (const r of rimBars) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(...r.size), rimMat);
        m.position.set(...r.pos);
        m.receiveShadow = true;
        this.tableGroup.add(m);
      }

      this.wallGroup = new THREE.Group();
      this.handGroup = new THREE.Group();
      this.discardGroup = new THREE.Group();
      this.meldGroup = new THREE.Group();
      this.scene.add(this.wallGroup);
      this.scene.add(this.handGroup);
      this.scene.add(this.discardGroup);
      this.scene.add(this.meldGroup);

      this.tileGeos = createTileGeometries(THREE);

      this.raycaster = new THREE.Raycaster();
      this.pointerNDC = new THREE.Vector2(-99, -99);
    }

    _bindEvents() {
      window.addEventListener("resize", this._onResize);
      window.addEventListener("orientationchange", this._onOrientationChange);
      const domEl = this.renderer.domElement;
      domEl.addEventListener("pointermove", this._onPointerMove);
      domEl.addEventListener("pointerdown", this._onPointerDown);
      domEl.addEventListener("pointerup", this._onPointerUp);
      domEl.addEventListener("pointercancel", this._onPointerUp);
      domEl.addEventListener("pointerleave", this._onPointerLeave);
    }

    _handleOrientationChange() {
      this._handleResize();
      if (this._orientationTimer) window.clearTimeout(this._orientationTimer);
      this._orientationTimer = window.setTimeout(() => {
        if (!this.disposed) this._handleResize();
      }, 120);
    }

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

      const targetX = 0.0;
      const targetZ = this.isPortrait ? 0.15 : 0.85;
      const reqHalfW = this.isPortrait ? 6.55 : 9.10;
      const reqHalfH = this.isPortrait ? 6.75 : 6.15;

      const dirY = Math.sin(CAMERA_ELEV_RAD);
      const dirZ = Math.cos(CAMERA_ELEV_RAD);
      const tanHalfV = Math.tan((fov * Math.PI) / 360);
      const tanHalfH = Math.max(0.12, tanHalfV * aspect);

      const deltaHand = (5.05 - targetZ) * dirZ;
      const distW = (reqHalfW / tanHalfH) + deltaHand;
      const distH = reqHalfH / tanHalfV;
      const dist = Math.max(distW, distH, 15.6);

      this.baseCamTarget = { x: targetX, y: 0.0, z: targetZ };
      this.baseCamPos = {
        x: targetX,
        y: dist * dirY,
        z: targetZ + dist * dirZ
      };
      this.camera.position.set(this.baseCamPos.x, this.baseCamPos.y, this.baseCamPos.z);
      this.camera.lookAt(this.baseCamTarget.x, this.baseCamTarget.y, this.baseCamTarget.z);
      this.camera.updateMatrixWorld();

      this.renderer.setSize(w, h);
      this._updateActionAnchor();

      if (prevPortrait !== this.isPortrait && this.lastViewState) {
        this.syncState({ ...this.lastViewState, animateDrawUid: null });
      }
    }

    _updateActionAnchor() {
      if (!this.THREE || !this.camera || !this.container) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      if (!w || !h) return;

      let handCenterX = (!this.isPortrait && this.hasMelds) ? -1.25 : 0.0;
      if (this.handMeshes.length > 0) {
        let minX = Infinity;
        let maxX = -Infinity;
        for (const m of this.handMeshes) {
          const bx = (m && m.userData && typeof m.userData.baseX === "number") ? m.userData.baseX : m.position.x;
          if (bx < minX) minX = bx;
          if (bx > maxX) maxX = bx;
        }
        if (Number.isFinite(minX) && Number.isFinite(maxX)) {
          handCenterX = (minX + maxX) * 0.5;
        }
      }

      const hScale = this.handScale || 1.0;
      const theta = Math.abs(STAND_TILT_X);
      const handTopY = (standingBaseY(STAND_TILT_X) + (TILE_H * 0.5) * Math.cos(theta)) * hScale + 0.34;
      const zBack = 5.05 - (TILE_H * 0.5) * hScale * Math.sin(theta);
      const zFront = 5.05 + (TILE_H * 0.5) * hScale * Math.sin(theta);

      const ptBack = new this.THREE.Vector3(handCenterX, handTopY, zBack).project(this.camera);
      const ptFront = new this.THREE.Vector3(handCenterX, handTopY, zFront).project(this.camera);

      const rawX = ((ptBack.x + 1) * 0.5) * w;
      const yBack = ((1 - ptBack.y) * 0.5) * h;
      const yFront = ((1 - ptFront.y) * 0.5) * h;
      const handTopScreenY = Math.min(yBack, yFront);
      const rawAnchorY = Math.round(handTopScreenY - 14);

      const minAnchorY = h <= 500 ? 108 : (w <= 640 ? 132 : 148);
      const maxAnchorY = Math.max(minAnchorY, h - 24);
      const anchorY = Math.max(minAnchorY, Math.min(maxAnchorY, rawAnchorY));

      const padX = Math.min(w * 0.45, 130);
      const anchorX = Math.max(padX, Math.min(w - padX, Math.round(rawX)));

      document.documentElement.style.setProperty("--action-anchor-x", `${anchorX}px`);
      document.documentElement.style.setProperty("--action-anchor-y", `${anchorY}px`);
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
      if (e.pointerType === "touch") {
        if (this.dragState && this.dragState.pointerId === e.pointerId && this.interactive) {
          this.dragState.curDx = e.clientX - this.dragState.startX;
          this.dragState.curDy = this.dragState.startY - e.clientY; // positive = upward drag toward center
          if (!this.dragState.isDragging && (this.dragState.curDy > 8 || Math.abs(this.dragState.curDx) > 14)) {
            this.dragState.isDragging = true;
          }
        }
        return;
      }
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
        this.dragState = null;
        return;
      }
      const uid = hit.userData.uid;
      if (e.pointerType === "touch") {
        const wasAlreadySelected = this.touchSelectedUid === uid;
        this.touchSelectedUid = uid;
        this.dragState = {
          uid,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          curDx: 0,
          curDy: 0,
          isDragging: false,
          wasAlreadySelected,
          mesh: hit
        };
        try {
          if (this.renderer.domElement.setPointerCapture) {
            this.renderer.domElement.setPointerCapture(e.pointerId);
          }
        } catch (_) {
          // Ignore pointer capture restrictions
        }
      } else {
        this.touchSelectedUid = null;
        this._notifyDiscard(uid);
      }
    }

    _handlePointerUp(e) {
      if (e.pointerType !== "touch" || !this.dragState) return;
      if (this.dragState.pointerId !== e.pointerId) return;

      const ds = this.dragState;
      this.dragState = null;
      try {
        if (this.renderer.domElement.releasePointerCapture) {
          this.renderer.domElement.releasePointerCapture(e.pointerId);
        }
      } catch (_) {
        // Ignore release errors
      }

      if (!this.interactive) {
        this.touchSelectedUid = null;
        return;
      }

      const upDist = this.startDragYThreshold ? this.startDragYThreshold : 50;
      if (ds.isDragging) {
        if (ds.curDy >= upDist) {
          this.touchSelectedUid = null;
          this._notifyDiscard(ds.uid, ds.mesh ? ds.mesh.position : null);
        } else {
          this.touchSelectedUid = ds.uid;
        }
      } else if (ds.wasAlreadySelected) {
        this.touchSelectedUid = null;
        this._notifyDiscard(ds.uid, ds.mesh ? ds.mesh.position : null);
      } else {
        this.touchSelectedUid = ds.uid;
      }
    }

    _notifyDiscard(uid, fromPos = null) {
      const cached = fromPos || this.handPosCache.get(uid);
      this.lastDiscardedStartPos = cached ? { x: cached.x, y: cached.y, z: cached.z } : null;
      if (this.callbacks.onDiscard) this.callbacks.onDiscard(uid);
    }

    invalidateTileMaterials() {
      for (const entry of this.materialCache.values()) {
        if (entry && entry.faceMat) {
          if (entry.faceMat.map) entry.faceMat.map.dispose();
          entry.faceMat.dispose();
        }
      }
      this.materialCache.clear();

      for (const bumpTex of this.bumpTexCache.values()) {
        if (bumpTex && typeof bumpTex.dispose === "function") {
          bumpTex.dispose();
        }
      }
      this.bumpTexCache.clear();

      for (const bodySet of this.bodyMatCache.values()) {
        if (bodySet) {
          if (bodySet.frontMat) bodySet.frontMat.dispose();
          if (bodySet.backMat) bodySet.backMat.dispose();
        }
      }
      this.bodyMatCache.clear();

      if (this.wallBodyMats) {
        if (this.wallBodyMats.frontMat) this.wallBodyMats.frontMat.dispose();
        if (this.wallBodyMats.backMat) this.wallBodyMats.backMat.dispose();
        this.wallBodyMats = null;
      }

      if (this.lastViewState) {
        this.syncState({ ...this.lastViewState, animateDrawUids: null, animateDrawUid: null });
      }
    }

    _getTileAssets(type, isDora, isRinshanTile = false) {
      const skinId = getActiveSkin();
      const key = `${skinId}_${type}_${isDora ? "dora" : "norm"}_${isRinshanTile ? "rin" : "std"}`;
      if (this.materialCache.has(key)) return this.materialCache.get(key);

      const THREE = this.THREE;
      const isSecretG = type === "G";
      const skin = getSkinConfig(skinId);
      const skinVariant = isRinshanTile ? skin.rinshan : skin.normal;
      const pal = isSecretG ? TILE_BODY_PALETTE.gold : skinVariant;
      const sideHex = (!isSecretG && isDora && skinId === "normal")
        ? TILE_BODY_PALETTE.dora.side
        : pal.side;
      const backHex = isSecretG
        ? (isRinshanTile ? skin.rinshan.back : TILE_BODY_PALETTE.gold.back)
        : skinVariant.back;

      const bodyKey = `${skinId}_${isSecretG ? "gold" : (isDora ? "dora" : "norm")}_${isRinshanTile ? "rin" : "std"}`;
      const isStandardDora = !isSecretG && isDora && skinId !== "black_gold" && skinId !== "gold";

      let bodySet = this.bodyMatCache.get(bodyKey);
      if (!bodySet) {
        const isMetallic = isSecretG || Boolean(pal.metallic);
        const frontRough = isSecretG ? 0.45 : (isDora && !pal.metallic ? 0.68 : (pal.roughness ?? 0.80));
        const frontMetal = isSecretG ? 0.45 : (pal.metalness ?? 0.01);

        const frontMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(sideHex),
          roughness: frontRough,
          metalness: frontMetal,
          emissive: isStandardDora ? new THREE.Color(0x4a1114) : new THREE.Color(0x000000),
          emissiveIntensity: isStandardDora ? 0.22 : 0.0
        });
        const backMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(backHex),
          roughness: isMetallic ? 0.46 : 0.72,
          metalness: isMetallic ? 0.42 : 0.02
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

      const faceTex = new THREE.CanvasTexture(createTileFaceCanvas(type, isDora, isRinshanTile, skinId));
      applySRGB(THREE, faceTex);
      faceTex.anisotropy = 4;

      const faceRough = isSecretG ? 0.42 : (isDora && !pal.metallic ? 0.64 : (pal.faceRoughness ?? 0.84));
      const faceMetal = isSecretG ? 0.42 : (pal.faceMetalness ?? 0.01);

      const faceMat = new THREE.MeshStandardMaterial({
        map: faceTex,
        bumpMap: bumpTex,
        bumpScale: 0.04,
        roughness: faceRough,
        metalness: faceMetal,
        emissive: isStandardDora ? new THREE.Color(0x5c1418) : new THREE.Color(0x000000),
        emissiveIntensity: isStandardDora ? 0.30 : 0.0
      });

      const entry = {
        frontMat: bodySet.frontMat,
        backMat: bodySet.backMat,
        faceMat
      };
      this.materialCache.set(key, entry);
      return entry;
    }

    _createTileMesh(type, isDora, isRinshanTile = false) {
      const THREE = this.THREE;
      const mats = this._getTileAssets(type, isDora, isRinshanTile);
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

    _getWallBodyMaterials() {
      if (this.wallBodyMats) return this.wallBodyMats;
      const THREE = this.THREE;
      const pal = getSkinConfig(getActiveSkin()).normal;
      this.wallBodyMats = {
        frontMat: new THREE.MeshStandardMaterial({
          color: new THREE.Color(pal.side),
          roughness: pal.roughness ?? 0.82,
          metalness: pal.metalness ?? 0.01
        }),
        backMat: new THREE.MeshStandardMaterial({
          color: new THREE.Color(pal.back),
          roughness: pal.metallic ? 0.46 : 0.74,
          metalness: pal.metallic ? 0.42 : 0.02
        })
      };
      return this.wallBodyMats;
    }

    /**
     * Render 2-tier face-down Mahjong Wall along the upper side of the felt.
     * Depletes tile-by-tile from the right end on each draw.
     */
    _syncWall(wallCount, roundStartWallCount) {
      this._clearGroup(this.wallGroup);
      if (!wallCount || wallCount <= 0) return;

      const THREE = this.THREE;
      const mats = this._getWallBodyMaterials();
      const totalInitial = Math.max(wallCount, roundStartWallCount || wallCount);
      const totalStacks = Math.ceil(totalInitial / 2);

      const baseScale = this.isPortrait ? 0.58 : 0.70;
      const maxHalfW = this.isPortrait ? 7.10 : 8.60;
      const rawHalfW = ((totalStacks - 1) * TILE_W * baseScale * 1.03 + TILE_W * baseScale) * 0.5;
      const scale = rawHalfW > maxHalfW ? baseScale * (maxHalfW / rawHalfW) : baseScale;
      const pitch = TILE_W * scale * 1.03;
      const startX = -((totalStacks - 1) * pitch) * 0.5;
      const wallZ = this.isPortrait ? -5.35 : -5.45;
      const layerH = TILE_D * scale;

      for (let i = 0; i < wallCount; i++) {
        const stackIdx = Math.floor(i / 2);
        const tier = i % 2; // 0 = bottom layer, 1 = top layer

        const group = new THREE.Group();
        const frontBody = new THREE.Mesh(this.tileGeos.frontGeo, mats.frontMat);
        frontBody.castShadow = true;
        frontBody.receiveShadow = true;
        const backCap = new THREE.Mesh(this.tileGeos.backGeo, mats.backMat);
        backCap.castShadow = true;
        backCap.receiveShadow = true;
        group.add(frontBody, backCap);

        group.scale.setScalar(scale);
        // Face-down orientation (+PI/2 puts orange back facing straight up +Y)
        group.rotation.set(Math.PI * 0.5, 0, 0);
        group.position.set(
          startX + stackIdx * pitch,
          layerH * (0.5 + tier),
          wallZ
        );
        this.wallGroup.add(group);
      }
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
        this.dragState = null;
        if (this.renderer) this.renderer.domElement.style.cursor = "default";
      }

      const doraType = viewState.doraType;
      this.hasMelds = Boolean(viewState.melds && viewState.melds.length > 0);
      const drawTargets = viewState.animateDrawUids !== undefined
        ? viewState.animateDrawUids
        : (viewState.animateDrawUid || null);
      this._syncWall(viewState.wallCount || 0, viewState.roundStartWallCount || 0);
      this.layoutHandTiles(
        viewState.hand,
        viewState.lastDrawnUid,
        doraType,
        drawTargets,
        Boolean(viewState.preserveDrawnGap)
      );
      this._syncDiscards(viewState.discards, doraType);
      this._syncMelds(viewState.melds, doraType);
      this._updateActionAnchor();
    }

    /**
     * Recalculate every hand tile X coordinate strictly from the logical `hand` array.
     * Cancels any stale hand flight tweens so Kan/Kakan never leaves index 0 overlapping index 1.
     */
    layoutHandTiles(hand, lastDrawnUid, doraType, animateDrawUids, preserveDrawnGap) {
      // Cancel all existing hand animations and reveal state cleanly before recomputing slots
      this.handFlights = [];
      if (this.tsumoRevealAnim && this.tsumoRevealAnim.resolve) {
        const res = this.tsumoRevealAnim.resolve;
        this.tsumoRevealAnim = null;
        res();
      }

      const drawAnimSet = new Set(
        Array.isArray(animateDrawUids)
          ? animateDrawUids
          : (animateDrawUids ? [animateDrawUids] : [])
      );

      const prevPositions = new Map(this.handPosCache);
      this.handPosCache.clear();
      this._clearGroup(this.handGroup);
      this.handMeshes = [];

      const totalCount = hand.length;
      if (totalCount === 0) return;

      this.handScale = this.isPortrait ? 1.0 : 0.94;
      const tilePitch = TILE_W * this.handScale * 1.06; // Guaranteed minimum clear spacing between adjacent tiles
      const lastSlotIdx = totalCount - 1;
      const lastTile = hand[lastSlotIdx];
      const hasDrawnGap = Boolean(
        preserveDrawnGap || (lastDrawnUid !== null && lastTile && lastTile.uid === lastDrawnUid)
      );
      const gapOffset = hasDrawnGap ? TILE_W * this.handScale * 0.44 : 0;
      const centerShiftX = (!this.isPortrait && this.hasMelds) ? -1.25 : 0.0;

      const baseY = standingBaseY(STAND_TILT_X) * this.handScale;
      const baseZ = 5.05;

      for (let i = 0; i < totalCount; i++) {
        const tile = hand[i];
        if (!tile) continue;

        const isDora = Boolean(doraType && tile.type === doraType);
        const isRinshan = Boolean(tile.isRinshanTile);
        // Only the rightmost slot (i === totalCount - 1) receives the tsumo gap
        const isDrawnSlot = hasDrawnGap && i === lastSlotIdx;
        const mesh = this._createTileMesh(tile.type, isDora, isRinshan);
        mesh.scale.setScalar(this.handScale);

        const targetX = (i - (totalCount - 1) * 0.5) * tilePitch
          + centerShiftX
          - (hasDrawnGap ? gapOffset * 0.5 : 0)
          + (isDrawnSlot ? gapOffset : 0);

        mesh.rotation.set(STAND_TILT_X, 0, 0);
        mesh.userData = {
          uid: tile.uid,
          baseX: targetX,
          baseY,
          baseZ,
          curLift: 0,
          isRevealed: false
        };

        this.handPosCache.set(tile.uid, { x: targetX, y: baseY, z: baseZ });

        if (drawAnimSet.has(tile.uid)) {
          const sx = targetX + 0.45;
          const sy = baseY + 1.35;
          const sz = baseZ - 1.15;
          mesh.position.set(sx, sy, sz);
          this.handFlights.push({
            mesh,
            startPos: { x: sx, y: sy, z: sz },
            endPos: { x: targetX, y: baseY, z: baseZ },
            arcHeight: 0.20,
            t: 0,
            duration: drawAnimSet.size > 1 ? 0.17 : 0.21
          });
        } else {
          const prev = prevPositions.get(tile.uid);
          if (prev && Math.abs(prev.x - targetX) > 0.02) {
            mesh.position.set(prev.x, baseY, baseZ);
            this.handFlights.push({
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

      this._updateActionAnchor();
    }

    _animateTsumoSubset(meshes, duration, onImpact = null) {
      return new Promise((resolve) => {
        const targets = (meshes || []).filter((m) => m && !m.userData.isRevealed);
        if (targets.length === 0) {
          resolve();
          return;
        }
        this.handFlights = [];
        this.hoveredUid = null;
        this.touchSelectedUid = null;
        this.dragState = null;
        for (const mesh of targets) {
          mesh.userData.curLift = 0;
          mesh.position.x = mesh.userData.baseX;
          mesh.position.y = mesh.userData.baseY;
          mesh.position.z = mesh.userData.baseZ;
        }
        this.tsumoRevealAnim = {
          meshes: targets,
          t: 0,
          duration,
          startRot: STAND_TILT_X,
          endRot: -Math.PI * 0.5,
          impactFired: false,
          onImpact,
          resolve
        };
      });
    }

    /**
     * Stage 1 Tsumo Reveal: forcefully slam ONLY the rightmost winning tile onto the felt.
     */
    playTsumoRevealSingle(onImpact = null) {
      if (this.handMeshes.length === 0) return Promise.resolve();
      const single = this.handMeshes[this.handMeshes.length - 1];
      return this._animateTsumoSubset([single], 0.14, onImpact);
    }

    /**
     * Stage 2 Tsumo Reveal: forcefully slam all remaining standing hand tiles onto the felt.
     */
    playTsumoRevealRest(onImpact = null) {
      if (this.handMeshes.length === 0) return Promise.resolve();
      return this._animateTsumoSubset(this.handMeshes, 0.16, onImpact);
    }

    /**
     * Full sequential reveal convenience wrapper.
     */
    async playTsumoReveal() {
      await this.playTsumoRevealSingle();
      await this.playTsumoRevealRest();
    }

    _syncDiscards(discards, doraType) {
      const newDiscardAdded = discards.length === this.prevDiscardCount + 1;
      this.prevDiscardCount = discards.length;

      this.discardFlights = [];
      this._clearGroup(this.discardGroup);

      const scale = this.isPortrait ? 0.68 : 0.72;
      const colSpacing = TILE_W * scale * 1.07;
      const rowSpacing = TILE_H * scale * 1.07;
      const colsPerRow = 6;
      const centerShiftX = 0.0;
      const startX = -((colsPerRow - 1) * colSpacing) * 0.5 + centerShiftX;
      const startZ = this.isPortrait ? -3.15 : -1.25;
      const flatY = (TILE_D * scale) * 0.5;

      for (let i = 0; i < discards.length; i++) {
        const tile = discards[i];
        const col = i % colsPerRow;
        const row = Math.floor(i / colsPerRow);
        const isDora = Boolean(doraType && tile.type === doraType);
        const mesh = this._createTileMesh(tile.type, isDora, Boolean(tile.isRinshanTile));
        mesh.scale.setScalar(scale);

        const tx = startX + col * colSpacing;
        const tz = startZ + row * rowSpacing;
        mesh.rotation.set(-Math.PI / 2, 0, 0);

        if (newDiscardAdded && i === discards.length - 1) {
          const from = this.lastDiscardedStartPos || { x: tx, y: flatY + 1.2, z: tz + 2.2 };
          mesh.position.set(from.x, from.y, from.z);
          this.discardFlights.push({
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

      const scale = this.isPortrait ? 0.78 : 0.84;
      const flatY = (TILE_D * scale) * 0.5;
      const wFlat = TILE_W * scale;
      const hFlat = TILE_H * scale;
      const gap = 0.045;

      const anchorRightX = this.isPortrait ? 5.75 : 8.45;
      const baseZ = this.isPortrait ? 2.60 : 4.45;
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
          const isRin = Boolean(meld.rinshanFlags && meld.rinshanFlags[i]);
          const mesh = this._createTileMesh(type, isDora, isRin);
          mesh.scale.setScalar(scale);
          mesh.rotation.set(-Math.PI / 2, 0, 0);
          mesh.position.set(cursorX + wFlat * 0.5, flatY, zCenter);
          this.meldGroup.add(mesh);
          cursorX += wFlat + gap;
        }
      }
    }

    triggerShake(intensity = 1.0, duration = 0.40) {
      this.shakeIntensity = Math.max(0.1, Number(intensity) || 1.0);
      this.shakeDuration = Math.max(0.08, Number(duration) || 0.40);
      this.shakeTimeLeft = this.shakeDuration;
    }

    setFastMode(enabled) {
      this.animSpeed = enabled ? 2.0 : 1.0;
    }

    _stepFlightArray(arr, dt) {
      for (let i = arr.length - 1; i >= 0; i--) {
        const f = arr[i];
        f.t = Math.min(1, f.t + dt / f.duration);
        const e = 1 - Math.pow(1 - f.t, 3);
        f.mesh.position.x = f.startPos.x + (f.endPos.x - f.startPos.x) * e;
        f.mesh.position.z = f.startPos.z + (f.endPos.z - f.startPos.z) * e;
        f.mesh.position.y = f.startPos.y + (f.endPos.y - f.startPos.y) * e + Math.sin(f.t * Math.PI) * f.arcHeight;
        if (f.t >= 1) {
          arr.splice(i, 1);
        }
      }
    }

    _animate(now) {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(this._tick);

      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) * 0.001));
      const dt = rawDt * (this.animSpeed || 1.0);
      this.lastTime = now;

      if (this.tsumoRevealAnim) {
        const anim = this.tsumoRevealAnim;
        anim.t = Math.min(anim.duration, anim.t + dt);
        const p = anim.t / anim.duration;
        let ease;
        if (p < 0.84) {
          const u = p / 0.84;
          ease = u * u * u;
        } else {
          if (!anim.impactFired) {
            anim.impactFired = true;
            if (typeof anim.onImpact === "function") anim.onImpact();
          }
          const u = (p - 0.84) / 0.16;
          ease = 1.0 - Math.sin(u * Math.PI) * 0.035;
        }
        const curRot = anim.startRot + (anim.endRot - anim.startRot) * ease;
        const hScale = this.handScale || 1.0;
        const curY = standingBaseY(curRot) * hScale;
        for (const mesh of anim.meshes) {
          mesh.rotation.x = curRot;
          mesh.position.y = curY;
        }
        if (p >= 1) {
          for (const mesh of anim.meshes) {
            mesh.rotation.x = anim.endRot;
            mesh.position.y = standingBaseY(anim.endRot) * hScale;
            mesh.userData.isRevealed = true;
          }
          const done = anim.resolve;
          this.tsumoRevealAnim = null;
          done();
        }
      } else {
        const activeUid = this.hoveredUid !== null ? this.hoveredUid : this.touchSelectedUid;
        const dragging = this.dragState && this.dragState.isDragging ? this.dragState : null;
        const flightMeshes = new Set(this.handFlights.map((f) => f.mesh));

        for (const mesh of this.handMeshes) {
          if (mesh.userData.isRevealed || flightMeshes.has(mesh)) continue;
          const uid = mesh.userData.uid;
          if (dragging && dragging.uid === uid) {
            const upRatio = Math.max(0, Math.min(2.2, dragging.curDy / 60));
            const targetX = mesh.userData.baseX + Math.max(-1.6, Math.min(1.6, dragging.curDx * 0.025));
            const targetY = mesh.userData.baseY + 0.42 + upRatio * 0.48;
            const targetZ = mesh.userData.baseZ - upRatio * 1.45;
            mesh.position.x += (targetX - mesh.position.x) * Math.min(1, dt * 22);
            mesh.position.y += (targetY - mesh.position.y) * Math.min(1, dt * 22);
            mesh.position.z += (targetZ - mesh.position.z) * Math.min(1, dt * 22);
          } else {
            const targetLift = (this.interactive && uid === activeUid) ? 0.34 : 0;
            mesh.userData.curLift += (targetLift - mesh.userData.curLift) * Math.min(1, dt * 16);
            mesh.position.x += (mesh.userData.baseX - mesh.position.x) * Math.min(1, dt * 16);
            mesh.position.y = mesh.userData.baseY + mesh.userData.curLift;
            mesh.position.z += (mesh.userData.baseZ - mesh.position.z) * Math.min(1, dt * 16);
          }
        }
        this._stepFlightArray(this.handFlights, dt);
      }

      this._stepFlightArray(this.discardFlights, dt);

      if (this.shakeTimeLeft > 0) {
        this.shakeTimeLeft = Math.max(0, this.shakeTimeLeft - dt);
        const amp = (this.shakeTimeLeft / this.shakeDuration) * 0.22 * this.shakeIntensity;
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
      if (this._orientationTimer) window.clearTimeout(this._orientationTimer);
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("orientationchange", this._onOrientationChange);
      if (this.renderer && this.renderer.domElement) {
        this.renderer.domElement.removeEventListener("pointermove", this._onPointerMove);
        this.renderer.domElement.removeEventListener("pointerdown", this._onPointerDown);
        this.renderer.domElement.removeEventListener("pointerup", this._onPointerUp);
        this.renderer.domElement.removeEventListener("pointercancel", this._onPointerUp);
        this.renderer.domElement.removeEventListener("pointerleave", this._onPointerLeave);
      }
      if (this.wallBodyMats) {
        if (this.wallBodyMats.frontMat) this.wallBodyMats.frontMat.dispose();
        if (this.wallBodyMats.backMat) this.wallBodyMats.backMat.dispose();
        this.wallBodyMats = null;
      }
      for (const entry of this.materialCache.values()) {
        if (entry && entry.faceMat) {
          if (entry.faceMat.map) entry.faceMat.map.dispose();
          entry.faceMat.dispose();
        }
      }
      this.materialCache.clear();
      for (const bumpTex of this.bumpTexCache.values()) {
        if (bumpTex && typeof bumpTex.dispose === "function") bumpTex.dispose();
      }
      this.bumpTexCache.clear();
      for (const bodySet of this.bodyMatCache.values()) {
        if (bodySet) {
          if (bodySet.frontMat) bodySet.frontMat.dispose();
          if (bodySet.backMat) bodySet.backMat.dispose();
        }
      }
      this.bodyMatCache.clear();
      if (this.renderer) {
        this.renderer.dispose();
      }
    }
  }

  NS.TableRenderer3D = TableRenderer3D;
})(window.NkoMahjong = window.NkoMahjong || {});
