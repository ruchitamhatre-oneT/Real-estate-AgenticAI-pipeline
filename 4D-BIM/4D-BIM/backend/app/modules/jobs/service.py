"""Job records. enqueue() adds a row to the caller's transaction; notify() must run after commit."""
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.time import utcnow
from app.integrations.queue import get_queue
from app.modules.jobs.models import JOB_DONE, JOB_FAILED, JOB_QUEUED, JOB_RUNNING, Job


def enqueue(db: Session, job_type: str, payload: dict, construction_id: int | None = None) -> Job:
    job = Job(type=job_type, payload=payload, status=JOB_QUEUED, construction_id=construction_id)
    db.add(job)
    db.flush()
    return job


def notify(job: Job) -> None:
    get_queue().notify(job.id)


def claim_next(db: Session) -> Job | None:
    """Local runner: lock and mark the next due job as running."""
    job = db.scalars(
        select(Job).where(Job.status == JOB_QUEUED, Job.run_after <= utcnow())
        .order_by(Job.created_at).limit(1).with_for_update(skip_locked=True)
    ).first()
    if job:
        job.status = JOB_RUNNING
        job.attempts += 1
        job.started_at = utcnow()
        db.commit()
    return job


def claim_by_id(db: Session, job_id: int) -> Job | None:
    """SQS runners: the message carries the job id."""
    job = db.scalars(select(Job).where(Job.id == job_id).with_for_update(skip_locked=True)).first()
    if not job or job.status in (JOB_DONE, JOB_RUNNING):
        return None
    job.status = JOB_RUNNING
    job.attempts += 1
    job.started_at = utcnow()
    db.commit()
    return job


def mark_done(db: Session, job: Job) -> None:
    job.status = JOB_DONE
    job.finished_at = utcnow()
    job.error = None
    db.commit()


def mark_failed(db: Session, job: Job, error: str) -> bool:
    """Returns True if the job will be retried."""
    job.error = error[:4000]
    job.finished_at = utcnow()
    if job.attempts < job.max_attempts:
        job.status = JOB_QUEUED
        job.run_after = utcnow() + timedelta(seconds=30 * (2 ** (job.attempts - 1)))
        db.commit()
        return True
    job.status = JOB_FAILED
    db.commit()
    return False


def requeue_stale(db: Session, older_than_minutes: int = 60) -> int:
    """Jobs left 'running' by a crashed worker go back to the queue."""
    res = db.execute(
        update(Job).where(Job.status == JOB_RUNNING,
                          Job.started_at < utcnow() - timedelta(minutes=older_than_minutes))
        .values(status=JOB_QUEUED)
    )
    db.commit()
    return res.rowcount or 0
