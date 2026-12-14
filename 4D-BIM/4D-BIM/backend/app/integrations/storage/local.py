"""Local folder storage (LOCAL_DATA_DIR). Same key layout as S3."""
import os
import shutil
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from urllib.parse import quote

from app.core.exceptions import FileTooLarge, NotFound, ValidationFailed
from app.integrations.storage.base import StorageProvider, UploadTarget


class LocalStorage(StorageProvider):
    name = "local"

    def __init__(self, root: str):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def _path(self, key: str) -> Path:
        if not key or key.startswith(("/", "\\")) or ".." in Path(key).parts:
            raise ValidationFailed("Invalid storage key")
        p = (self.root / key).resolve()
        if self.root not in p.parents and p != self.root:
            raise ValidationFailed("Invalid storage key")
        return p

    def exists(self, key: str) -> bool:
        return self._path(key).is_file()

    def size(self, key: str) -> int:
        p = self._path(key)
        if not p.is_file():
            raise NotFound("File not found")
        return p.stat().st_size

    def put_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        p = self._path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(p.suffix + ".part")
        tmp.write_bytes(data)
        os.replace(tmp, p)

    def put_file(self, key: str, path: Path, content_type: str = "application/octet-stream") -> None:
        p = self._path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(p.suffix + ".part")
        shutil.copyfile(path, tmp)
        os.replace(tmp, p)

    async def put_stream(self, key: str, chunks: AsyncIterator[bytes], max_bytes: int) -> int:
        p = self._path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(p.suffix + ".part")
        written = 0
        try:
            with open(tmp, "wb") as f:
                async for chunk in chunks:
                    written += len(chunk)
                    if written > max_bytes:
                        raise FileTooLarge(details={"max_bytes": max_bytes})
                    f.write(chunk)
            os.replace(tmp, p)
        finally:
            if tmp.exists():
                tmp.unlink()
        return written

    def iter_bytes(self, key: str, chunk_size: int = 1024 * 1024) -> Iterator[bytes]:
        p = self._path(key)
        if not p.is_file():
            raise NotFound("File not found")
        with open(p, "rb") as f:
            while chunk := f.read(chunk_size):
                yield chunk

    def read_bytes(self, key: str) -> bytes:
        p = self._path(key)
        if not p.is_file():
            raise NotFound("File not found")
        return p.read_bytes()

    def download_to(self, key: str, path: Path) -> None:
        p = self._path(key)
        if not p.is_file():
            raise NotFound("File not found")
        shutil.copyfile(p, path)

    def list_keys(self, prefix: str) -> list[str]:
        base = self._path(prefix) if prefix else self.root
        if not base.exists():
            return []
        return sorted(
            str(p.relative_to(self.root)).replace("\\", "/")
            for p in base.rglob("*") if p.is_file() and not p.name.endswith(".part")
        )

    def upload_target(self, upload_id: int, key: str, content_type: str) -> UploadTarget:
        return UploadTarget(method="PUT", url=f"/api/v1/uploads/{upload_id}/content",
                            headers={"Content-Type": content_type})

    def download_url(self, key: str) -> str:
        return f"/api/v1/files/{quote(key)}"

    def local_path(self, key: str) -> Path | None:
        return self._path(key)
