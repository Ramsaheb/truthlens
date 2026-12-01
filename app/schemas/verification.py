from typing import Literal
from pydantic import BaseModel, Field, field_validator
from app.core.config import settings


class VerificationRequest(BaseModel):
    answer: str = Field(min_length=1, max_length=settings.MAX_ANSWER_LENGTH)
    evidence: list[str] | None = Field(
        default=None,
        max_length=50,
        description="Optional caller-supplied evidence passages to verify against.",
    )

    @field_validator("answer")
    @classmethod
    def strip_and_require_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("answer must not be blank.")
        return cleaned


class ClaimResult(BaseModel):
    claim: str
    verdict: Literal[
        "supported",
        "contradicted",
        "insufficient_evidence",
        "unverifiable",
    ] = "insufficient_evidence"
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    evidence: list[str] = Field(default_factory=list)
    explanation: str = "Evidence verification is pending."


class VerificationResponse(BaseModel):
    total_claims: int
    results: list[ClaimResult]
    overall_status: str
    seas_score: float | None = Field(default=None, ge=0.0, le=1.0)
    processing_time_ms: float | None = None
