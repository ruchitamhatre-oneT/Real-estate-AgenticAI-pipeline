"""Upload records: create target → browser sends bytes → complete (verify size, type, checksum)."""
import hashlib
from collections.abc import AsyncIterator

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.exceptions import Conflict, FileTooLarge, FileTypeNotAllowed, NotFound, ValidationFailed
from app.integrations.storage import get_storage
from app.integrations.storage.keys import upload_key
from app.modules.audit import service as audit
from app.modules.auth.models import User
from app.modules.constructions.models import Construction
from app.modules.uploads.models import KIND_IFC, KIND_PROGRESS, KIND_SCHEDULE, Upload

ALLOWED_EXT = {
    KIND_IFC: (".ifc",),
    KIND_SCHEDULE: (".csv", ".xml", ".xer"),
    KIND_PROGRESS: (".csv",),
}

CONTENT_TYPES = {".ifc": "application/x-step", ".csv": "text/csv", ".xml": "application/xml",
                 ".xer": "text/plain"}


def _ext(name: str) -> str:
    i = name.rfind(".")
    return name[i:].lower() if i >= 0 else ""


def max_bytes(kind: str) -> int:
    mb = {KIND_IFC: settings.max_ifc_mb, KIND_SCHEDULE: settings.max_schedule_mb,
          KIND_PROGRESS: settings.max_progress_mb}[kind]
    return mb * 1024 * 1024


def history(db: Session, c: Construction, kind: str | None = None) -> list[dict]:
    """Every uploaded file of a construction with its version number per type, uploader and what it produced
    (model version for IFC, import result for schedule/progress). Newest first."""
    from sqlalchemy import select

    from app.modules.auth.models import User
    from app.modules.bim.models import ModelVersion
    from app.modules.imports.models import Import

    q = select(Upload, User.email).outerjoin(User, User.id == Upload.uploaded_by).where(
        Upload.construction_id == c.id, Upload.status == "uploaded")
    if kind:
        q = q.where(Upload.kind == kind)
    rows = db.execute(q.order_by(Upload.created_at)).all()
    ids = [u.id for u, _ in rows]
    models = {m.upload_id: m for m in db.scalars(select(ModelVersion).where(ModelVersion.upload_id.in_(ids))).all()}
    imports: dict[int, Import] = {}
    for imp in db.scalars(select(Import).where(Import.upload_id.in_(ids)).order_by(Import.created_at)).all():
        imports[imp.upload_id] = imp  # latest import of each upload wins
    counters: dict[str, int] = {}
    out = []
    for up, email in rows:
        counters[up.kind] = counters.get(up.kind, 0) + 1
        item = {"id": str(up.id), "kind": up.kind, "version": counters[up.kind], "original_name": up.original_name,
                "size_bytes": up.size_bytes, "sha256": up.sha256, "uploaded_by": email or "",
                "created_at": up.created_at.isoformat() if up.created_at else None, "result": None}
        if up.id in models:
            m = models[up.id]
            item["result"] = {"type": "model", "id": str(m.id), "version_no": m.version_no, "status": m.status,
                              "is_active": c.active_model_version_id == m.id, "element_count": m.element_count}
        elif up.id in imports:
            i = imports[up.id]
            item["result"] = {"type": "import", "id": str(i.id), "status": i.status, "format": i.format,
                              "applied": i.counts.get("applied"), "errors": len(i.errors),
                              "confirmed_at": i.confirmed_at.isoformat() if i.confirmed_at else None}
        out.append(item)
    return list(reversed(out))


def validate_name(kind: str, filename: str) -> str:
    ext = _ext(filename)
    if ext not in ALLOWED_EXT[kind]:
        raise FileTypeNotAllowed(f"{kind} files must be {', '.join(ALLOWED_EXT[kind])}")
    return ext


def create(db: Session, c: Construction, kind: str, filename: str, size: int, actor: User):
    ext = validate_name(kind, filename)
    if size > max_bytes(kind):
        raise FileTooLarge(details={"max_bytes": max_bytes(kind)})
    key = upload_key(c.code, kind, filename)
    up = Upload(construction_id=c.id, kind=kind, storage_key=key, original_name=filename[:255],
                size_bytes=size, status="pending", uploaded_by=actor.id)
    db.add(up)
    db.commit()
    target = get_storage().upload_target(up.id, key, CONTENT_TYPES[ext])
    return up, target


def get(db: Session, upload_id: int) -> Upload:
    up = db.get(Upload, upload_id)
    if not up:
        raise NotFound("Upload not found")
    return up


async def receive(db: Session, up: Upload, chunks: AsyncIterator[bytes]) -> Upload:
    """Local storage only: bytes are streamed to the data folder."""
    if up.status != "pending":
        raise Conflict("Upload already completed")
    up.size_bytes = await get_storage().put_stream(up.storage_key, chunks, max_bytes(up.kind))
    db.commit()
    return up


def _sniff(kind: str, ext: str, head: bytes) -> None:
    text = head.lstrip(b"\xef\xbb\xbf \t\r\n")
    if kind == KIND_IFC:
        ok = text.startswith(b"ISO-10303-21")
    elif ext == ".xml":
        ok = text.startswith(b"<?xml") or text.startswith(b"<Project")
    elif ext == ".xer":
        ok = text.startswith(b"ERMHDR")
    else:  # csv
        ok = b"\x00" not in head
        if ok:
            try:
                head.decode("utf-8")
            except UnicodeDecodeError as exc:  # may cut a multi-byte char at the end
                ok = exc.start >= len(head) - 3
    if not ok:
        raise FileTypeNotAllowed("The file content does not match its type")


def complete(db: Session, up: Upload, actor: User) -> Upload:
    if up.status == "uploaded":
        return up
    storage = get_storage()
    if not storage.exists(up.storage_key):
        raise ValidationFailed("File has not been uploaded yet")
    size = storage.size(up.storage_key)
    if size > max_bytes(up.kind):
        raise FileTooLarge(details={"max_bytes": max_bytes(up.kind)})
    if size == 0:
        raise ValidationFailed("File is empty")
    digest = hashlib.sha256()
    head = b""
    for chunk in storage.iter_bytes(up.storage_key):
        if len(head) < 65536:
            head += chunk[: 65536 - len(head)]
        digest.update(chunk)
    _sniff(up.kind, _ext(up.original_name), head)
    up.size_bytes, up.sha256, up.status = size, digest.hexdigest(), "uploaded"
    audit.record(db, actor=actor, action="upload.complete", entity="upload", entity_id=up.id,
                 construction_id=up.construction_id,
                 after={"kind": up.kind, "name": up.original_name, "size": size})
    db.commit()
    return up


def register_existing(db: Session, c: Construction, kind: str, key: str, actor: User | None) -> Upload:
    """Seed helper: a file already in the data folder / bucket becomes an upload record."""
    name = key.rsplit("/", 1)[-1]
    validate_name(kind, name)
    up = Upload(construction_id=c.id, kind=kind, storage_key=key, original_name=name, status="pending",
                uploaded_by=actor.id if actor else None)
    db.add(up)
    db.flush()
    return complete(db, up, actor)  # type: ignore[arg-type]
