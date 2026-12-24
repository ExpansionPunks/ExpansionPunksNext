import { test } from "node:test";
import assert from "node:assert/strict";
import { isMobileDevice, mobileWalletLinks } from "./mobile-wallets.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";

test("recognises phones and tablets", () => {
  assert.equal(isMobileDevice(IPHONE, 5), true);
  assert.equal(isMobileDevice(ANDROID, 5), true);
});

test("recognises an iPad, which reports itself as a Mac with a touch screen", () => {
  assert.equal(isMobileDevice(MAC, 5), true);
  assert.equal(isMobileDevice(MAC, 0), false);
});

test("treats a Windows touch laptop as a desktop", () => {
  assert.equal(isMobileDevice(WINDOWS, 10), false);
});

test("builds each wallet's documented link to the current page", () => {
  assert.deepEqual(mobileWalletLinks({ origin: "https://example.org", host: "example.org", pathname: "/migrate" }), [
    { name: "MetaMask", href: "https://link.metamask.io/dapp/example.org/migrate" },
    {
      name: "Phantom",
      href: "https://phantom.com/ul/browse/https%3A%2F%2Fexample.org%2Fmigrate?ref=https%3A%2F%2Fexample.org",
    },
  ]);
});
