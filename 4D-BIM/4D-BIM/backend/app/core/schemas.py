"""Shared Pydantic types."""
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict, PlainSerializer

# 64-bit ids travel as strings (JavaScript cannot represent them exactly as numbers)
Id = Annotated[int, BeforeValidator(lambda v: int(v)), PlainSerializer(lambda v: str(v), return_type=str)]
OptId = Annotated[
    int | None,
    BeforeValidator(lambda v: int(v) if v not in (None, "") else None),
    PlainSerializer(lambda v: str(v) if v is not None else None, return_type=str | None),
]


class Schema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
