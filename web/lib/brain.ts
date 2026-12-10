// Plain-language guide to the 7 large-scale brain systems NeuroCut reads.
// The engine predicts activity on the cortex, groups it into these 7
// systems (Yeo-7 atlas), then combines them into the 5 metrics.
// Keep the wording jargon-free: the scientific name is a footnote only.
import type { MetricKey } from "./types.ts";

export type SystemId = "DorsAttn" | "SalVentAttn" | "Default" | "Cont" | "Limbic" | "Visual" | "SomMot";

export interface BrainSystem {
  id: SystemId;
  name: string; // friendly name shown first
  nickname: string;
  emoji: string;
  science: string; // footnote
  where: string;
  does: string;
  triggers: string[];
  drains: string[];
  /** Metrics this system feeds, strongest first. The first sets its colour. */
  metrics: MetricKey[];
}

export const BRAIN_SYSTEMS: BrainSystem[] = [
  {
    id: "DorsAttn",
    name: "Focus Spotlight",
    nickname: "decides where eyes and mind point",
    emoji: "🔦",
    science: "Dorsal attention network (frontal eye fields, intraparietal sulcus)",
    where: "Top of the head, front and back",
    does: "Locks the viewer onto what matters on screen and holds it there.",
    triggers: ["Movement and new shots", "A clear focal point", "Faces and hands doing something", "Text that appears as it is said"],
    drains: ["Static frames held too long", "Busy frames with no focal point", "Repeating the same shot"],
    metrics: ["attention"],
  },
  {
    id: "SalVentAttn",
    name: "Surprise Radar",
    nickname: "notices what is new or important",
    emoji: "📡",
    science: "Salience / ventral attention network (anterior insula, anterior cingulate)",
    where: "Deep in the middle, behind the temples",
    does: "Flags surprises and stakes, and pulls attention back when it wanders.",
    triggers: ["Pattern breaks and reveals", "Sound hits and music drops", "A question or a bold claim", "Stakes: what could go wrong"],
    drains: ["Predictable rhythm", "Flat delivery", "No change for several seconds"],
    metrics: ["attention", "emotional_salience"],
  },
  {
    id: "Default",
    name: "Storyteller",
    nickname: "turns what it sees into meaning",
    emoji: "📖",
    science: "Default mode network (medial prefrontal, posterior cingulate, angular gyrus)",
    where: "Along the midline and the sides at the back",
    does: "Connects ideas into a story, links them to the viewer's own life, and makes the message stick.",
    triggers: ["A clear narrative arc", "Relatable examples", "'You' language and personal stakes", "One idea at a time"],
    drains: ["Jumping between topics", "Abstract jargon", "Lists with no story"],
    metrics: ["comprehension"],
  },
  {
    id: "Cont",
    name: "Juggler",
    nickname: "holds and works with information",
    emoji: "🤹",
    science: "Fronto-parietal control network (lateral prefrontal, posterior parietal)",
    where: "Sides of the forehead and upper back of the head",
    does: "Keeps several facts in mind at once. Some work keeps viewers engaged; too much and they give up.",
    triggers: ["Numbers and statistics", "Dense on-screen text", "Fast speech over busy visuals", "Multi-step instructions"],
    drains: ["Simple, uncluttered visuals", "A pause after each key fact", "Showing exactly what is being said"],
    metrics: ["cognitive_load", "comprehension"],
  },
  {
    id: "Limbic",
    name: "Gut Feeling",
    nickname: "decides whether it cares",
    emoji: "💗",
    science: "Limbic network (orbitofrontal cortex, temporal pole)",
    where: "Underside of the front and the tips of the temples",
    does: "Attaches value and emotion: delight, worry, desire. Emotional moments are remembered best.",
    triggers: ["Faces showing emotion", "Music with a mood", "Personal stakes and payoffs", "Humour"],
    drains: ["Neutral stock footage", "Monotone voice", "No human presence"],
    metrics: ["emotional_salience"],
  },
  {
    id: "Visual",
    name: "Visual Cortex",
    nickname: "processes everything on screen",
    emoji: "👁️",
    science: "Visual network (occipital cortex)",
    where: "Back of the head",
    does: "Handles shapes, colour and motion. In sync with the sound, it makes the video feel tight.",
    triggers: ["Cuts on the beat", "Visuals that match the words", "Contrast and motion"],
    drains: ["B-roll unrelated to the voiceover", "Cuts that ignore the audio rhythm"],
    metrics: ["av_sync"],
  },
  {
    id: "SomMot",
    name: "Sound & Body",
    nickname: "hears voice, music and movement",
    emoji: "🎧",
    science: "Somatomotor network, incl. auditory cortex (central sulcus, superior temporal)",
    where: "A band over the top of the head and down to the ears",
    does: "Tracks speech, rhythm and movement. When it moves with the visuals, picture and sound feel like one.",
    triggers: ["Clear voice", "Rhythmic music", "On-screen action synced to sound"],
    drains: ["Muddy audio", "Music fighting the voice", "Sound effects off the beat"],
    metrics: ["av_sync"],
  },
];

export const SYSTEM_BY_ID = Object.fromEntries(BRAIN_SYSTEMS.map((s) => [s.id, s])) as Record<SystemId, BrainSystem>;

/** Which brain systems drive each metric (mirrors ml-worker atlas_mapper.compute_metrics). */
export const METRIC_SYSTEMS: Record<MetricKey, SystemId[]> = {
  attention: ["DorsAttn", "SalVentAttn"],
  comprehension: ["Default", "Cont"],
  cognitive_load: ["Cont", "Default"],
  emotional_salience: ["Limbic", "SalVentAttn"],
  av_sync: ["Visual", "SomMot"],
};

/** What each metric means, in plain words. */
export const METRIC_STORY: Record<MetricKey, { what: string; high: string; low: string; icon: string }> = {
  attention: {
    icon: "🎯",
    what: "How locked-in the average viewer is.",
    high: "Eyes glued. This is where thumbs stop scrolling.",
    low: "Minds drifting. On a feed, this is where people swipe.",
  },
  comprehension: {
    icon: "💡",
    what: "How well the message is turning into meaning.",
    high: "The point is landing and likely to be remembered.",
    low: "Words are passing by without sticking.",
  },
  cognitive_load: {
    icon: "🧮",
    what: "How hard the brain is working to keep up. Some is good; too much is not.",
    high: "Too much at once: viewers will tune out to cope.",
    low: "Easy to follow, maybe too easy if it stays low.",
  },
  emotional_salience: {
    icon: "💗",
    what: "How much viewers feel something.",
    high: "Emotional pull: the part people remember and share.",
    low: "Neutral. Informative, but not moving.",
  },
  av_sync: {
    icon: "🎬",
    what: "How tightly picture and sound move together.",
    high: "Picture and sound feel like one thing.",
    low: "What viewers see and hear feel disconnected.",
  },
};

/** Activity level (0-100) for each system, estimated from the metrics it
 *  feeds (first metric weighted double). An approximation for display: the
 *  result JSON carries metrics, not per-system curves. */
export function systemLevels(values: Record<MetricKey, number>): Record<SystemId, number> {
  const out = {} as Record<SystemId, number>;
  for (const s of BRAIN_SYSTEMS) {
    // The Juggler is read from load alone; comprehension is listed for impact only.
    const ms = s.id === "Cont" ? (["cognitive_load"] as MetricKey[]) : s.metrics;
    const w = ms.map((_, i) => (i === 0 ? 2 : 1));
    out[s.id] = ms.reduce((a, m, i) => a + (values[m] ?? 50) * w[i], 0) / w.reduce((a, b) => a + b, 0);
  }
  return out;
}

/** Fixed categorical slot per metric (colour follows the entity, never rank). */
export const METRIC_COLORS: Record<MetricKey, string> = {
  attention: "var(--series-1)",
  comprehension: "var(--series-2)",
  cognitive_load: "var(--series-3)",
  emotional_salience: "var(--series-4)",
  av_sync: "var(--series-5)",
};

export const systemColor = (id: SystemId) => METRIC_COLORS[SYSTEM_BY_ID[id].metrics[0]];

/** One plain sentence about what the average viewer is doing right now. */
export function narrate(values: Record<MetricKey, number>): { icon: string; text: string; metric: MetricKey } {
  let best: MetricKey = "attention";
  let dev = -1;
  for (const m of Object.keys(values) as MetricKey[]) {
    const d = Math.abs((values[m] ?? 50) - 50);
    if (d > dev) {
      dev = d;
      best = m;
    }
  }
  const v = values[best] ?? 50;
  const s = METRIC_STORY[best];
  if (dev < 8) return { icon: "〰️", text: "Steady state: nothing unusual is happening for the viewer.", metric: best };
  return { icon: s.icon, text: v >= 50 ? s.high : s.low, metric: best };
}

export const METRIC_LABELS_SHORT: Record<MetricKey, string> = {
  attention: "attention",
  comprehension: "comprehension",
  cognitive_load: "cognitive load",
  emotional_salience: "emotional salience",
  av_sync: "picture/sound sync",
};
