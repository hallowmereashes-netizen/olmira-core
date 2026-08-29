import type { StockProviderFetch } from "./provider.js";
import { CoverrStockMediaProvider } from "./adapters/coverr.js";
import { PexelsStockMediaProvider } from "./adapters/pexels.js";
import { PixabayStockMediaProvider } from "./adapters/pixabay.js";

export const createStockProvidersFromEnvironment = (
  environment: Readonly<Record<string, string | undefined>>,
  fetcher: StockProviderFetch,
) => ({
  pexels: new PexelsStockMediaProvider(environment.PEXELS_API_KEY ?? "", fetcher),
  pixabay: new PixabayStockMediaProvider(environment.PIXABAY_API_KEY ?? "", fetcher),
  coverr: new CoverrStockMediaProvider(environment.COVERR_API_KEY ?? "", fetcher),
});
