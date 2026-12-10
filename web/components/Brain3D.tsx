"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { heat, loadBrainMesh, NETWORK_ORDER, type BrainMesh } from "@/lib/brainMesh";
import { SYSTEM_BY_ID, type SystemId } from "@/lib/brain";

export type BrainView = "left" | "right" | "top" | "front" | "back";
const VIEWS: Record<BrainView, [number, number, number]> = {
  left: [-1, 0.12, 0.02],
  right: [1, 0.12, 0.02],
  top: [0.001, 1, 0.08],
  front: [0, 0.12, -1],
  back: [0, 0.12, 1],
};
const DIST = 340;

/** Real cortical surface (fsaverage5, 20,484 vertices) with each of the 7
 *  brain systems coloured by its predicted activity on a diverging map:
 *  warm = above typical, cool = below. */
export default function Brain3D({
  levels,
  idle = false,
  selected,
  onSelect,
  view = "left",
  inflate = 0,
  autoRotate = false,
  className = "",
  height = 320,
}: {
  levels?: Partial<Record<SystemId, number>> | null;
  idle?: boolean;
  selected?: SystemId | null;
  onSelect?: (id: SystemId) => void;
  view?: BrainView;
  inflate?: number;
  autoRotate?: boolean;
  className?: string;
  height?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const state = useRef<{
    target: Float32Array;
    current: Float32Array;
    selected: number;
    hover: number;
    inflate: number;
    view: BrainView;
    viewChanged: boolean;
    autoRotate: boolean;
    idle: boolean;
  }>({
    target: new Float32Array(7),
    current: new Float32Array(7),
    selected: -1,
    hover: -1,
    inflate: 0,
    view: "left",
    viewChanged: true,
    autoRotate: false,
    idle: false,
  });
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [tip, setTip] = useState<{ x: number; y: number; id: SystemId } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  // Push props into the render loop without re-creating the scene.
  useEffect(() => {
    const s = state.current;
    NETWORK_ORDER.forEach((id, k) => {
      const v = levels?.[id];
      s.target[k] = v == null ? 0 : Math.max(-1, Math.min(1, (v - 50) / 28));
    });
  }, [levels]);
  useEffect(() => {
    state.current.selected = selected ? NETWORK_ORDER.indexOf(selected) : -1;
  }, [selected]);
  useEffect(() => {
    state.current.inflate = inflate;
  }, [inflate]);
  useEffect(() => {
    state.current.view = view;
    state.current.viewChanged = true;
  }, [view]);
  useEffect(() => {
    state.current.autoRotate = autoRotate;
    state.current.idle = idle;
  }, [autoRotate, idle]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let raf = 0;
    let visible = true;
    let cleanup = () => {};

    loadBrainMesh()
      .then((mesh) => {
        if (disposed) return;
        cleanup = mount(el, mesh);
        setStatus("ready");
      })
      .catch(() => !disposed && setStatus("error"));

    function mount(el: HTMLDivElement, m: BrainMesh) {
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
      } catch {
        setStatus("error");
        return () => {};
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      el.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(28, 1, 10, 3000);
      camera.position.set(-DIST, 40, 0);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x202028, 0.75));
      // Positions are in the camera's frame (camera looks down -z): the group
      // is rotated with the camera so every view is lit the same way.
      const key = new THREE.DirectionalLight(0xffffff, 1.7);
      key.position.set(-260, 320, 420);
      const fill = new THREE.DirectionalLight(0xb9c3ff, 0.5);
      fill.position.set(380, -40, 300);
      const rim = new THREE.DirectionalLight(0x8fa0ff, 1.1);
      rim.position.set(0, 220, -420);
      const lights = new THREE.Group();
      lights.add(key, fill, rim);
      scene.add(lights);

      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(m.pial, 3));
      geo.setIndex(new THREE.BufferAttribute(m.index, 1));
      geo.computeVertexNormals();
      const ig = new THREE.BufferGeometry();
      ig.setAttribute("position", new THREE.BufferAttribute(m.inflated, 3));
      ig.setIndex(new THREE.BufferAttribute(m.index, 1));
      ig.computeVertexNormals();
      geo.morphAttributes.position = [new THREE.BufferAttribute(m.inflated, 3)];
      geo.morphAttributes.normal = [ig.getAttribute("normal") as THREE.BufferAttribute];
      const colors = new Float32Array(m.nVerts * 3);
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geo.computeBoundingSphere();

      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.02 });
      const brain = new THREE.Mesh(geo, mat);
      brain.morphTargetInfluences = [0];
      scene.add(brain);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableZoom = false;
      controls.enablePan = false;
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.rotateSpeed = 0.7;
      controls.autoRotateSpeed = 0.9;

      // Base cortex colour from sulcal depth: gyri light, sulci dark.
      const base = new Float32Array(m.nVerts);
      for (let i = 0; i < m.nVerts; i++) base[i] = m.network[i] ? 0.56 - 0.3 * m.sulc[i] : 0.22;

      const paint = () => {
        const s = state.current;
        const sel = s.selected;
        for (let i = 0; i < m.nVerts; i++) {
          const b = base[i];
          let r = b, g = b * 0.985, bl = b * 0.97;
          if (m.network[i]) {
            let d = 0;
            let selW = 0;
            for (let k = 0; k < 7; k++) {
              const w = m.weights[i * 7 + k];
              d += w * s.current[k];
              if (k === sel) selW = w;
            }
            d *= m.texture[i];
            const [hr, hg, hb, a0] = heat(d);
            let a = a0;
            if (sel >= 0) {
              a *= 0.45 + 0.55 * selW;
              const lift = 0.22 * selW;
              r += lift * 0.6;
              g += lift * 0.65;
              bl += lift * 0.9;
              if (selW < 0.5) {
                r *= 0.78;
                g *= 0.78;
                bl *= 0.8;
              }
            }
            r = r * (1 - a) + hr * a;
            g = g * (1 - a) + hg * a;
            bl = bl * (1 - a) + hb * a;
          }
          // sRGB -> linear (the renderer outputs sRGB)
          colors[i * 3] = r * r;
          colors[i * 3 + 1] = g * g;
          colors[i * 3 + 2] = bl * bl;
        }
        geo.attributes.color.needsUpdate = true;
      };

      const resize = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / Math.max(h, 1);
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();
      const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
      io.observe(el);

      // Hover / click picking.
      const ray = new THREE.Raycaster();
      const ptr = new THREE.Vector2();
      let pending: PointerEvent | null = null;
      let downAt = { x: 0, y: 0 };
      const pick = (ev: PointerEvent): number => {
        const r = renderer.domElement.getBoundingClientRect();
        ptr.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ptr, camera);
        const hit = ray.intersectObject(brain, false)[0];
        if (!hit?.face) return -1;
        const n = m.network[hit.face.a];
        return n ? n - 1 : -1;
      };
      const onMove = (ev: PointerEvent) => (pending = ev);
      const onLeave = () => {
        pending = null;
        state.current.hover = -1;
        setTip(null);
      };
      const onDown = (ev: PointerEvent) => (downAt = { x: ev.clientX, y: ev.clientY });
      const onUp = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 4) return;
        const k = pick(ev);
        if (k >= 0) onSelectRef.current?.(NETWORK_ORDER[k]);
      };
      const cv = renderer.domElement;
      cv.addEventListener("pointermove", onMove);
      cv.addEventListener("pointerleave", onLeave);
      cv.addEventListener("pointerdown", onDown);
      cv.addEventListener("pointerup", onUp);

      const clock = new THREE.Clock();
      let lastPaint = -1;
      const camGoal = new THREE.Vector3();
      let flying = 0;
      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (!visible) return;
        const s = state.current;
        const dt = Math.min(0.05, clock.getDelta());
        const t = clock.elapsedTime;

        if (s.idle) {
          for (let k = 0; k < 7; k++) s.target[k] = 0.85 * Math.sin(t * 0.9 + k * 1.7) * Math.sin(t * 0.37 + k);
        }
        let changed = false;
        for (let k = 0; k < 7; k++) {
          const next = s.current[k] + (s.target[k] - s.current[k]) * Math.min(1, dt * 6);
          if (Math.abs(next - s.current[k]) > 1e-4) changed = true;
          s.current[k] = next;
        }
        const sig = s.selected * 10 + 1;
        if (changed || sig !== lastPaint) {
          paint();
          lastPaint = sig;
        }
        const infl = brain.morphTargetInfluences!;
        infl[0] += (s.inflate - infl[0]) * Math.min(1, dt * 5);

        if (s.viewChanged) {
          const v = VIEWS[s.view];
          camGoal.set(v[0], v[1], v[2]).normalize().multiplyScalar(DIST);
          flying = 1;
          s.viewChanged = false;
        }
        if (flying > 0) {
          const from = camera.position.clone().normalize();
          const to = camGoal.clone().normalize();
          from.lerp(to, Math.min(1, dt * 5)).normalize();
          camera.position.copy(from.multiplyScalar(camera.position.length()));
          if (from.angleTo(to) < 0.01) flying = 0;
        }
        // Inflated hemispheres are wider: back the camera off as they inflate.
        const want = DIST * (1 + 0.3 * infl[0]);
        const len = camera.position.length();
        camera.position.multiplyScalar((len + (want - len) * Math.min(1, dt * 5)) / len);
        controls.autoRotate = s.autoRotate && flying === 0;
        controls.update();
        lights.quaternion.copy(camera.quaternion);

        if (pending) {
          const ev = pending;
          pending = null;
          const k = pick(ev);
          if (k !== s.hover) {
            s.hover = k;
            cv.style.cursor = k >= 0 && onSelectRef.current ? "pointer" : "grab";
          }
          const r = cv.getBoundingClientRect();
          setTip(k >= 0 ? { x: ev.clientX - r.left, y: ev.clientY - r.top, id: NETWORK_ORDER[k] } : null);
        }
        renderer.render(scene, camera);
      };
      tick();

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        cv.removeEventListener("pointermove", onMove);
        cv.removeEventListener("pointerleave", onLeave);
        cv.removeEventListener("pointerdown", onDown);
        cv.removeEventListener("pointerup", onUp);
        controls.dispose();
        geo.dispose();
        ig.dispose();
        mat.dispose();
        renderer.dispose();
        cv.remove();
      };
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, []);

  const lv = tip && levels?.[tip.id];
  return (
    <div className={`relative select-none ${className}`} style={{ height }}>
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {status === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center text-xs subtle">Loading cortex model…</div>
      )}
      {status === "error" && (
        <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs subtle">
          3D view unavailable in this browser (WebGL is off).
        </div>
      )}
      {tip && (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-[var(--border-strong)] bg-[#0d0d10]/95 px-2 py-1 text-xs shadow-lg"
          style={{ left: Math.min(tip.x + 12, (host.current?.clientWidth ?? 300) - 150), top: tip.y + 12 }}
        >
          <div className="font-medium">{SYSTEM_BY_ID[tip.id].name}</div>
          {typeof lv === "number" && <div className="num subtle">Activity {Math.round(lv)} · typical 50</div>}
        </div>
      )}
    </div>
  );
}

/** Colour scale legend matching `heat()`. */
export function HeatLegend() {
  return (
    <div className="flex items-center gap-2 text-[11px] subtle">
      <span>Below typical</span>
      <div
        className="h-1.5 w-28 rounded-full"
        style={{ background: "linear-gradient(90deg,#9ee6ff,#3aa0f0,#59616e 48%,#59616e 52%,#c0302a,#ff7a1a,#ffe15a)" }}
      />
      <span>Above typical</span>
    </div>
  );
}
