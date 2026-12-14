"""AWS Lambda entry point (container image, SQS trigger). Message body: {"job_id": "..."}.

Retries are controlled by the jobs table: a failed job that should retry is re-sent to SQS with a delay.
"""
import json

import boto3

from app.core.config import settings
from app.core.logging import configure_logging, get_logger
from app.db.session import SessionLocal
from app.modules.jobs import service as jobs
from app.modules.jobs.models import JOB_QUEUED, Job
from app.worker.handlers import run

configure_logging("worker")
log = get_logger("lambda")


def _requeue_if_needed(job_id: int) -> None:
    with SessionLocal() as db:
        job = db.get(Job, job_id)
        if job and job.status == JOB_QUEUED and settings.sqs_queue_url:
            boto3.client("sqs", region_name=settings.aws_region).send_message(
                QueueUrl=settings.sqs_queue_url, MessageBody=json.dumps({"job_id": str(job_id)}),
                DelaySeconds=min(900, 30 * (2 ** max(0, job.attempts - 1))))


def handler(event, context):
    for record in event.get("Records", []):
        job_id = int(json.loads(record["body"])["job_id"])
        with SessionLocal() as db:
            job = jobs.claim_by_id(db, job_id)
        if job is None:
            log.info("job_skipped", job_id=str(job_id))
            continue
        if not run(job):
            _requeue_if_needed(job_id)
    return {"ok": True}
