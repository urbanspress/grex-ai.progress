#!/usr/bin/env python3
# What this file does: Bridges loopback HTTP JSON-RPC 2.0 requests (127.0.0.1) to GRAB's stdio `grab mcp` server for grab_inspect_stack, grab_dry_run_verify, and grab_extract_palette.
# What happens if deleted: Grex AI's HTTP server cannot call GRAB's Milestone 3A Go sandbox, stack analyzer, or offline palette extractor over loopback HTTP.

"""Loopback-only HTTP-to-stdio bridge for GRAB `grab mcp`."""

import argparse
import http.server
import json
import subprocess
import sys
import threading
from pathlib import Path

MAX_REQUEST_BYTES = 16 * 1024 * 1024


class GrabMcpStdioProxy:
    """Thread-safe persistent JSON-RPC 2.0 stdio client for `grab mcp`."""

    def __init__(self, grab_bin: str, workspace: str, allow_write: bool = False, platform_config: str = "", db_config: str = ""):
        self.grab_bin = str(grab_bin)
        self.workspace = str(workspace)
        self.allow_write = bool(allow_write)
        self.platform_config = str(platform_config or "")
        self.db_config = str(db_config or "")
        self._lock = threading.Lock()
        self._proc = None
        self._initialized = False
        self._seq = 1

    def _ensure_started(self):
        if self._proc is not None and self._proc.poll() is None:
            return
        cmd = [self.grab_bin, "mcp", "--workspace", self.workspace]
        if self.allow_write:
            cmd.append("--allow-write")
        if self.platform_config:
            cmd.extend(["--platform-config", self.platform_config])
        if self.db_config:
            cmd.extend(["--db-config", self.db_config])
        self._proc = subprocess.Popen(
            cmd,
            cwd=self.workspace,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        self._initialized = False
        init_req = {
            "jsonrpc": "2.0",
            "id": 0,
            "method": "initialize",
            "params": {"protocolVersion": "2024-11-05", "clientInfo": {"name": "grex-ai-bridge", "version": "1.10.0"}},
        }
        self._proc.stdin.write(json.dumps(init_req) + "\n")
        self._proc.stdin.flush()
        init_line = self._proc.stdout.readline()
        if not init_line:
            err_msg = self._proc.stderr.read() if self._proc.stderr else "no output"
            raise RuntimeError(f"grab mcp initialize failed: {err_msg}")
        self._initialized = True

    def call_rpc(self, payload: dict) -> dict:
        with self._lock:
            self._ensure_started()
            req = dict(payload)
            if "jsonrpc" not in req:
                req["jsonrpc"] = "2.0"
            if "id" not in req or req["id"] is None:
                req["id"] = self._seq
                self._seq += 1
            self._proc.stdin.write(json.dumps(req, ensure_ascii=False) + "\n")
            self._proc.stdin.flush()
            line = self._proc.stdout.readline()
            if not line:
                stderr_tail = self._proc.stderr.read() if self._proc.stderr else ""
                self.close()
                raise RuntimeError(f"grab mcp closed stdout unexpectedly: {stderr_tail}")
            return json.loads(line)

    def close(self):
        if self._proc is not None:
            try:
                if self._proc.stdin:
                    self._proc.stdin.close()
            except Exception:
                pass
            if self._proc.poll() is None:
                self._proc.terminate()
                try:
                    self._proc.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    self._proc.kill()
            self._proc = None
            self._initialized = False


def start_mcp_http_bridge(
    grab_bin: str,
    workspace: str,
    allow_write: bool = False,
    platform_config: str = "",
    db_config: str = "",
    port: int = 0,
):
    """Start a loopback-only (127.0.0.1) HTTP JSON-RPC bridge in a background thread."""
    proxy = GrabMcpStdioProxy(
        grab_bin=grab_bin,
        workspace=workspace,
        allow_write=allow_write,
        platform_config=platform_config,
        db_config=db_config,
    )

    class BridgeHandler(http.server.BaseHTTPRequestHandler):
        def log_message(self, _fmt, *_args):
            return

        def _send_json(self, status: int, body: dict):
            raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path == "/_health":
                self._send_json(200, {"ok": True, "service": "grab-mcp-bridge", "allow_write": allow_write})
                return
            self._send_json(404, {"ok": False, "error": "Not found"})

        def do_POST(self):
            if self.path not in ("/", "/mcp"):
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                self._send_json(400, {"ok": False, "error": "Invalid Content-Length"})
                return
            if length <= 0 or length > MAX_REQUEST_BYTES:
                self._send_json(413 if length > MAX_REQUEST_BYTES else 400, {"ok": False, "error": "Invalid request size"})
                return
            raw = self.rfile.read(length)
            try:
                payload = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}})
                return
            if not isinstance(payload, dict):
                self._send_json(400, {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}})
                return
            try:
                rpc_resp = proxy.call_rpc(payload)
                self._send_json(200, rpc_resp)
            except Exception as exc:
                self._send_json(502, {"jsonrpc": "2.0", "id": payload.get("id"), "error": {"code": -32603, "message": str(exc)}})

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), BridgeHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    listen_port = server.server_address[1]
    return server, thread, proxy, f"http://127.0.0.1:{listen_port}"


def main():
    parser = argparse.ArgumentParser(description="Loopback HTTP-to-stdio bridge for `grab mcp`.")
    parser.add_argument("--grab-bin", required=True, help="Path to grab binary")
    parser.add_argument("--workspace", default=".", help="Workspace root directory")
    parser.add_argument("--allow-write", action="store_true", help="Enable --allow-write on grab mcp")
    parser.add_argument("--platform-config", default="", help="Optional grab.platform.json path")
    parser.add_argument("--db-config", default="", help="Optional grab.data.json path")
    parser.add_argument("--port", type=int, default=0, help="Loopback TCP port (default: ephemeral)")
    args = parser.parse_args()

    ws = str(Path(args.workspace).resolve())
    server, _thread, proxy, url = start_mcp_http_bridge(
        grab_bin=args.grab_bin,
        workspace=ws,
        allow_write=args.allow_write,
        platform_config=args.platform_config,
        db_config=args.db_config,
        port=args.port,
    )
    print(f"grab-mcp-bridge listening on {url}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        server.server_close()
        proxy.close()


if __name__ == "__main__":
    main()
