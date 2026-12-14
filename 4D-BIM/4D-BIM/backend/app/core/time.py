"""Time helpers. 'Today' is the calendar date in the configured site time zone (APP_TIMEZONE)."""
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from app.core.config import settings


def utcnow() -> datetime:
    return datetime.now(UTC)


def today() -> date:
    return datetime.now(ZoneInfo(settings.app_timezone)).date()
