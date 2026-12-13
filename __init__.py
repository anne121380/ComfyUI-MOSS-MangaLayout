from .nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]

# t64 optional additive tools; legacy node interfaces remain intact
from .structured_tools import NODE_CLASS_MAPPINGS as _SM, NODE_DISPLAY_NAME_MAPPINGS as _SN
NODE_CLASS_MAPPINGS.update(_SM)
NODE_DISPLAY_NAME_MAPPINGS.update(_SN)
