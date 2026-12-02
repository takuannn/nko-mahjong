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
    }

    async init(container, callbacks = {}) {
      this.container = container;
      this.callbacks = callbacks;

      this.container.innerHTML = `
        <div class="lite-stage">
          <div class="lite-table-plane">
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
      this.riverEl = this.container.querySelector("#liteRiver");
      this.meldsEl = this.container.querySelector("#liteMelds");
      this.handEl = this.container.querySelector("#liteHand");
    }

    isPhysicsAvailable() {
      return false;
    }

    syncState(viewState) {
      const { hand, discards, melds, lastDrawnUid, doraType, interactive, animateDrawUid, preserveDrawnGap } = viewState;
      if (!interactive) this.touchSelectedUid = null;

      this.riverEl.innerHTML = "";
      for (const tile of discards) {
        const isDora = Boolean(doraType && tile.type === doraType);
        this.riverEl.appendChild(createTileElement(tile.type, "tile-sm", "", isDora));
      }

      this.meldsEl.innerHTML = "";
      for (const m of melds) {
        const row = document.createElement("div");
        row.className = "lite-meld-group";
        for (const t of m.tiles) {
          const isDora = Boolean(doraType && t === doraType);
          row.appendChild(createTileElement(t, "tile-xs", "", isDora));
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
          animateDrawUid && tile.uid === animateDrawUid ? "draw-in" : "",
          interactive ? "" : "disabled",
          this.touchSelectedUid === tile.uid ? "selected" : ""
        ].filter(Boolean).join(" ");

        const el = createTileElement(tile.type, "hand-tile", cls, isDora);
        if (interactive) {
          el.addEventListener("pointerdown", (e) => {
            if (e.pointerType === "touch") {
              if (this.touchSelectedUid === tile.uid) {
                this.touchSelectedUid = null;
                if (this.callbacks.onDiscard) this.callbacks.onDiscard(tile.uid);
              } else {
                this.touchSelectedUid = tile.uid;
                this.syncState(viewState);
              }
            } else {
              if (this.callbacks.onDiscard) this.callbacks.onDiscard(tile.uid);
            }
          });
        }
        this.handEl.appendChild(el);
      }
    }

    playTsumoReveal() {
      return new Promise((resolve) => {
        if (!this.handEl) {
          resolve();
          return;
        }
        this.handEl.classList.add("revealed");
        window.setTimeout(resolve, 320);
      });
    }

    triggerShake() {
      if (!this.boardEl) return;
      this.boardEl.classList.remove("shake");
      void this.boardEl.offsetWidth;
      this.boardEl.classList.add("shake");
    }

    dispose() {
      if (this.container) this.container.innerHTML = "";
    }
  }

  NS.TableRendererLite = TableRendererLite;
})(window.NkoMahjong = window.NkoMahjong || {});
