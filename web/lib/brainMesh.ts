// Loads public/brain/fsaverage5.bin (see ml-worker/scripts/export_brain_mesh.py)
// and precomputes smooth per-vertex network weights for the 3D brain.
import type { SystemId } from "./brain";

export const NETWORK_ORDER: SystemId[] = ["Visual", "SomMot", "DorsAttn", "SalVentAttn", "Limbic", "Cont", "Default"];

export interface BrainMesh {
  nVerts: number;
  pial: Float32Array; // three.js space (x right, y up, z toward viewer's front = posterior)
  inflated: Float32Array;
  index: Uint16Array;
  sulc: Float32Array; // -1..1
  network: Uint8Array; // 0 = medial wall, 1..7 = NETWORK_ORDER
  weights: Float32Array; // nVerts * 7, smoothed membership (sums to 1 outside medial wall)
  texture: Float32Array; // 0.6..1.25, fixed organic variation within a network
}

let cache: Promise<BrainMesh> | null = null;

export function loadBrainMesh(url = "/brain/fsaverage5.bin"): Promise<BrainMesh> {
  if (!cache) cache = fetch(url).then((r) => {
    if (!r.ok) throw new Error(`brain mesh: HTTP ${r.status}`);
    return r.arrayBuffer();
  }).then(parse);
  cache.catch(() => (cache = null));
  return cache;
}

function parse(buf: ArrayBuffer): BrainMesh {
  const dv = new DataView(buf);
  const nV = dv.getUint32(0, true);
  const nF = dv.getUint32(4, true);
  let o = 8;
  const readPos = () => {
    const src = new Int16Array(buf, o, nV * 3);
    o += nV * 3 * 2;
    // RAS (x right, y anterior, z superior) -> three (x right, y up, z = -anterior)
    const out = new Float32Array(nV * 3);
    for (let i = 0; i < nV; i++) {
      out[i * 3] = src[i * 3] / 100;
      out[i * 3 + 1] = src[i * 3 + 2] / 100;
      out[i * 3 + 2] = -src[i * 3 + 1] / 100;
    }
    return out;
  };
  const pial = readPos();
  const inflated = readPos();
  const index = new Uint16Array(buf.slice(o, o + nF * 3 * 2));
  o += nF * 3 * 2;
  const s8 = new Int8Array(buf, o, nV);
  o += nV;
  const network = new Uint8Array(buf.slice(o, o + nV));
  const sulc = Float32Array.from(s8, (x) => x / 127);

  // Neighbour lists from faces, then diffuse one-hot memberships a little so
  // borders between systems blend instead of looking like a jigsaw.
  const nbr: number[][] = Array.from({ length: nV }, () => []);
  for (let f = 0; f < index.length; f += 3) {
    const a = index[f], b = index[f + 1], c = index[f + 2];
    nbr[a].push(b, c);
    nbr[b].push(a, c);
    nbr[c].push(a, b);
  }
  let w = new Float32Array(nV * 7);
  for (let i = 0; i < nV; i++) if (network[i]) w[i * 7 + network[i] - 1] = 1;
  for (let it = 0; it < 4; it++) {
    const next = new Float32Array(nV * 7);
    for (let i = 0; i < nV; i++) {
      const ns = nbr[i];
      for (let k = 0; k < 7; k++) {
        let acc = w[i * 7 + k] * 2;
        for (const j of ns) acc += w[j * 7 + k];
        next[i * 7 + k] = acc / (ns.length + 2);
      }
    }
    w = next;
  }
  for (let i = 0; i < nV; i++) {
    let sum = 0;
    for (let k = 0; k < 7; k++) sum += w[i * 7 + k];
    if (sum > 0) for (let k = 0; k < 7; k++) w[i * 7 + k] /= sum;
  }

  // Fixed, smooth pseudo-random field: cosmetic texture within a system.
  const texture = new Float32Array(nV);
  for (let i = 0; i < nV; i++) {
    const x = pial[i * 3], y = pial[i * 3 + 1], z = pial[i * 3 + 2];
    const n =
      Math.sin(x * 0.11 + 1.3) * Math.cos(y * 0.13 - 0.7) +
      Math.sin(z * 0.09 + y * 0.05 + 2.1) * 0.8 +
      Math.cos(x * 0.21 - z * 0.17) * 0.5;
    texture[i] = 0.92 + 0.22 * (n / 2.3) + 0.12 * Math.max(0, -sulc[i]);
  }
  return { nVerts: nV, pial, inflated, index, sulc, network, weights: w, texture };
}

/** Diverging cold-hot map for a signed deviation d in roughly -1..1.
 *  Below typical -> blue/cyan, above -> red/orange/yellow (fMRI convention). */
export function heat(d: number): [number, number, number, number] {
  const a = Math.min(1, Math.abs(d));
  const th = 0.14;
  if (a < th) return [0, 0, 0, 0];
  const t = (a - th) / (1 - th);
  const alpha = Math.min(1, 0.25 + t * 1.1);
  if (d > 0) {
    // deep red -> red -> orange -> yellow
    const r = 0.62 + 0.38 * Math.min(1, t * 1.6);
    const g = Math.max(0, Math.min(0.92, (t - 0.18) * 1.35));
    const b = Math.max(0, (t - 0.85) * 2.2) * 0.6;
    return [r, g, b, alpha];
  }
  // deep blue -> blue -> cyan
  const r = Math.max(0, (t - 0.75) * 1.2) * 0.6;
  const g = 0.2 + 0.62 * t;
  const b = 0.62 + 0.38 * Math.min(1, t * 1.4);
  return [r, g, b, alpha * 0.9];
}
