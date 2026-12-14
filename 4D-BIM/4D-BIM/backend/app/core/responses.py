"""Success envelope helpers: {data, meta}."""
from typing import Any

from pydantic import BaseModel

from app.core.context import get_request_id


def _dump(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, list):
        return [_dump(v) for v in value]
    return value


def ok(data: Any = None, **meta: Any) -> dict:
    return {"data": _dump(data), "meta": {"request_id": get_request_id(), **meta}}


def paged(items: list, *, page: int, page_size: int, total: int) -> dict:
    return ok(items, page=page, page_size=page_size, total=total)
