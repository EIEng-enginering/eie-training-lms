import { afterEach, describe, expect, it, vi } from "vitest";

import { CalculationRuntimeConfigurationError, calculationPythonPath } from "./runner";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("calculationPythonPath", () => {
  it("uses an explicit calculation interpreter when configured", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CALCULATION_PYTHON", "C:\\runtime\\python.exe");

    expect(calculationPythonPath()).toBe("C:\\runtime\\python.exe");
  });

  it("fails safely in production when no interpreter is configured", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CALCULATION_PYTHON", "");

    expect(() => calculationPythonPath()).toThrow(CalculationRuntimeConfigurationError);
    expect(() => calculationPythonPath()).toThrow("Calculation Python runtime is not configured");
  });

  it("allows a portable development fallback outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CALCULATION_PYTHON", "");
    vi.stubEnv("CALCULATION_PYTHON_DEV_FALLBACK", "python-dev");

    expect(calculationPythonPath()).toBe("python-dev");
  });
});
