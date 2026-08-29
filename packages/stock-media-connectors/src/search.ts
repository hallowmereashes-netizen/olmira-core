import {
  ProviderError,
  runWithRetry,
  type ProviderOperationOptions,
  type RetryPolicy,
  type RetryScheduler,
} from "@olmira/core-provider-connectors/server";
import type { OrderedSearchTerm, StockMediaCandidate, StockMediaOwnership, StockMediaType } from "./contracts.js";
import type { StockMediaProvider } from "./provider.js";

export interface StockMediaSearchPlan extends StockMediaOwnership {
  requestId: string;
  mediaType: StockMediaType;
  terms: readonly OrderedSearchTerm[];
  limitPerTerm: number;
  orientation?: "landscape" | "portrait" | "square";
}

export const executeStockMediaSearch = async (
  provider: StockMediaProvider,
  plan: StockMediaSearchPlan,
  dependencies?: { retryPolicy?: RetryPolicy; retryScheduler?: RetryScheduler },
  options?: ProviderOperationOptions,
): Promise<StockMediaCandidate[]> => {
  if (options?.signal?.aborted) throw new ProviderError("OPERATION_CANCELLED");
  const candidates: StockMediaCandidate[] = [];
  const seen = new Set<string>();
  const terms = [...plan.terms].sort((a, b) => a.sceneOrder - b.sceneOrder || a.termOrder - b.termOrder);
  for (const term of terms) {
    const rows = await runWithRetry(
      () => provider.search({
        requestId: plan.requestId,
        channelId: plan.channelId,
        projectId: plan.projectId,
        sceneId: term.sceneId,
        sceneOrder: term.sceneOrder,
        query: term.term,
        searchTermOrder: term.termOrder,
        mediaType: plan.mediaType,
        limit: plan.limitPerTerm,
        orientation: plan.orientation,
      }, options),
      dependencies?.retryPolicy,
      dependencies?.retryScheduler,
      options?.signal,
    );
    for (const row of [...rows].sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))) {
      if (row.channelId !== plan.channelId || row.projectId !== plan.projectId) {
        throw new ProviderError("INVALID_OWNERSHIP");
      }
      const identity = `${term.sceneId}:${row.provider}:${row.sourceId}`;
      if (!seen.has(identity)) { seen.add(identity); candidates.push(row); }
    }
  }
  return candidates;
};
