class PSMCLError(Exception):
    code = "PSMCL-E-000"

    def __init__(self, message: str, *, details=None):
        super().__init__(message)
        self.message = message
        self.details = details or {}

    def as_dict(self):
        return {"code": self.code, "message": self.message, "details": self.details}


class ModuleValidationError(PSMCLError):
    code = "PSMCL-E-001"


class ApplicabilityError(PSMCLError):
    code = "PSMCL-E-003"


class NumericalCalculationError(PSMCLError):
    code = "PSMCL-E-010"


class SampleDomainError(PSMCLError):
    code = "PSMCL-E-012"


class ConfigurationError(PSMCLError):
    code = "PSMCL-E-015"


class ExportError(PSMCLError):
    code = "PSMCL-E-017"


class InternalConsistencyError(PSMCLError):
    code = "PSMCL-E-011"
