"""Command line tools.

  python -m app.cli seed-admin     create admin/viewer users from ADMIN_* / VIEWER_* env (only if missing)
  python -m app.cli seed-folder    import every construction folder found in storage (data/ or S3)
"""
import argparse
import json
import sys

from app.core.config import settings
from app.core.logging import configure_logging, get_logger
from app.db.session import SessionLocal

log = get_logger("cli")


def seed_admin() -> None:
    from app.modules.auth.models import ROLE_ADMIN, ROLE_VIEWER
    from app.modules.auth.service import ensure_user

    with SessionLocal() as db:
        for email, password, role, name in (
            (settings.admin_email, settings.admin_password, ROLE_ADMIN, "Administrator"),
            (settings.viewer_email, settings.viewer_password, ROLE_VIEWER, "Viewer"),
        ):
            if not email or not password:
                log.info("seed_user_skipped", role=role, reason="email/password not set")
                continue
            created = ensure_user(db, email, password, role, name)
            log.info("seed_user", role=role, email=email, created=created)


def _latest(keys: list[str], exts: tuple[str, ...]) -> str | None:
    """Most recent file: timestamped uploads sort by name; a plain seed file is used when it is the only one."""
    files = [k for k in keys if k.lower().endswith(exts) and "/processed/" not in k]
    if not files:
        return None
    stamped = [k for k in files if k.rsplit("/", 1)[-1][:8].isdigit()]
    return sorted(stamped)[-1] if stamped else sorted(files)[-1]


def seed_folder() -> None:
    from sqlalchemy import select

    from app.integrations.storage import get_storage
    from app.modules.auth.models import ROLE_ADMIN, User
    from app.modules.bim import service as bim
    from app.modules.constructions import service as constructions
    from app.modules.constructions.models import Construction
    from app.modules.constructions.schemas import ConstructionCreateIn
    from app.modules.imports import service as imports
    from app.modules.uploads import service as uploads
    from app.utils.codes import CONSTRUCTION_CODE_RE

    storage = get_storage()
    all_keys = storage.list_keys("")
    folders = sorted({k.split("/", 1)[0] for k in all_keys if "/" in k and not k.startswith("_")})
    with SessionLocal() as db:
        admin = db.scalars(select(User).where(User.role == ROLE_ADMIN).order_by(User.created_at)).first()
        if admin is None:
            log.error("seed_folder_needs_admin")
            sys.exit(1)
        for code in folders:
            if not CONSTRUCTION_CODE_RE.match(code):
                log.warning("seed_folder_skipped", folder=code, reason="invalid code")
                continue
            if db.scalars(select(Construction).where(Construction.code == code)).first():
                log.info("seed_folder_exists", construction=code)
                continue
            keys = [k for k in all_keys if k.startswith(code + "/")]
            ifc = _latest([k for k in keys if k.startswith(f"{code}/ifc/")], (".ifc",))
            schedule = _latest([k for k in keys if k.startswith(f"{code}/schedule/")], (".csv", ".xml", ".xer"))
            # progress files are history: import all of them, plain seed file first, then uploads by time
            progress_files = sorted(
                (k for k in keys if k.startswith(f"{code}/progress/") and k.lower().endswith(".csv")),
                key=lambda k: (k.rsplit("/", 1)[-1][:8].isdigit(), k),
            )
            if not ifc or not schedule:
                log.warning("seed_folder_skipped", folder=code, reason="ifc and schedule are required")
                continue
            meta = {}
            if f"{code}/construction.json" in keys:
                meta = json.loads(storage.read_bytes(f"{code}/construction.json"))
            c = constructions.create(db, ConstructionCreateIn(
                code=code, name=meta.get("name") or code.replace("-", " ").replace("_", " ").title(),
                location=meta.get("location", ""), description=meta.get("description", ""),
                stall_days=int(meta.get("stall_days", settings.default_stall_days))), admin)

            up = uploads.register_existing(db, c, "ifc", ifc, admin)
            bim.create_version(db, c, up, admin)

            for kind, key in [("schedule", schedule)] + [("progress", k) for k in progress_files]:
                up = uploads.register_existing(db, c, kind, key, admin)
                imp = imports.create_import(db, c, up, kind, admin)
                if imp.errors:
                    log.error("seed_import_has_errors", construction=code, kind=kind, errors=imp.errors[:10])
                    continue
                imports.confirm(db, imp, admin)
            log.info("seed_folder_created", construction=code, ifc=ifc, schedule=schedule,
                     progress_files=len(progress_files))


def main() -> None:
    configure_logging("cli")
    parser = argparse.ArgumentParser(prog="app.cli")
    parser.add_argument("command", choices=["seed-admin", "seed-folder"])
    args = parser.parse_args()
    {"seed-admin": seed_admin, "seed-folder": seed_folder}[args.command]()


if __name__ == "__main__":
    main()
