import type { DeliveryInput } from "@krikbuzz/contracts";

export interface CalculatedDelivery {
  extraRuns: number;
  totalRuns: number;
  isLegalDelivery: boolean;
  countsAsWicket: boolean;
}

/**
 * Calculate a delivery from structured inputs only.
 * A wide or no-ball does not consume one of the six legal balls in an over.
 */
export function calculateDelivery(input: DeliveryInput): CalculatedDelivery {
  const extraRuns =
    input.extras.byes +
    input.extras.legByes +
    input.extras.wides +
    input.extras.noBalls +
    input.extras.penalty;

  const isLegalDelivery =
    input.extras.wides === 0 && input.extras.noBalls === 0;
  const countsAsWicket =
    input.wicket !== null && input.wicket.kind !== "retired_hurt";

  return {
    extraRuns,
    totalRuns: input.batterRuns + extraRuns,
    isLegalDelivery,
    countsAsWicket,
  };
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) {
    return 0;
  }

  return Number(((runs * 6) / legalBalls).toFixed(2));
}
