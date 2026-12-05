#!/usr/bin/env python3
# What this file does: Runs a lightweight headless background ticker that polls Grex AI's leased POST /api/grex/audits/run-scheduled endpoint on a configurable interval.
# What happens if deleted: Standalone background scheduling outside the browser UI requires manual or external triggers to invoke POST /api/grex/audits/run-scheduled.

"""Headless loopback background ticker for Grex AI's leased audit scheduler."""

import argparse
import http.cookiejar
import json
import re
import signal
import sys
import time
import urllib.error
import urllib.request


def fetch_csrf_opener(base_url: str):
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    req = urllib.request.Request(f"{base_url.rstrip('/')}/groxy", method="GET")
    with opener.open(req, timeout=15) as resp:
        html = resp.read().decode("utf-8", errors="replace")
    m = re.search(r'<meta\s+name="groxy-csrf"\s+content="([^"]+)"', html)
    if not m:
        raise RuntimeError("Could not extract groxy-csrf token from /groxy")
    return opener, m.group(1)


def tick_once(opener, base_url: str, csrf_token: str, schedule_id: str, cadence: str, worker_id: str, force: bool = False) -> tuple[int, dict]:
    payload = json.dumps({
        "schedule_id": schedule_id,
        "cadence": cadence,
        "worker_id": worker_id,
        "due_only": not force,
        "ticker_poll": True,
        "trigger_kind": "ticker",
        "force": force,
    }).encode("utf-8")
    req = urllib.request.Request(
        f"{base_url.rstrip('/')}/api/grex/audits/run-scheduled",
        data=payload,
        method="POST",
        headers={"Content-Type": "application/json", "X-CSRF-Token": csrf_token},
    )
    try:
        with opener.open(req, timeout=20) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8", errors="replace"))


def main():
    parser = argparse.ArgumentParser(description="Grex AI leased background audit ticker")
    parser.add_argument("--groxy-url", default="http://127.0.0.1:8090", help="Grex AI base URL")
    parser.add_argument("--schedule-id", default="default-daily", help="Schedule ID")
    parser.add_argument("--cadence", default="daily", choices=["daily", "weekly", "on_publish_debounced", "manual"])
    parser.add_argument("--worker-id", default="bg-ticker-1", help="Worker identity")
    parser.add_argument("--interval-ms", type=int, default=30000, help="Tick interval in milliseconds")
    parser.add_argument("--once", action="store_true", help="Run one tick and exit")
    parser.add_argument("--force", action="store_true", help="Force audit execution even if not due")
    args = parser.parse_args()

    stopping = False

    def _stop(_sig, _frame):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    opener, csrf = fetch_csrf_opener(args.groxy_url)
    while not stopping:
        status, body = tick_once(opener, args.groxy_url, csrf, args.schedule_id, args.cadence, args.worker_id, args.force)
        print(json.dumps({"status": status, "ran": body.get("ran"), "reason": body.get("reason"), "code": body.get("code")}), flush=True)
        if args.once:
            break
        time.sleep(max(0.05, args.interval_ms / 1000.0))


if __name__ == "__main__":
    main()
