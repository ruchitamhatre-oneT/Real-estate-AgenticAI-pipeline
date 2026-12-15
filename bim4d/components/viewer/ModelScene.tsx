"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useViewerStore } from "@/bim4d/store/viewerStore";
import type { Status } from "@/bim4d/types/status.types";

interface Props {
  url: string;
  statusOf: (gid: string) => Status;
  colors: Record<Status, string>;
  levelOf: Map<string, number>;
  selected: Set<string>;
  onPick: (gid: string, additive: boolean) => void;
  onFocusPick: (gid: string) => void;
  onProgress: (pct: number | null) => void;
  onError: (msg: string) => void;
}

const GHOST_COLOR = "#94a3b8";
const SELECT_EMISSIVE = new THREE.Color("#facc15");
const HOVER_EMISSIVE = new THREE.Color("#ffffff");

type Index = Map<string, THREE.Mesh[]>;

/** Loads the GLB, indexes meshes by IFC GlobalId, applies status colors, handles picking and camera moves. */
export function ModelScene({ url, statusOf, colors, levelOf, selected, onPick, onFocusPick, onProgress, onError }: Props) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const getState = useThree((s) => s.get);
  const getControls = () => getState().controls as unknown as { target: THREE.Vector3; update: () => void } | null;
  const [root, setRoot] = useState<THREE.Group | null>(null);
  const [index, setIndex] = useState<Index | null>(null);
  const [extent, setExtent] = useState(50);
  const materials = useRef(new Map<string, THREE.Material>());
  const edgeMat = useMemo(() => new THREE.LineBasicMaterial({ color: "#1e293b", transparent: true, opacity: 0.28 }), []);
  const edgeGhostMat = useMemo(() => new THREE.LineBasicMaterial({ color: "#475569", transparent: true, opacity: 0.07, depthWrite: false }), []);
  const ifcSelectMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#facc15", emissive: SELECT_EMISSIVE, emissiveIntensity: 0.35, side: THREE.DoubleSide }), []);

  const { hovered, colorMode, futureMode, showUnlinked, showEdges, hiddenLevels, focusNonce, fitNonce, setHovered } = useViewerStore();

  // ---------- load ----------
  useEffect(() => {
    let cancelled = false;
    onProgress(0);
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        if (cancelled) return;
        const idx: Index = new Map();
        const meshes: THREE.Mesh[] = [];
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          let n: THREE.Object3D | null = mesh;
          let gid: string | undefined;
          while (n) {
            if (n.userData?.globalId) {
              gid = n.userData.globalId as string;
              break;
            }
            n = n.parent;
          }
          if (!gid) return;
          mesh.userData.gid = gid;
          mesh.userData.orig = mesh.material;
          const list = idx.get(gid) ?? [];
          list.push(mesh);
          idx.set(gid, list);
          meshes.push(mesh);
        });
        if (meshes.length < 20000) {
          for (const mesh of meshes) {
            const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25), edgeMat);
            edges.userData.isEdge = true;
            edges.raycast = () => undefined;
            mesh.add(edges);
          }
        }
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        setExtent(Math.max(size.x, size.z, 10));
        setRoot(gltf.scene);
        setIndex(idx);
        onProgress(null);
        fitTo(box, 0.95, true);
      },
      (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      },
      (err) => {
        if (!cancelled) onError(err instanceof Error ? err.message : "Could not load the 3D model");
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // dispose GPU resources when the model changes
  useEffect(() => {
    return () => {
      root?.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    };
  }, [root]);

  // ---------- materials ----------
  const material = (color: string, opacity: number, emissive?: THREE.Color, intensity = 0): THREE.Material => {
    const key = `${color}|${opacity}|${emissive?.getHexString() ?? ""}|${intensity}`;
    let m = materials.current.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.78,
        metalness: 0.02,
        transparent: opacity < 1,
        opacity,
        depthWrite: opacity >= 0.5,
        side: THREE.DoubleSide,
        emissive: emissive ?? new THREE.Color("#000000"),
        emissiveIntensity: intensity,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      materials.current.set(key, m);
    }
    return m;
  };

  const state = useRef({ statusOf, colors, levelOf, selected, hovered, colorMode, futureMode, showUnlinked, showEdges, hiddenLevels });
  state.current = { statusOf, colors, levelOf, selected, hovered, colorMode, futureMode, showUnlinked, showEdges, hiddenLevels };

  const applyOne = (gid: string, meshes: THREE.Mesh[]) => {
    const s = state.current;
    const status = s.statusOf(gid);
    const level = s.levelOf.get(gid);
    const isSel = s.selected.has(gid);
    const isHover = s.hovered === gid;
    let visible = level === undefined || !s.hiddenLevels.includes(level);
    let ghost = false;
    let mat: THREE.Material | null = null;

    if (s.colorMode === "ifc") {
      mat = isSel ? ifcSelectMat : null;
    } else {
      if (status === "no_link" && !s.showUnlinked && !isSel) visible = false;
      if (status === "not_started" && !isSel) {
        if (s.futureMode === "hidden") visible = false;
        if (s.futureMode === "ghost") ghost = true;
      }
      const color = ghost ? GHOST_COLOR : s.colors[status] ?? "#cccccc";
      const opacity = ghost ? 0.12 : status === "no_link" ? 0.6 : 1;
      if (isSel) mat = material(color, 1, SELECT_EMISSIVE, 0.45);
      else if (isHover) mat = material(color, Math.max(opacity, 0.35), HOVER_EMISSIVE, 0.22);
      else mat = material(color, opacity);
    }
    for (const mesh of meshes) {
      mesh.visible = visible;
      mesh.material = mat ?? (mesh.userData.orig as THREE.Material);
      mesh.userData.ghost = ghost;
      mesh.renderOrder = ghost ? 2 : 0;
      for (const child of mesh.children) {
        if (child.userData.isEdge) {
          const line = child as THREE.LineSegments;
          line.visible = s.showEdges;
          line.material = ghost ? edgeGhostMat : edgeMat;
        }
      }
    }
  };

  // full repaint when status/date/filters change (every element can look different)
  useEffect(() => {
    if (!index) return;
    for (const [gid, meshes] of index) applyOne(gid, meshes);
    lastSelected.current = state.current.selected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, statusOf, colors, levelOf, colorMode, futureMode, showUnlinked, showEdges, hiddenLevels]);

  // A click only changes the elements that entered or left the selection, so repaint just those.
  // (Repainting the whole model on every click is what made clicking feel slow.)
  const lastSelected = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!index) return;
    const prev = lastSelected.current;
    lastSelected.current = selected;
    if (prev === selected) return;
    for (const gid of prev) if (!selected.has(gid) && index.has(gid)) applyOne(gid, index.get(gid)!);
    for (const gid of selected) if (!prev.has(gid) && index.has(gid)) applyOne(gid, index.get(gid)!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, index]);

  // hover only repaints the two affected elements
  const lastHover = useRef<string | null>(null);
  useEffect(() => {
    if (!index) return;
    const prev = lastHover.current;
    lastHover.current = hovered;
    if (prev && index.has(prev)) applyOne(prev, index.get(prev)!);
    if (hovered && index.has(hovered)) applyOne(hovered, index.get(hovered)!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered, index]);

  // ---------- camera ----------
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const pendingFit = useRef<{ box: THREE.Box3; factor: number } | null>(null);

  function fitTo(box: THREE.Box3, factor: number, instant = false) {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 1);
    const fov = (camera.fov * Math.PI) / 180;
    const aspect = Math.max(0.5, camera.aspect || 1);
    const fit = fov * Math.min(1, aspect); // narrow canvases need more distance
    const dist = (radius / Math.sin(fit / 2)) * factor;
    const dir = new THREE.Vector3(1, 0.75, 1.15).normalize();
    const pos = center.clone().add(dir.multiplyScalar(dist));
    camera.near = Math.max(0.05, dist / 500);
    camera.far = dist * 50;
    camera.updateProjectionMatrix();
    const controls = getControls();
    if (!controls) {
      pendingFit.current = { box: box.clone(), factor };
      return;
    }
    if (instant) {
      camera.position.copy(pos);
      controls.target.copy(center);
      controls.update();
      goal.current = null;
    } else {
      goal.current = { pos, target: center };
    }
  }

  useFrame(() => {
    const controls = getControls();
    if (pendingFit.current && controls) {
      const p = pendingFit.current;
      pendingFit.current = null;
      fitTo(p.box, p.factor, true);
    }
    const g = goal.current;
    if (!g || !controls) return;
    camera.position.lerp(g.pos, 0.14);
    controls.target.lerp(g.target, 0.14);
    controls.update();
    if (camera.position.distanceTo(g.pos) < 0.01 && controls.target.distanceTo(g.target) < 0.01) goal.current = null;
  });

  useEffect(() => {
    if (fitNonce && root) fitTo(new THREE.Box3().setFromObject(root), 0.95);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce]);

  useEffect(() => {
    if (!focusNonce || !index || selected.size === 0) return;
    const box = new THREE.Box3();
    for (const gid of selected) for (const m of index.get(gid) ?? []) box.expandByObject(m);
    fitTo(box, 1.4);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce]);

  // ---------- picking ----------
  const pick = (e: ThreeEvent<MouseEvent | PointerEvent>): string | null => {
    const hits = e.intersections.filter((i) => {
      const o = i.object as THREE.Mesh;
      if (!o.isMesh || !o.userData.gid) return false;
      let n: THREE.Object3D | null = o;
      while (n) {
        if (!n.visible) return false;
        n = n.parent;
      }
      return true;
    });
    const solid = hits.find((h) => !h.object.userData.ghost);
    const hit = solid ?? hits[0];
    return hit ? (hit.object.userData.gid as string) : null;
  };

  if (!root) return null;
  return (
    <>
      <primitive
        object={root}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 4) return;
          e.stopPropagation();
          const gid = pick(e);
          if (gid) onPick(gid, e.nativeEvent.ctrlKey || e.nativeEvent.metaKey || e.nativeEvent.shiftKey);
        }}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          const gid = pick(e);
          if (gid) onFocusPick(gid);
        }}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHovered(pick(e));
        }}
        onPointerOut={() => setHovered(null)}
      />
      <gridHelper args={[extent * 2.5, 50, "#cbd5e1", "#e2e8f0"]} position={[0, -0.02, 0]} />
    </>
  );
}
