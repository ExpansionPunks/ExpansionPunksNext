// Server-only entry point. Client components fetch CATALOGUE_URL instead, so the
// 200 KB of token data never lands in a client bundle.
import raw from "@/public/collection/catalogue.json";
import { buildCatalogue, type Catalogue, type CatalogueData } from "./catalogue";

let cached: Catalogue | null = null;

export function getCatalogue(): Catalogue {
  cached ??= buildCatalogue(raw as unknown as CatalogueData);
  return cached;
}
