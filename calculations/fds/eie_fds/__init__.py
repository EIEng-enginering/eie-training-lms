"""EIE AI-Assisted FDS CFD module: deterministic scenario validation, .fds
generation, isolated solver execution and result post-processing.

This package is intentionally separate from calculations/app/calculations
(the synchronous calculation registry). FDS jobs are long-running, queued,
worker-claimed and cancellable -- a different execution class from the
existing per-request calculation modules -- so it is not registered there.
"""

__version__ = "0.1.0"
