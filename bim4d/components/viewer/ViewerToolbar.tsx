"use client";

import { useState } from "react";
import { Crosshair, Eye, Layers, Maximize, Palette, Ruler } from "lucide-react";
import { useViewerStore, type FutureMode } from "@/bim4d/store/viewerStore";
import { cn } from "@/bim4d/lib/cn";

function Toggle({ active, onClick, title, children }: { active?: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn("flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium", active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100")}
    >
      {children}
    </button>
  );
}

export function ViewerToolbar({ levels, hasSelection }: { levels: string[]; hasSelection: boolean }) {
  const s = useViewerStore();
  const [levelsOpen, setLevelsOpen] = useState(false);
  const futureLabels: Record<FutureMode, string> = { ghost: "Future: ghost", hidden: "Future: hidden", solid: "Future: grey" };
  const nextFuture: Record<FutureMode, FutureMode> = { ghost: "hidden", hidden: "solid", solid: "ghost" };

  return (
    <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur">
      <Toggle active={s.colorMode === "status"} onClick={() => s.setColorMode(s.colorMode === "status" ? "ifc" : "status")} title="Switch between status colors and original IFC colors">
        <Palette className="h-3.5 w-3.5" /> {s.colorMode === "status" ? "Status colors" : "IFC colors"}
      </Toggle>
      <Toggle onClick={() => s.setFutureMode(nextFuture[s.futureMode])} title="How not-started elements are shown">
        <Eye className="h-3.5 w-3.5" /> {futureLabels[s.futureMode]}
      </Toggle>
      <Toggle active={!s.showUnlinked} onClick={() => s.setShowUnlinked(!s.showUnlinked)} title="Show or hide elements without a schedule link">
        {s.showUnlinked ? "Unlinked: shown" : "Unlinked: hidden"}
      </Toggle>
      <Toggle active={s.showEdges} onClick={() => s.setShowEdges(!s.showEdges)} title="Edges">
        <Ruler className="h-3.5 w-3.5" /> Edges
      </Toggle>
      <div className="relative">
        <Toggle active={s.hiddenLevels.length > 0} onClick={() => setLevelsOpen((o) => !o)} title="Show / hide floors">
          <Layers className="h-3.5 w-3.5" /> Floors{s.hiddenLevels.length ? ` (${levels.length - s.hiddenLevels.length}/${levels.length})` : ""}
        </Toggle>
        {levelsOpen && (
          <div className="absolute left-0 top-9 w-52 rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-lg">
            {levels.map((name, i) => (
              <label key={name} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-slate-50">
                <input type="checkbox" checked={!s.hiddenLevels.includes(i)} onChange={() => s.toggleLevel(i)} />
                {name}
              </label>
            ))}
            <div className="mt-1 flex gap-1 border-t border-slate-100 pt-1">
              <button className="flex-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100" onClick={() => s.setHiddenLevels([])}>
                Show all
              </button>
              <button
                className="flex-1 rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                onClick={() => s.setHiddenLevels(levels.map((_, i) => i).slice(1))}
                title="Show only the lowest floor, then add floors one by one"
              >
                Bottom only
              </button>
            </div>
          </div>
        )}
      </div>
      <span className="mx-1 h-5 w-px bg-slate-200" />
      <Toggle onClick={s.requestFit} title="Fit the whole model">
        <Maximize className="h-3.5 w-3.5" /> Fit
      </Toggle>
      <Toggle onClick={s.requestFocus} title="Zoom to the selection (or double-click an element)">
        <Crosshair className={cn("h-3.5 w-3.5", !hasSelection && "opacity-40")} /> Focus
      </Toggle>
    </div>
  );
}
