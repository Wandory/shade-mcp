"""Private tmux overlay. The temporary directory contains only a Unix socket."""
import json
import os
import shlex
import socket
import subprocess
import sys
import tempfile
import textwrap

def display(path):
    with socket.socket(socket.AF_UNIX) as sock:
        sock.connect(path)
        message = json.load(sock.makefile("r", encoding="utf-8"))
        cols, rows = os.get_terminal_size()
        print("\033[1;36mShade  /  Private\033[0m\n")
        lines = []
        for line in message["text"].splitlines():
            lines.extend(textwrap.wrap(line, max(10, cols-2)) or [""])
        for i, line in enumerate(lines):
            if i and i % max(3, rows-6) == 0:
                input("Enter for more ")
            print(line)
        answer = input("> " if message["input"] else "Enter to return ")
        sock.sendall(json.dumps(answer).encode())

def serve(name):
    content = sys.stdin.buffer.read()
    with tempfile.TemporaryDirectory() as folder, socket.socket(socket.AF_UNIX) as server:
        path = os.path.join(folder, "prompt")
        server.bind(path)
        server.listen(1)
        server.settimeout(6)
        cmd = shlex.join([sys.executable, os.path.abspath(__file__), "display", path])
        popup = subprocess.Popen(["tmux","-L",name,"display-popup","-E","-w","90%","-h","90%",cmd],
                                 stdout=subprocess.DEVNULL)
        try:
            with server.accept()[0] as conn:
                conn.sendall(content)
                conn.shutdown(socket.SHUT_WR)
                value = json.load(conn.makefile("r", encoding="utf-8"))
            print(json.dumps(value))
        finally:
            popup.wait()

if __name__ == "__main__":
    try:
        if sys.argv[1] == "display":
            display(sys.argv[2])
        else:
            serve(sys.argv[1])
    except (KeyboardInterrupt, EOFError, ValueError, OSError):
        sys.exit(1)
