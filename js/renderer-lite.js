((NS) => {
  "use strict";

  /**
   * Lightweight Pseudo-3D CSS Fallback Renderer.
   * Activated automatically if WebGL or THREE fails to initialize.
   */

  const { createTileElement } = NS.TileAssets;

  class TableRendererLite {
    constructor() {
      this.container = null;
      this.callbacks = {};
      this.touchSelectedUid = null;
      this.boardEl = null;
      this.riverEl = null;
      this.meldsEl = null;
      this.handEl = null;
      this.animSpeed = 1.0;
      this._onResize = () => this._updateActionAnchor();
    }

    setFastMode(enabled) {
      this.animSpeed = enabled ? 2.0 : 1.0;
    }

    async init(container, callbacks = {}) {
      this.container = container;
      this.callbacks = callbacks;

      this.container.innerHTML = `
        <div class="lite-stage">
          <div class="lite-table-plane">
            <div class="lite-wall-row" id="liteWall"></div>
            <div class="lite-mid-row">
              <div class="lite-river" id="liteRiver"></div>
            </div>
            <div class="lite-melds" id="liteMelds"></div>
          </div>
          <div class="lite-hand-dock">
            <div class="lite-hand-row" id="liteHand"></div>
          </div>
        </div>
      `;

      this.boardEl = this.container.querySelector(".lite-stage");
      this.wallEl = this.container.querySelector("#liteWall");
      this.riverEl = this.container.querySelector("#liteRiver");
      this.meldsEl = this.container.querySelector("#liteMelds");
      this.handEl = this.container.querySelector("#liteHand");

      window.addEventListener("resize", this._onResize);
      window.addEventListener("orientationchange", this._onResize);
      this._updateActionAnchor();
    }

    _updateActionAnchor() {
      const w = window.innerWidth || document.documentElement.clientWidth || 1280;
      const h = window.innerHeight || document.documentElement.clientHeight || 800;
      const minAnchorY = h <= 500 ? 108 : (w <= 640 ? 132 : 148);
      const maxAnchorY = Math.max(minAnchorY, h - 24);
      const padX = Math.min(w * 0.45, 130);

      let rawX = w * 0.5;
      let rawY = h * 0.65;
      if (this.handEl) {
        const rect = this.handEl.getBoundingClientRect();
        if (rect && rect.height > 0) {
          rawX = rect.left + rect.width * 0.5;
          rawY = Math.round(rect.top - 14);
        }
      }

      const anchorX = Math.max(padX, Math.min(w - padX, Math.round(rawX)));
      const anchorY = Math.max(minAnchorY, Math.min(maxAnchorY, Math.round(rawY)));
      document.documentElement.style.setProperty("--action-anchor-x", `${anchorX}px`);
      document.documentElement.style.setProperty("--action-anchor-y", `${anchorY}px`);
    }

    isPhysicsAvailable() {
      return false;
    }

    syncState(viewState) {
      const { hand, discards, melds, lastDrawnUid, doraType, interactive, animateDrawUid, animateDrawUids, preserveDrawnGap, wallCount } = viewState;
      if (!interactive) {
        this.touchSelectedUid = null;
      }

      const drawAnimSet = new Set(
        Array.isArray(animateDrawUids)
          ? animateDrawUids
          : (animateDrawUids ? [animateDrawUids] : (animateDrawUid ? [animateDrawUid] : []))
      );

      if (this.wallEl) {
        this.wallEl.innerHTML = "";
        const stacks = Math.ceil((wallCount || 0) / 2);
        for (let s = 0; s < stacks; s++) {
          const st = document.createElement("div");
          st.className = "lite-wall-stack";
          if (s * 2 + 1 < wallCount) st.classList.add("double");
          this.wallEl.appendChild(st);
        }
      }

      this.riverEl.innerHTML = "";
      for (const tile of discards) {
        const isDora = Boolean(doraType && tile.type === doraType);
        this.riverEl.appendChild(createTileElement(tile.type, "tile-sm", "", isDora, Boolean(tile.isRinshanTile)));
      }

      this.meldsEl.innerHTML = "";
      for (const m of melds) {
        const row = document.createElement("div");
        row.className = "lite-meld-group";
        for (let i = 0; i < m.tiles.length; i++) {
          const t = m.tiles[i];
          const isDora = Boolean(doraType && t === doraType);
          const isRin = Boolean(m.rinshanFlags && m.rinshanFlags[i]);
          row.appendChild(createTileElement(t, "tile-xs", "", isDora, isRin));
        }
        this.meldsEl.appendChild(row);
      }

      this.handEl.innerHTML = "";
      this.handEl.classList.remove("revealed");
      const lastIdx = hand.length - 1;
      const lastTile = hand[lastIdx];
      const hasDrawnGap = Boolean(
        preserveDrawnGap || (lastDrawnUid !== null && lastTile && lastTile.uid === lastDrawnUid)
      );

      for (let i = 0; i < hand.length; i++) {
        const tile = hand[i];
        const isDrawnSlot = hasDrawnGap && i === lastIdx;
        if (!tile) {
          const blank = document.createElement("div");
          blank.className = `hand-tile-blank${isDrawnSlot ? " drawn" : ""}`;
          this.handEl.appendChild(blank);
          continue;
        }

        const isDora = Boolean(doraType && tile.type === doraType);
        const cls = [
          isDrawnSlot ? "drawn" : "",
          drawAnimSet.has(tile.uid) ? "draw-in" : "",
          interactive ? "" : "disabled",
          this.touchSelectedUid === tile.uid ? "selected" : ""
        ].filter(Boolean).join(" ");

        const el = createTileElement(tile.type, "hand-tile", cls, isDora, Boolean(tile.isRinshanTile));
        if (interactive) {
          el.addEventListener("pointerdown", (e) => {
            if (e.pointerType === "touch") {
              const startX = e.clientX;
              const startY = e.clientY;
              const wasSelected = this.touchSelectedUid === tile.uid;
              this.touchSelectedUid = tile.uid;
              let dragging = false;

              const onMove = (ev) => {
                const dx = ev.clientX - startX;
                const dy = startY - ev.clientY;
                if (dy > 8 || Math.abs(dx) > 14) dragging = true;
                if (dragging) {
                  el.style.transform = `translate(${dx * 0.6}px, ${-Math.max(0, dy)}px)`;
                }
              };
              const onUp = (ev) => {
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                window.removeEventListener("pointercancel", onUp);
                el.style.transform = "";
                const dy = startY - ev.clientY;
                if (dragging && dy >= 50) {
                  this.touchSelectedUid = null;
                  if (this.callbacks.onDiscard) this.callbacks.onDiscard(tile.uid);
                } else if (!dragging && wasSelected) {
                  this.touchSelectedUid = null;
                  if (this.callbacks.onDiscard) this.callbacks.onDiscard(tile.uid);
                } else {
                  this.syncState(viewState);
                }
              };
              window.addEventListener("pointermove", onMove);
              window.addEventListener("pointerup", onUp);
              window.addEventListener("pointercancel", onUp);
            } else {
              if (this.callbacks.onDiscard) this.callbacks.onDiscard(tile.uid);
            }
          });
        }
        this.handEl.appendChild(el);
      }

      requestAnimationFrame(() => this._updateActionAnchor());
    }

    playTsumoRevealSingle(onImpact = null) {
      return new Promise((resolve) => {
        if (!this.handEl || !this.handEl.lastElementChild) {
          resolve();
          return;
        }
        const spd = this.animSpeed || 1.0;
        this.handEl.lastElementChild.classList.add("single-revealed");
        if (typeof onImpact === "function") {
          window.setTimeout(onImpact, Math.round(118 / spd));
        }
        window.setTimeout(resolve, Math.round(140 / spd));
      });
    }

    playTsumoRevealRest(onImpact = null) {
      return new Promise((resolve) => {
        if (!this.handEl) {
          resolve();
          return;
        }
        const spd = this.animSpeed || 1.0;
        this.handEl.classList.add("revealed");
        if (typeof onImpact === "function") {
          window.setTimeout(onImpact, Math.round(134 / spd));
        }
        window.setTimeout(resolve, Math.round(160 / spd));
      });
    }

    playTsumoReveal() {
      return this.playTsumoRevealSingle().then(() => this.playTsumoRevealRest());
    }

    triggerShake(intensity = 1.0, duration = 0.40) {
      if (!this.boardEl) return;
      const cls = (intensity <= 0.65 || duration <= 0.25) ? "micro-shake" : "shake";
      this.boardEl.classList.remove("shake", "micro-shake");
      void this.boardEl.offsetWidth;
      this.boardEl.classList.add(cls);
    }

    dispose() {
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("orientationchange", this._onResize);
      if (this.container) this.container.innerHTML = "";
    }
  }

  NS.TableRendererLite = TableRendererLite;
})(window.NkoMahjong = window.NkoMahjong || {});
