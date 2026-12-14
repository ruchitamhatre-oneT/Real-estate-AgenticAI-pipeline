import { create } from "zustand";

export type ColorMode = "status" | "ifc";
export type FutureMode = "ghost" | "hidden" | "solid";

interface ViewerState {
  hovered: string | null;
  colorMode: ColorMode;
  futureMode: FutureMode;
  showUnlinked: boolean;
  showEdges: boolean;
  hiddenLevels: number[];
  focusNonce: number;
  fitNonce: number;
  setHovered: (gid: string | null) => void;
  setColorMode: (m: ColorMode) => void;
  setFutureMode: (m: FutureMode) => void;
  setShowUnlinked: (v: boolean) => void;
  setShowEdges: (v: boolean) => void;
  toggleLevel: (i: number) => void;
  setHiddenLevels: (l: number[]) => void;
  requestFocus: () => void;
  requestFit: () => void;
}

export const useViewerStore = create<ViewerState>((set) => ({
  hovered: null,
  colorMode: "status",
  futureMode: "ghost",
  showUnlinked: true,
  showEdges: true,
  hiddenLevels: [],
  focusNonce: 0,
  fitNonce: 0,
  setHovered: (hovered) => set((s) => (s.hovered === hovered ? s : { hovered })),
  setColorMode: (colorMode) => set({ colorMode }),
  setFutureMode: (futureMode) => set({ futureMode }),
  setShowUnlinked: (showUnlinked) => set({ showUnlinked }),
  setShowEdges: (showEdges) => set({ showEdges }),
  toggleLevel: (i) =>
    set((s) => ({ hiddenLevels: s.hiddenLevels.includes(i) ? s.hiddenLevels.filter((x) => x !== i) : [...s.hiddenLevels, i] })),
  setHiddenLevels: (hiddenLevels) => set({ hiddenLevels }),
  requestFocus: () => set((s) => ({ focusNonce: s.focusNonce + 1 })),
  requestFit: () => set((s) => ({ fitNonce: s.fitNonce + 1 })),
}));
