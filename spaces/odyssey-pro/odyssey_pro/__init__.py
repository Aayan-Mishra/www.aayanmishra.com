"""Odyssey Pro: an agentic multimodal generation system (alpha).

It plans a request, makes an image or a short video with sound, checks the result against what was
asked for, and fixes what's wrong, all from quantised GGUFs on one GPU. See agent.py for the loop.
"""

from .agent import Steps, run
from .errors import Refused

__version__ = "0.3.0"
__all__ = ["Refused", "Steps", "run"]
