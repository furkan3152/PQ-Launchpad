/**
 * Launch milestones (Genesis mint, allowlisted creators, open to everyone). The home rail
 * and the Studio gate both render these, so the two pages always agree.
 */

export type MilestoneState = "done" | "now" | "along" | "next" | "later";

export const MILESTONE_TITLES = ["Genesis mint", "Allowlisted creators", "Open to everyone"] as const;

export function launchMilestones(m: {
  /** Genesis is sold out or its mint has ended. */
  genesisDone: boolean;
  /** Genesis is minting right now. */
  genesisLive: boolean;
  /** Creators on the launch allowlist. */
  allowlistCount: number;
  /** Anyone can launch a collection. */
  launchesOpen: boolean;
}): [MilestoneState, MilestoneState, MilestoneState] {
  const { genesisDone, genesisLive, allowlistCount, launchesOpen } = m;
  return [
    genesisDone || launchesOpen ? "done" : genesisLive ? "now" : "next",
    // Only one step is "now": while Genesis mints, the allowlist runs alongside it.
    launchesOpen ? "done" : allowlistCount > 0 ? (genesisDone ? "now" : "along") : "next",
    launchesOpen ? "now" : "later",
  ];
}
