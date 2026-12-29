"""Launch AniScope AI (final design + analytics):  python run_web.py  → http://127.0.0.1:8000"""
import os
import sys
import threading
import webbrowser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import uvicorn  # noqa: E402

if __name__ == "__main__":
    # Cloud hosts (Render, Railway, Hugging Face) set PORT and need 0.0.0.0; locally it stays 127.0.0.1.
    hosted = "PORT" in os.environ
    port = int(os.environ.get("PORT") or os.environ.get("ANISCOPE_PORT", "8000"))
    host = os.environ.get("ANISCOPE_HOST", "0.0.0.0" if hosted else "127.0.0.1")
    if not hosted and "--no-browser" not in sys.argv:
        threading.Timer(1.5, lambda: webbrowser.open(f"http://127.0.0.1:{port}")).start()
    uvicorn.run("server.api:app", host=host, port=port, log_level="info")
