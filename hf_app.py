"""Entry point for Hugging Face Spaces: serves the AniScope web app on port 7860.

On ZeroGPU hardware the Space must declare at least one @spaces.GPU function and
report startup, or it is stopped. AniScope runs on CPU, so a placeholder GPU
function is declared (never called) and the app is wrapped in ZeroGPU's middleware.
Elsewhere (CPU Spaces, local runs) both are no-ops.
"""
import os
import sys
from pathlib import Path

try:
    import spaces  # must be imported before anything else on ZeroGPU

    @spaces.GPU
    def _zerogpu_placeholder():
        return None
except ImportError:
    spaces = None

sys.path.insert(0, str(Path(__file__).resolve().parent))

import uvicorn  # noqa: E402

from server.api import app  # noqa: E402

if spaces is not None:
    from spaces.zero import ZeroGPUMiddleware  # noqa: E402
    app = ZeroGPUMiddleware(app)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "7860")), log_level="info")
