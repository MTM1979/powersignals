"""Module entry point: ``python -m powersignals_engine``."""

from __future__ import annotations

import uvicorn

from .api import create_app
from .config import load_settings


def main() -> None:
    settings = load_settings()
    application = create_app(settings)
    uvicorn.run(
        application,
        host=settings.host,
        port=settings.port,
        log_level="info",
        access_log=True,
    )


if __name__ == "__main__":
    main()
