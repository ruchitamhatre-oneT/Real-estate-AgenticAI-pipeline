import json

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings
from app.core.exceptions import QueueUnavailable
from app.integrations.queue.base import QueueProvider


class SqsQueue(QueueProvider):
    name = "sqs"

    def __init__(self):
        if not settings.sqs_queue_url:
            raise RuntimeError("SQS_QUEUE_URL is required when QUEUE_DRIVER=sqs")
        self.client = boto3.client("sqs", region_name=settings.aws_region)

    def notify(self, job_id: int) -> None:
        try:
            self.client.send_message(QueueUrl=settings.sqs_queue_url,
                                     MessageBody=json.dumps({"job_id": str(job_id)}))
        except (BotoCoreError, ClientError) as exc:
            raise QueueUnavailable() from exc
