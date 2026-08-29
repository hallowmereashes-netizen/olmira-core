import type { OrderedSearchTerm, StockMediaScene } from "./contracts.js";

const STOP_WORDS = new Set(["and", "the", "bir", "ile", "ve", "bu", "için", "icin"]);
const normalize = (value: string): string => value.normalize("NFKC").trim().replace(/\s+/g, " ");

export const deriveOrderedSearchTerms = (
  scenes: readonly StockMediaScene[],
  maxTermsPerScene = 3,
): OrderedSearchTerm[] => [...scenes]
  .sort((left, right) => left.order - right.order || left.sceneId.localeCompare(right.sceneId))
  .flatMap((scene) => {
    const explicit = (scene.explicitSearchTerms ?? []).map(normalize).filter(Boolean);
    const words = normalize(scene.text).toLocaleLowerCase("tr-TR")
      .match(/[\p{L}\p{N}]+/gu)?.filter((word) => word.length > 2 && !STOP_WORDS.has(word)) ?? [];
    const generated = words.length ? [words.slice(0, 5).join(" "), ...words] : [];
    const seen = new Set<string>();
    return [...explicit, ...generated].filter((term) => {
      const key = term.toLocaleLowerCase("tr-TR");
      if (!term || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, maxTermsPerScene).map((term, termOrder) => ({
      sceneId: scene.sceneId,
      sceneOrder: scene.order,
      term,
      termOrder,
    }));
  });
