from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]

# t64 optional additive tools; legacy node interfaces remain intact
from .structured_tools import NODE_CLASS_MAPPINGS as _SM, NODE_DISPLAY_NAME_MAPPINGS as _SN
NODE_CLASS_MAPPINGS.update(_SM)
NODE_DISPLAY_NAME_MAPPINGS.update(_SN)

# Read-only preview / validation endpoint for the editor UIs (aiohttp route).
try:
    from server import PromptServer
    _preview_routes = getattr(getattr(PromptServer, "instance", None), "routes", None)
    if _preview_routes is not None:
        from .moss_preview import register_routes as _register_preview_routes
        _register_preview_routes(_preview_routes)
except ImportError:
    pass
except Exception as _e:  # keep node registration working even if preview setup fails
    print(f"[MOSS MangaLayout] preview route registration skipped: {_e}")
