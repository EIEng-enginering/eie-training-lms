# Calculation engines in EIE Training

The calculation engines copied from the local backup live in `calculations/app/calculations`.
Website3 calls `calculations/run_module.py` from Next.js route handlers.

Production must set `CALCULATION_PYTHON` to a provisioned Python 3.12 interpreter with the locked calculation dependencies installed. There is no developer-specific production default. In local development only, the bridge falls back to `python` on Windows or `python3` elsewhere, or to `CALCULATION_PYTHON_DEV_FALLBACK` when set.

Install and verify the runtime:

```powershell
python -m pip install -r calculations\requirements.txt
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\test-calculation-runtime.ps1
```

The deployment preflight checks Python 3.12, the locked dependency imports, `calculations/run_module.py`, the complete calculation registry, every module schema, and one deterministic representative calculation.

Near-term Azure deployment uses child-process Python on Windows App Service only when `CALCULATION_PYTHON` points to a provisioned interpreter and the deployment preflight passes. If that cannot be guaranteed, calculations are a deployment blocker rather than silently shipping a reduced catalogue. A controlled container image containing Node, Python, and the locked scientific dependencies is the durable preferred target.

Runs are stored as JSON files under `storage/calculations` until the Prisma calculation persistence work package lands. The Azure app package includes calculation source and dependency declarations, but excludes local caches, virtual environments, `.env` files, and local result storage.
