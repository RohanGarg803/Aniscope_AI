"""Entry point for Hugging Face Spaces (Gradio SDK): serves the AniScope web app on port 7860."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import uvicorn  # noqa: E402

if __name__ == "__main__":
    uvicorn.run("server.api:app", host="0.0.0.0", port=int(os.environ.get("PORT", "7860")), log_level="info")
