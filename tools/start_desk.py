"""Double-click entry point for the local desk."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
URL = "http://127.0.0.1:9418"
local = build_opener(ProxyHandler({}))


def running():
    try:
        with local.open(URL + "/api/desk", timeout=.7) as res:
            return json.load(res).get("app") == "quant-desk"
    except OSError:
        return False


if __name__ == "__main__":
    if not running():
        child = subprocess.Popen([sys.executable, "tools/research_server.py", "--port", "9418"],
                                 cwd=ROOT, creationflags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0)
        for _ in range(24):
            time.sleep(.2)
            if running():
                break
            if child.poll() is not None:
                raise SystemExit("工作台未启动，请检查 9418 端口或运行 python tools/research_server.py --port 9418")
        else:
            raise SystemExit("工作台仍未响应，请检查本机 9418 端口")
    print(URL + "/desk.html")
    if "--no-browser" not in sys.argv:
        webbrowser.open(URL + "/desk.html")
