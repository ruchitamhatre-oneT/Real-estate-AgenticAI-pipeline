"use client";

import { useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { AlertTriangle } from "lucide-react";
import { ModelScene } from "./ModelScene";
import type { Status } from "@/bim4d/types/status.types";

export interface BimViewerProps {
  url: string;
  statusOf: (gid: string) => Status;
  colors: Record<Status, string>;
  levelOf: Map<string, number>;
  selected: Set<string>;
  onPick: (gid: string, additive: boolean) => void;
  onFocusPick: (gid: string) => void;
  onClear: () => void;
}

export default function BimViewer(props: BimViewerProps) {
  const [progress, setProgress] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="relative h-full w-full">
      <Canvas
        camera={{ fov: 45, position: [40, 30, 40], near: 0.1, far: 5000 }}
        dpr={[1, 2]}
        gl={{ antialias: true, preserveDrawingBuffer: false }}
        onPointerMissed={(e) => {
          if (e.type === "click") props.onClear();
        }}
      >
        <color attach="background" args={["#eef2f7"]} />
        <hemisphereLight args={["#ffffff", "#94a3b8", 0.85]} />
        <directionalLight position={[60, 90, 40]} intensity={1.35} />
        <directionalLight position={[-50, 40, -60]} intensity={0.45} />
        <ambientLight intensity={0.25} />
        <ModelScene {...props} onProgress={setProgress} onError={setError} />
        <OrbitControls makeDefault enableDamping dampingFactor={0.12} screenSpacePanning maxPolarAngle={Math.PI * 0.495} />
      </Canvas>
      {progress !== null && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="rounded-lg bg-white/90 px-4 py-3 text-sm shadow">
            Loading 3D model… {progress > 0 ? `${progress}%` : ""}
            <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-2 rounded-lg bg-white px-4 py-3 text-sm text-red-700 shadow">
            <AlertTriangle className="h-4 w-4" /> {error}
          </div>
        </div>
      )}
    </div>
  );
}
