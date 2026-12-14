"""Application settings, loaded from environment and .env.{APP_ENV}."""
import os
from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_APP_ENV = os.getenv("APP_ENV", "local")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", f".env.{_APP_ENV}"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # --- general ---
    app_env: Literal["local", "dev", "production"] = "local"
    app_name: str = "4D BIM Dashboard"
    app_timezone: str = "Asia/Kolkata"
    log_level: str = "INFO"
    log_format: Literal["console", "json"] = "console"
    api_docs_enabled: bool = True
    # Comma-separated list of allowed frontend origins; override with CORS_ORIGINS in the env file.
    cors_origins: str = "http://localhost:3000,https://crewneck-reposefully-adelina.ngrok-free.dev"

    # --- database / redis ---
    database_url: str = "postgresql+psycopg://bim:bim@localhost:5432/bim4d"
    redis_url: str = "redis://localhost:6379/0"

    # --- auth ---
    jwt_secret: str = Field(default="change-me-in-env", min_length=16)
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 7
    cookie_secure: bool = False
    cookie_samesite: Literal["lax", "strict"] = "strict"
    login_max_attempts: int = 5
    login_lock_minutes: int = 15
    login_rate_per_minute: int = 10
    password_min_length: int = 8
    admin_email: str | None = None
    admin_password: str | None = None
    viewer_email: str | None = None
    viewer_password: str | None = None

    # --- drivers ---
    storage_driver: Literal["local", "s3"] = "local"
    queue_driver: Literal["local", "sqs"] = "local"
    analytics_driver: Literal["builtin", "quicksight"] = "builtin"

    # --- local drivers ---
    local_data_dir: str = "./data"
    worker_poll_seconds: float = 3.0
    seed_on_start: bool = False

    # --- aws (credentials come from the IAM role, never from env) ---
    aws_region: str = "ap-south-1"
    s3_bucket: str | None = None
    s3_presign_seconds: int = 900
    sqs_queue_url: str | None = None
    worker_runtime: Literal["lambda", "ecs"] = "lambda"
    quicksight_account_id: str | None = None
    quicksight_dashboard_id: str | None = None
    quicksight_dataset_ids: str = ""
    quicksight_embed_mode: Literal["anonymous", "registered"] = "anonymous"
    quicksight_namespace: str = "default"
    quicksight_user_arn: str | None = None

    # --- limits / rules ---
    max_ifc_mb: int = 500
    max_schedule_mb: int = 20
    max_progress_mb: int = 20
    default_stall_days: int = 7

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_local(self) -> bool:
        return self.app_env == "local"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
