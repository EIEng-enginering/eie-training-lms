from __future__ import annotations

import math

from pydantic import BaseModel, Field


class TargetDefinition(BaseModel):
    target_name: str = Field(min_length=2)
    target_type: str = "equipment"
    x_m: float = 0.0
    y_m: float = 0.0
    z_m: float = Field(default=1.5, ge=0)
    distance_from_explosion_centre_m: float | None = Field(default=None, gt=0)
    orientation: str = "normal"
    side_on_pressure_required: bool = True
    reflected_pressure_required: bool = False
    impulse_required: bool = True
    notes: str = ""

    def resolved_distance_m(self, centre_x_m: float, centre_y_m: float, centre_z_m: float) -> float:
        if self.distance_from_explosion_centre_m is not None:
            return self.distance_from_explosion_centre_m
        dx = self.x_m - centre_x_m
        dy = self.y_m - centre_y_m
        dz = self.z_m - centre_z_m
        distance_m = math.sqrt(dx * dx + dy * dy + dz * dz)
        if distance_m <= 0.0:
            raise ValueError(
                f"Target '{self.target_name}' resolves to zero distance from the explosion centre. "
                "Provide a positive explicit stand-off distance or move the target coordinates."
            )
        return distance_m
