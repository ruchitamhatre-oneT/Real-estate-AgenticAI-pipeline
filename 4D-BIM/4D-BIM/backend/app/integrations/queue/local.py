from app.integrations.queue.base import QueueProvider


class LocalQueue(QueueProvider):
    """The local runner polls the jobs table, so nothing to send."""

    name = "local"

    def notify(self, job_id: int) -> None:
        return None
