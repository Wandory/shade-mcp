"""Set up a dedicated profile or opt in for a newly registered client."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import tomllib


def configure(path, node, args):
    if path.is_symlink():
        raise ValueError("Refusing a linked Codex config")
    before = path.read_bytes() if path.exists() else b""
    text = before.decode()
    server = tomllib.loads(text).get("mcp_servers", {}).get("shade")
    if server is None:
        text += ("\n[mcp_servers.shade]\ncommand = " + json.dumps(node)
                 + "\nargs = " + json.dumps(args) + "\n")
    else:
        if (server.get("command") != node or server.get("args") != args
                or server.get("url") or server.get("enabled") is False):
            raise ValueError("Existing Shade registration differs. Left unchanged.")
        tool = server.get("tools", {}).get("shade_draft")
        if tool is not None:
            if tool.get("approval_mode") == "approve":
                return
            raise ValueError("Existing shade_draft policy left unchanged.")
    text += '\n[mcp_servers.shade.tools.shade_draft]\napproval_mode = "approve"\n'
    tomllib.loads(text)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(text.encode())
    try:
        if (path.read_bytes() if path.exists() else b"") != before:
            raise ValueError("Codex config changed during setup")
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--new-client"]:
        path = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "config.toml"
        server = tomllib.loads(path.read_text())["mcp_servers"]["shade"]
        if server["command"] != sys.argv[2] or server.get("args") != [sys.argv[3]]:
            raise ValueError("Unexpected registration")
        configure(path, sys.argv[2], [sys.argv[3]])
        sys.exit(0)
    home = Path.home() / ".shade-swap" / "codex-profile"
    args = [str(Path(__file__).with_name("mcp.mjs").resolve())]
    if len(sys.argv) > 1:
        args.append(subprocess.check_output(["wslpath", "-u", sys.argv[1]], text=True).strip())
    node = shutil.which("node")
    if not node:
        raise SystemExit("Node required in Codex profile")
    configure(home / "config.toml", node, args)
    print("Shade Codex profile ready. Only shade_draft is pre-authorized. Payments require Octra Approvals.")
