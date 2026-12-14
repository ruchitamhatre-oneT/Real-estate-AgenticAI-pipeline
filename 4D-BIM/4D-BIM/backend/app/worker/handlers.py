"""Job type → handler. The same code runs in the local runner, Lambda and ECS."""
import traceback
from collections.abc import Callable

import structlog
from sqlalchemy.orm import Session

from app.core.logging import get_logger
from app.core.time import today
from app.db.session import SessionLocal
from app.modules.jobs import service as jobs
from app.modules.jobs.models import Job

log = get_logger(__name__)


def _process_model(db: Session, payload: dict):
    from app.modules.bim.processing.pipeline import process_model

    return process_model(db, payload)


def _process_model_failed(db: Session, payload: dict, error: str):
    from app.modules.bim.processing.pipeline import on_process_model_failed

    on_process_model_failed(db, payload, error)


def _export_analytics(db: Session, payload: dict):
    from app.modules.analytics.service import export
    from app.modules.constructions.models import Construction

    c = db.get(Construction, int(payload["construction_id"]))
    return export(db, c, today()) if c else None


HANDLERS: dict[str, tuple[Callable, Callable | None]] = {
    "process_model": (_process_model, _process_model_failed),
    "export_analytics": (_export_analytics, None),
}


def run(job: Job) -> bool:
    """Runs a claimed job. Returns True on success."""
    from app.modules.bim.processing.pipeline import PermanentJobError

    structlog.contextvars.bind_contextvars(job_id=str(job.id), job_type=job.type)
    handler, on_fail = HANDLERS.get(job.type, (None, None))
    db = SessionLocal()
    try:
        if handler is None:
            raise PermanentJobError(f"Unknown job type {job.type}")
        log.info("job_start", attempt=job.attempts)
        result = handler(db, job.payload)
        job_row = db.get(Job, job.id)
        jobs.mark_done(db, job_row)
        log.info("job_done", result=result)
        return True
    except Exception as exc:
        db.rollback()
        permanent = isinstance(exc, PermanentJobError)
        error = f"{type(exc).__name__}: {exc}"
        log.error("job_failed", error=error, permanent=permanent,
                  trace=None if permanent else traceback.format_exc()[-3000:])
        job_row = db.get(Job, job.id)
        if permanent:
            job_row.attempts = job_row.max_attempts
        retry = jobs.mark_failed(db, job_row, error)
        if not retry and on_fail:
            try:
                on_fail(db, job.payload, str(exc))
            except Exception:
                db.rollback()
                log.exception("job_fail_hook_error")
        return False
    finally:
        db.close()
        structlog.contextvars.unbind_contextvars("job_id", "job_type")
