from abc import ABC, abstractmethod


class QueueProvider(ABC):
    name: str

    @abstractmethod
    def notify(self, job_id: int) -> None:
        """Called after the job row is committed."""
