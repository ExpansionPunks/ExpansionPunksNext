"""Shared helpers for the participation-reward pipeline.

Stdlib + requests only (web3.py is intentionally avoided: every call we need is a
plain JSON-RPC request, and ERC721 Transfer logs decode straight from indexed
topics with no ABI). Keeps the pipeline dependency-light and reproducible.
"""

import hashlib
import json
import os
import random
import time

import requests

ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"


# --- Address helpers -------------------------------------------------------
def norm_addr(addr):
    """Lowercase a hex address (we never rely on checksum casing internally)."""
    return addr.lower()


def topic_to_address(topic):
    """A 32-byte indexed-address topic -> 20-byte lowercased hex address."""
    return "0x" + topic[-40:].lower()


def topic_to_int(topic):
    return int(topic, 16)


def is_zero(addr):
    return norm_addr(addr) == ZERO_ADDRESS


# --- JSON / JSONL IO (UTF-8, no BOM) ---------------------------------------
def write_json(path, obj, indent=2):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, indent=indent, sort_keys=False)
        f.write("\n")


def read_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, "r", encoding="utf-8-sig") as f:  # tolerate any legacy BOM
        return json.load(f)


def append_jsonl(path, records):
    """Append an iterable of dicts as one-object-per-line JSONL."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "a", encoding="utf-8", newline="\n") as f:
        for rec in records:
            f.write(json.dumps(rec, separators=(",", ":")))
            f.write("\n")


def read_jsonl(path):
    if not os.path.exists(path):
        return
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                yield json.loads(line)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return "sha256:" + h.hexdigest()


def sha256_bytes(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


# --- HTTP with retry/backoff ----------------------------------------------
class RpcError(Exception):
    pass


def _post_with_retry(url, payload, *, max_retries=6, base_delay=0.5, timeout=60):
    """POST JSON with exponential backoff + jitter on 429/5xx/network errors.

    Providers (notably Alchemy) return JSON-RPC errors such as "log response size
    exceeded" as HTTP 400 with a valid JSON-RPC error body. We return that body
    rather than retrying, so the caller can inspect the error (e.g. to halve a
    getLogs range) instead of burning retries on an unrecoverable request.
    """
    last_err = None
    for attempt in range(max_retries):
        try:
            resp = requests.post(url, json=payload, timeout=timeout)
            if resp.status_code == 400:
                try:
                    body = resp.json()
                except ValueError:
                    body = None
                if isinstance(body, list) or (isinstance(body, dict) and "error" in body):
                    return body
                last_err = RpcError(f"HTTP 400: {resp.text[:200]}")
            elif resp.status_code in (429, 500, 502, 503, 504):
                last_err = RpcError(f"HTTP {resp.status_code}: {resp.text[:200]}")
            else:
                resp.raise_for_status()
                return resp.json()
        except (requests.RequestException, ValueError) as e:
            last_err = e
        delay = base_delay * (2 ** attempt) + random.uniform(0, base_delay)
        time.sleep(delay)
    raise RpcError(f"request failed after {max_retries} retries: {last_err}")


# --- Ethereum JSON-RPC -----------------------------------------------------
class JsonRpc:
    def __init__(self, url):
        self.url = url
        self._id = 0

    def call(self, method, params):
        self._id += 1
        payload = {"jsonrpc": "2.0", "id": self._id, "method": method, "params": params}
        data = _post_with_retry(self.url, payload)
        if "error" in data and data["error"] is not None:
            raise RpcError(f"{method}: {data['error']}")
        return data["result"]

    def batch_call(self, calls, *, max_retries=8, base_delay=0.5):
        """Send many (method, params) as a JSON-RPC batch. Returns results in order.

        Resilient to partial failures: some providers (Infura free tier) rate-limit
        individual batch elements, returning per-item errors (often without an id).
        Successful elements are kept and only the failed indices are retried, with
        backoff that kicks in when a whole round makes no progress.
        """
        results = [None] * len(calls)
        pending = list(range(len(calls)))
        attempt = 0
        while pending:
            payload = [{"jsonrpc": "2.0", "id": i,
                        "method": calls[i][0], "params": calls[i][1]}
                       for i in pending]
            data = _post_with_retry(self.url, payload)
            if isinstance(data, dict):  # whole-batch error object
                data = [data]
            by_id = {d["id"]: d for d in data
                     if isinstance(d, dict) and d.get("id") is not None}
            still, progressed = [], False
            for i in pending:
                d = by_id.get(i)
                if d is not None and d.get("error") is None and "result" in d:
                    results[i] = d["result"]
                    progressed = True
                else:
                    still.append(i)
            if not still:
                return results
            attempt = 0 if progressed else attempt + 1
            if attempt > max_retries:
                raise RpcError(f"batch: {len(still)} items failed after retries")
            time.sleep(base_delay * (2 ** attempt) + random.uniform(0, base_delay))
            pending = still

    def block_number(self):
        return int(self.call("eth_blockNumber", []), 16)

    def get_block(self, block_number, full=False):
        return self.call("eth_getBlockByNumber", [hex(block_number), full])

    def get_code(self, address, block):
        tag = block if isinstance(block, str) else hex(block)
        return self.call("eth_getCode", [address, tag])

    def get_logs(self, *, address, topics, from_block, to_block):
        return self.call("eth_getLogs", [{
            "address": address,
            "topics": topics,
            "fromBlock": hex(from_block),
            "toBlock": hex(to_block),
        }])
