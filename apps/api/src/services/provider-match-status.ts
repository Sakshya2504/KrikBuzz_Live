export interface ProviderMatchStatusInput {
  matchEnded?: boolean | null;
  matchStarted?: boolean | null;
  status?: string | null;
}

/** Classify provider status text without matching partial words like "incomplete". */
export function statusFromProvider(
  match: ProviderMatchStatusInput,
): "scheduled" | "live" | "completed" {
  if (match.matchEnded === true) return "completed";

  const status = (match.status ?? "").toLowerCase();
  if (
    /\b(?:won|drawn?|tied|tie|no result|match ended|match finished|abandoned|cancelled|complet(?:e|ed))\b/.test(
      status,
    )
  ) {
    return "completed";
  }
  if (
    match.matchStarted === true ||
    /\b(?:live|in progress|innings|batting|day \d)\b/.test(status)
  ) {
    return "live";
  }
  return "scheduled";
}
