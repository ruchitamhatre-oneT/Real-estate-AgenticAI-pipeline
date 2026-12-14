"""Storage driver selected by STORAGE_DRIVER (local | s3)."""
from functools import lru_cache

from app.core.config import settings
from app.integrations.storage.base import StorageProvider


@lru_cache
def get_storage() -> StorageProvider:
    if settings.storage_driver == "s3":
        from app.integrations.storage.s3 import S3Storage

        return S3Storage()
    from app.integrations.storage.local import LocalStorage

    return LocalStorage(settings.local_data_dir)
