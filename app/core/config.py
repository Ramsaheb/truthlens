from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "TruthLens"
    VERSION: str = "0.2.0"
    DEBUG: bool = False

    MAX_ANSWER_LENGTH: int = 10_000
    MAX_CLAIMS: int = 25
    RETRIEVAL_TIMEOUT_S: float = 3.0
    MAX_CONCURRENT_REQUESTS: int = 3
    EVIDENCE_CACHE_SIZE: int = 512
    TOP_K_EVIDENCE: int = 3
    ENABLE_EXTERNAL_RETRIEVAL: bool = True
    ALLOWED_ORIGINS: list[str] = ["*"]

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
    )


settings = Settings()
