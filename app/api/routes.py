from fastapi import APIRouter, Request
from app.schemas.verification import VerificationRequest, VerificationResponse
from app.services.verification_service import analyze_answer

router = APIRouter(prefix="/api/v1", tags=["Verification"])


@router.post("/verify", response_model=VerificationResponse)
async def verify_answer(payload: VerificationRequest, request: Request) -> VerificationResponse:
    client = getattr(request.app.state, "http_client", None)
    return await analyze_answer(
        answer=payload.answer,
        client=client,
        custom_evidence=payload.evidence,
    )
