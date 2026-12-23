import { formatEther } from "viem";

// Pinned so the server render and every visitor see the same strings.
const LOCALE = "en-US";

const countFormat = new Intl.NumberFormat(LOCALE);
const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});
const timeFormat = new Intl.DateTimeFormat(LOCALE, {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

export const formatCount = (value: number | bigint) => countFormat.format(value);

/**
 * ETH for reading, rounded half up to `decimals` places with trailing zeros
 * dropped: 1584080234152715 wei reads "0.001584". Pair it with `formatEther`
 * in a title when the exact amount matters.
 */
export function formatEth(wei: bigint, decimals = 6): string {
  const negative = wei < BigInt(0);
  const abs = negative ? -wei : wei;
  const unit = BigInt(10) ** BigInt(18 - decimals);
  const rounded = (abs + unit / BigInt(2)) / unit;
  const scale = BigInt(10) ** BigInt(decimals);
  const whole = rounded / scale;
  const fraction = (rounded % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  const body = `${countFormat.format(whole)}${fraction ? `.${fraction}` : ""}`;
  return negative ? `-${body}` : body;
}

export const exactEth = (wei: bigint) => `${formatEther(wei)} ETH`;

/** "October 25, 2027" from unix seconds, in UTC. */
export const formatDate = (seconds: number) => dateFormat.format(new Date(seconds * 1000));

/** "October 25, 2027 at 14:03 UTC", for deadlines where the hour matters. */
export const formatDeadline = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${dateFormat.format(date)} at ${timeFormat.format(date)} UTC`;
};

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const punkCount = (count: number) => (count === 1 ? "1 punk" : `${formatCount(count)} punks`);
