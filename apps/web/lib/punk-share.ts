/** Share one public record, even when the holder migrated a batch. */
export function punkShare(origin: string, tokenId: number, source: "record" | "receipt") {
  const url = new URL(`/punk/${tokenId}`, origin).href;
  const text = source === "receipt"
    ? `I moved ExpansionPunk #${tokenId} onchain. Same number, same artwork. See how Ethereum draws it, layer by layer.`
    : `ExpansionPunk #${tokenId} in 24 × 24 pixels. Take it apart, layer by layer.`;
  const intent = new URL("https://x.com/intent/tweet");
  intent.searchParams.set("text", text);
  intent.searchParams.set("url", url);
  return { url, intent: intent.href };
}
