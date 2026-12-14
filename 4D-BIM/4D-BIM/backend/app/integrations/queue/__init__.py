"""Queue driver selected by QUEUE_DRIVER (local | sqs).

Every job is first stored in the `jobs` table (status, attempts, error). The driver decides how the
worker learns about it: the local runner polls the table; SQS delivers the job id to Lambda/ECS.
"""
from functools import lru_cache

from app.core.config import settings
from app.integrations.queue.base import QueueProvider


@lru_cache
def get_queue() -> QueueProvider:
    if settings.queue_driver == "sqs":
        from app.integrations.queue.sqs import SqsQueue

        return SqsQueue()
    from app.integrations.queue.local import LocalQueue

    return LocalQueue()
