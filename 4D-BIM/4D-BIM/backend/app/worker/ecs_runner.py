"""ECS Fargate worker for large models: long-polls SQS.  Run: python -m app.worker.ecs_runner"""
import json
import signal

import boto3

from app.core.config import settings
from app.core.logging import configure_logging, get_logger
from app.db.session import SessionLocal
from app.modules.jobs import service as jobs
from app.worker.handlers import run
from app.worker.lambda_handler import _requeue_if_needed

_stop = False


def _handle_stop(*_):
    global _stop
    _stop = True


def main() -> None:
    configure_logging("worker")
    log = get_logger("ecs-worker")
    signal.signal(signal.SIGTERM, _handle_stop)
    sqs = boto3.client("sqs", region_name=settings.aws_region)
    log.info("ecs_worker_started")
    while not _stop:
        resp = sqs.receive_message(QueueUrl=settings.sqs_queue_url, MaxNumberOfMessages=1, WaitTimeSeconds=20,
                                   VisibilityTimeout=3600)
        for msg in resp.get("Messages", []):
            job_id = int(json.loads(msg["Body"])["job_id"])
            with SessionLocal() as db:
                job = jobs.claim_by_id(db, job_id)
            if job and not run(job):
                _requeue_if_needed(job_id)
            sqs.delete_message(QueueUrl=settings.sqs_queue_url, ReceiptHandle=msg["ReceiptHandle"])


if __name__ == "__main__":
    main()
