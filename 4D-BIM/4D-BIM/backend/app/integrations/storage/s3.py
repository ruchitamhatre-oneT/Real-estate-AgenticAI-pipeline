"""Amazon S3 storage. Credentials come from the IAM role (EC2 instance profile / task role)."""
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings
from app.core.exceptions import FileTooLarge, NotFound, StorageUnavailable
from app.integrations.storage.base import StorageProvider, UploadTarget


class S3Storage(StorageProvider):
    name = "s3"

    def __init__(self):
        if not settings.s3_bucket:
            raise RuntimeError("S3_BUCKET is required when STORAGE_DRIVER=s3")
        self.bucket = settings.s3_bucket
        self.client = boto3.client("s3", region_name=settings.aws_region,
                                   config=Config(signature_version="s3v4", retries={"mode": "standard"}))

    def _call(self, fn, *args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                raise NotFound("File not found") from exc
            raise StorageUnavailable() from exc
        except BotoCoreError as exc:
            raise StorageUnavailable() from exc

    def exists(self, key: str) -> bool:
        try:
            self._call(self.client.head_object, Bucket=self.bucket, Key=key)
            return True
        except NotFound:
            return False

    def size(self, key: str) -> int:
        return int(self._call(self.client.head_object, Bucket=self.bucket, Key=key)["ContentLength"])

    def put_bytes(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> None:
        self._call(self.client.put_object, Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)

    def put_file(self, key: str, path: Path, content_type: str = "application/octet-stream") -> None:
        self._call(self.client.upload_file, str(path), self.bucket, key, ExtraArgs={"ContentType": content_type})

    async def put_stream(self, key: str, chunks: AsyncIterator[bytes], max_bytes: int) -> int:
        # Browser uploads go directly to S3 via presigned URL; this path is only used by tools.
        buf = bytearray()
        async for c in chunks:
            buf.extend(c)
            if len(buf) > max_bytes:
                raise FileTooLarge(details={"max_bytes": max_bytes})
        self.put_bytes(key, bytes(buf))
        return len(buf)

    def iter_bytes(self, key: str, chunk_size: int = 1024 * 1024) -> Iterator[bytes]:
        obj = self._call(self.client.get_object, Bucket=self.bucket, Key=key)
        yield from obj["Body"].iter_chunks(chunk_size)

    def read_bytes(self, key: str) -> bytes:
        return self._call(self.client.get_object, Bucket=self.bucket, Key=key)["Body"].read()

    def download_to(self, key: str, path: Path) -> None:
        self._call(self.client.download_file, self.bucket, key, str(path))

    def list_keys(self, prefix: str) -> list[str]:
        keys: list[str] = []
        paginator = self.client.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
            keys.extend(o["Key"] for o in page.get("Contents", []))
        return sorted(keys)

    def upload_target(self, upload_id: int, key: str, content_type: str) -> UploadTarget:
        url = self._call(self.client.generate_presigned_url, "put_object",
                         Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type},
                         ExpiresIn=settings.s3_presign_seconds)
        return UploadTarget(method="PUT", url=url, headers={"Content-Type": content_type})

    def download_url(self, key: str) -> str:
        return self._call(self.client.generate_presigned_url, "get_object",
                          Params={"Bucket": self.bucket, "Key": key}, ExpiresIn=settings.s3_presign_seconds)
