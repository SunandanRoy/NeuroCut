"use client";
import { useCallback, useRef, useState } from "react";
import ReportCard from "./ReportCard";
import TimelinePlayer, { type SeekRequest } from "./TimelinePlayer";
import BrainExplorer from "./BrainExplorer";
import FixerPanel from "./FixerPanel";
import type { AnalysisResult, Variant } from "@/lib/types";
import type { SystemId } from "@/lib/brain";

/** Full results experience for one video: report card, synced player and
 *  live brain map, brain explorer, and the fixer with its impact simulator. */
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
  const [system, setSystem] = useState<SystemId>("DorsAttn");
  const playerRef = useRef<HTMLDivElement>(null);
  const explorerRef = useRef<HTMLDivElement>(null);

  const jump = useCallback((t: number) => {
    setSeek({ t, nonce: Date.now() });
    playerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const pickSystem = useCallback((id: SystemId, scroll = false) => {
    setSystem(id);
    if (scroll) explorerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <div className="space-y-5">
      <ReportCard variant={variant} engine={result.engine} onJump={jump} />
      <div ref={playerRef} className="scroll-mt-4">
        <TimelinePlayer variant={variant} videoUrl={videoUrl} seek={seek} selected={system} onSelectSystem={(id) => pickSystem(id, true)} />
      </div>
      <div ref={explorerRef} className="scroll-mt-4">
        <BrainExplorer variant={variant} selected={system} onSelect={(id) => pickSystem(id)} onJump={jump} />
      </div>
      <FixerPanel result={result} variant={variant} onJump={jump} onSystem={(id) => pickSystem(id, true)} />
    </div>
  );
}
