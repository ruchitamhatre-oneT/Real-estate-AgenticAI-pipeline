"""Local worker: polls the jobs table (QUEUE_DRIVER=local).  Run: python -m app.worker.local_runner"""
import signal
import time

from app.core.config import settings
from app.core.logging import configure_logging, get_logger
from app.db.session import SessionLocal
from app.modules.jobs import service as jobs
from app.worker.handlers import run

_stop = False


def _handle_stop(*_):
    global _stop
    _stop = True


def main() -> None:
    configure_logging("worker")
    log = get_logger("worker")
    signal.signal(signal.SIGTERM, _handle_stop)
    signal.signal(signal.SIGINT, _handle_stop)

    with SessionLocal() as db:
        n = jobs.requeue_stale(db)
        if n:
            log.warning("requeued_stale_jobs", count=n)
    log.info("worker_started", poll_seconds=settings.worker_poll_seconds)

    while not _stop:
        try:
            with SessionLocal() as db:
                job = jobs.claim_next(db)
        except Exception as exc:  # database not reachable yet
            log.warning("worker_poll_error", error=str(exc))
            time.sleep(settings.worker_poll_seconds * 2)
            continue
        if job is None:
            time.sleep(settings.worker_poll_seconds)
            continue
        run(job)
    log.info("worker_stopped")


if __name__ == "__main__":
    main()
