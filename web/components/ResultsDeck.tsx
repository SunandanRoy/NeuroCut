"use client";
import { useCallback, useRef, useState } from "react";
import Overview from "./Overview";
import Studio, { type SeekRequest } from "./Studio";
import TrackTimeline from "./TrackTimeline";
import FixerPanel from "./FixerPanel";
import type { AnalysisResult, Variant } from "@/lib/types";
import type { SystemId } from "@/lib/brain";

/** Full results workspace for one video. */
export default function ResultsDeck({
  result,
  variant,
  videoUrl,
}: {
  result: AnalysisResult;
  variant: Variant;
  videoUrl?: string | null;
}) {
  const [seek, setSeek] = useState<SeekRequest | null>(null);
  const [time, setTime] = useState(0);
  const [system, setSystem] = useState<SystemId>("DorsAttn");
  // Highlight on the brain only once the user picks a system (click again to clear).
  const [highlight, setHighlight] = useState<SystemId | null>(null);
  const studioRef = useRef<HTMLDivElement>(null);

  const jump = useCallback((t: number, scroll = true) => {
    setSeek({ t, nonce: Date.now() });
    if (scroll) studioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const pickSystem = useCallback((id: SystemId, scroll = false) => {
    setSystem(id);
    setHighlight((h) => (h === id && !scroll ? null : id));
    if (scroll) studioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div className="space-y-4">
      <Overview result={result} variant={variant} onJump={jump} />
      <div ref={studioRef} className="scroll-mt-20">
        <Studio variant={variant} videoUrl={videoUrl} seek={seek} onTime={setTime} selected={system} highlight={highlight} onSelect={pickSystem} />
      </div>
      <TrackTimeline variant={variant} time={time} onSeek={(t) => jump(t, false)} isNeural={result.engine.is_neural} />
      <FixerPanel result={result} variant={variant} onJump={jump} onSystem={(id) => pickSystem(id, true)} />
    </div>
  );
}
