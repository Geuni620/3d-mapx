import type { BusPick, BusProjectedLabel } from "./bus-motion-layer";

const MAX_LABELS = 18;
const EDGE_MARGIN_X = 44;
const EDGE_TOP = 64;
const EDGE_BOTTOM = 54;
const LABEL_HEIGHT = 24;
const LABEL_GAP = 6;

interface LabelSlot {
  el: HTMLDivElement;
  num: HTMLElement;
  destTextEl: HTMLSpanElement;
  visible: boolean;
  assignedId: string | null;
  pick: BusPick | null;
  routeName: string;
  state: string;
  color: string;
  destText: string;
}

interface BusLabelOverlayHandlers {
  onHover?: (vehicle: BusPick | null) => void;
  onSelect?: (vehicle: BusPick) => void;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlaps(a: Box, b: Box): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

function priorityRank(state: BusProjectedLabel["state"]): number {
  if (state === "hover") return 0;
  if (state === "selected") return 1;
  return 2;
}

function estimateWidth(routeName: string, destText: string): number {
  const numWidth = 26 + Math.min(routeName.length, 8) * 7.4;
  if (!destText) return numWidth;
  return numWidth + 16 + Math.min(destText.length, 12) * 10.5;
}

/** 60fps 렌더 루프에서 버스별 DOM 슬롯을 유지하고 말풍선 자체의 호버·클릭 히트 영역을 연결한다. */
export function createBusLabelOverlay(container: HTMLElement, handlers?: BusLabelOverlayHandlers) {
  const slots: LabelSlot[] = [];
  const slotByBusId = new Map<string, LabelSlot>();
  let hoveredSlot: LabelSlot | null = null;

  for (let i = 0; i < MAX_LABELS; i++) {
    const el = document.createElement("div");
    el.className = "bus-tag";
    el.hidden = true;
    const pill = document.createElement("div");
    pill.className = "bus-tag-pill";
    const dot = document.createElement("span");
    dot.className = "bus-tag-dot";
    const num = document.createElement("strong");
    num.className = "bus-tag-number";
    const destWrap = document.createElement("span");
    destWrap.className = "bus-tag-dest-wrap";
    const destTextEl = document.createElement("span");
    destTextEl.className = "bus-tag-dest";
    destWrap.append(destTextEl);
    pill.append(dot, num, destWrap);
    el.append(pill);
    container.append(el);

    const slot: LabelSlot = {
      el,
      num,
      destTextEl,
      visible: false,
      assignedId: null,
      pick: null,
      routeName: "",
      state: "",
      color: "",
      destText: "",
    };

    // 외부 .bus-tag(고정 히트 영역)에 이벤트를 달아 내부 .bus-tag-pill이 튀어 올라도 호버가 깜빡이지 않게 한다.
    el.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "touch" || event.buttons || !slot.pick) return;
      hoveredSlot = slot;
      handlers?.onHover?.(slot.pick);
    });
    el.addEventListener("pointerleave", () => {
      if (hoveredSlot === slot) {
        hoveredSlot = null;
        handlers?.onHover?.(null);
      }
    });
    el.addEventListener("click", (event) => {
      if (!slot.pick) return;
      event.stopPropagation();
      handlers?.onSelect?.(slot.pick);
    });

    slots.push(slot);
  }

  const placed: Box[] = [];
  const sorted: BusProjectedLabel[] = [];
  const selectedItems: BusProjectedLabel[] = [];
  const activeIds = new Set<string>();

  function update(items: readonly BusProjectedLabel[], width: number, height: number) {
    sorted.length = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.depth < -1 || item.depth > 1) continue;
      if (item.x < EDGE_MARGIN_X || item.x > width - EDGE_MARGIN_X) continue;
      if (item.y < EDGE_TOP || item.y > height - EDGE_BOTTOM) continue;
      sorted.push(item);
    }

    sorted.sort((a, b) => {
      const rankDiff = priorityRank(a.state) - priorityRank(b.state);
      if (rankDiff !== 0) return rankDiff;
      return a.depth - b.depth;
    });

    placed.length = 0;
    selectedItems.length = 0;
    activeIds.clear();

    for (let i = 0; i < sorted.length && selectedItems.length < MAX_LABELS; i++) {
      const item = sorted[i];
      const showDest = item.state !== "idle" && Boolean(item.destination);
      const destText = showDest ? `${item.destination} 방면` : "";
      const estW = estimateWidth(item.routeName, destText);
      const box: Box = {
        left: item.x - estW / 2 - LABEL_GAP,
        right: item.x + estW / 2 + LABEL_GAP,
        top: item.y - LABEL_HEIGHT - 8 - LABEL_GAP,
        bottom: item.y + LABEL_GAP,
      };
      if (item.state !== "hover" && placed.some((other) => overlaps(box, other))) continue;
      placed.push(box);
      selectedItems.push(item);
      activeIds.add(item.id);
    }

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.assignedId && !activeIds.has(slot.assignedId)) {
        if (hoveredSlot === slot) {
          hoveredSlot = null;
          handlers?.onHover?.(null);
        }
        slotByBusId.delete(slot.assignedId);
        slot.assignedId = null;
        slot.pick = null;
        if (slot.visible) {
          slot.el.hidden = true;
          slot.visible = false;
          slot.state = "";
          delete slot.el.dataset.state;
        }
      }
    }

    let freeCursor = 0;
    const claimSlot = (id: string): LabelSlot | undefined => {
      const existing = slotByBusId.get(id);
      if (existing) return existing;
      while (freeCursor < slots.length && slots[freeCursor].assignedId !== null) freeCursor++;
      if (freeCursor >= slots.length) return undefined;
      const slot = slots[freeCursor++];
      slot.assignedId = id;
      slotByBusId.set(id, slot);
      return slot;
    };

    for (let i = 0; i < selectedItems.length; i++) {
      const item = selectedItems[i];
      const slot = claimSlot(item.id);
      if (!slot) continue;

      slot.pick = item.pick;
      const destText = item.destination ? `${item.destination} 방면` : "";
      if (!slot.visible) {
        slot.el.hidden = false;
        slot.visible = true;
      }
      if (slot.routeName !== item.routeName) {
        slot.num.textContent = item.routeName;
        slot.routeName = item.routeName;
      }
      if (slot.color !== item.color) {
        slot.el.style.setProperty("--bus-tag-color", item.color);
        slot.color = item.color;
      }
      if (slot.destText !== destText) {
        slot.destTextEl.textContent = destText;
        slot.destText = destText;
      }
      if (slot.state !== item.state) {
        slot.el.dataset.state = item.state;
        slot.state = item.state;
      }
      slot.el.style.transform = `translate3d(${Math.round(item.x)}px, ${Math.round(item.y)}px, 0) translate(-50%, -100%)`;
    }
  }

  function clear() {
    hoveredSlot = null;
    slotByBusId.clear();
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      slot.assignedId = null;
      slot.pick = null;
      if (slot.visible) {
        slot.el.hidden = true;
        slot.visible = false;
        slot.state = "";
        delete slot.el.dataset.state;
      }
    }
  }

  function dispose() {
    hoveredSlot = null;
    slotByBusId.clear();
    for (const slot of slots) slot.el.remove();
    slots.length = 0;
  }

  return { update, clear, dispose };
}
