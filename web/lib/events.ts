import type { FlaggedEvent } from "./types";

/** Plain-language names for flagged moment types (no jargon). */
export const EVENT_INFO: Record<FlaggedEvent["type"], { name: string; starts: string; plain: string }> = {
  attention_drop: {
    name: "Attention drop",
    starts: "Attention drop begins",
    plain: "Viewers' focus sags here. On a feed, this is where people swipe away.",
  },
  overload_spike: {
    name: "Overload",
    starts: "Overload begins",
    plain: "Too much to take in at once, so viewers stop processing.",
  },
  av_decouple: {
    name: "Picture/sound mismatch",
    starts: "Picture and sound drift apart",
    plain: "What viewers see and what they hear stop matching.",
  },
  comprehension_dead_zone: {
    name: "Message not landing",
    starts: "Message stops landing",
    plain: "Words pass by without turning into meaning.",
  },
};
