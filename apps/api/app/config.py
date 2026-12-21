from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "SentinelScan Control Plane API"
    api_prefix: str = "/api/v1"
    database_url: str = "sqlite+aiosqlite:///./sentinelscan.db"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str = "change-me-in-production-sentinelscan-jwt-secret-32b"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    allow_local_dev_targets: bool = False
    require_domain_verification: bool = False
    default_user_agent: str = (
        "SentinelScan-Authorized-Audit/1.0 (+https://sentinelscan.io/bot)"
    )
    gemini_api_key: str = ""
    ai_model: str = "gemini-3.5-flash-lite"
    ai_timeout_sec: int = 90
    ai_max_evidence_chars: int = 45000
    stripe_public_key: str = ""
    stripe_secret_key: str = ""
    stripe_secet_key: str = ""
    stripe_webhook_secret: str = ""
    admin_email: str = "admin@sentinelscan.io"
    admin_password: str = "SentinelAdmin#2026"
    admin_email: str = "admin@sentinelscan.io"
    admin_password: str = "SentinelAdmin#2026"

    @property
    def resolved_stripe_secret_key(self) -> str:
        return (self.stripe_secret_key or self.stripe_secet_key or "").strip()


settings = Settings()
