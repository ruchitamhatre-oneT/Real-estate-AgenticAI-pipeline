from abc import ABC, abstractmethod
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class UploadTarget:
    """Where the browser should send the file bytes."""

    method: str
    url: str
    headers: dict[str, str] = field(default_factory=dict)


class StorageProvider(ABC):
    name: str

    @abstractmethod
    def exists(self, key: str) -> bool: ...

    @abstractmethod
    def size(self, key: str) -> int: ...

    @abstractmethod
    def put_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None: ...

    @abstractmethod
    def put_file(self, key: str, path: Path, content_type: str = "application/octet-stream") -> None: ...

    @abstractmethod
    async def put_stream(self, key: str, chunks: AsyncIterator[bytes], max_bytes: int) -> int:
        """Write an async byte stream; returns bytes written. Raises FileTooLarge."""

    @abstractmethod
    def iter_bytes(self, key: str, chunk_size: int = 1024 * 1024) -> Iterator[bytes]: ...

    @abstractmethod
    def read_bytes(self, key: str) -> bytes: ...

    @abstractmethod
    def download_to(self, key: str, path: Path) -> None: ...

    @abstractmethod
    def list_keys(self, prefix: str) -> list[str]: ...

    @abstractmethod
    def upload_target(self, upload_id: int, key: str, content_type: str) -> UploadTarget: ...

    @abstractmethod
    def download_url(self, key: str) -> str: ...

    def local_path(self, key: str) -> Path | None:
        """Only local storage can return a filesystem path (used for efficient file responses)."""
        return None
