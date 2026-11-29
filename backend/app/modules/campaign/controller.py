from fastapi import APIRouter, Depends, Query, Request

from app.config import Settings, get_settings
from app.core.errors import ServiceError

from app.shared.contract_loader import get_contract

from .dto.campaign_response_dto import CampaignResponseDto, CampaignStatsDto
from .activity import ActivityLog, ActivityService
from .service import CampaignNotFound, CampaignService

router = APIRouter(prefix="/campaigns", tags=["campaigns"])


def get_service(contract=Depends(get_contract)) -> CampaignService:
    return CampaignService(contract)


def _call(fn, *args):
    try:
        return fn(*args)
    except CampaignNotFound:
        raise ServiceError(404, "campaign_not_found", "Campaign not found.") from None


@router.get("", response_model=list[CampaignResponseDto])
def list_campaigns(s: CampaignService = Depends(get_service)):
    return s.list()


@router.get("/{campaign_id}", response_model=CampaignResponseDto)
def get_campaign(campaign_id: int, s: CampaignService = Depends(get_service)):
    return _call(s.get, campaign_id)


@router.get("/{campaign_id}/stats", response_model=CampaignStatsDto)
def get_stats(campaign_id: int, s: CampaignService = Depends(get_service)):
    return _call(s.stats, campaign_id)


@router.get("/{campaign_id}/activity", response_model=list[ActivityLog])
async def get_activity(request: Request, campaign_id: int, from_block: int = Query(0, ge=0),
                       settings: Settings = Depends(get_settings)):
    """Raw contract logs of a campaign (topic1 = campaignId) via the block explorer; decoded by the DApp."""
    return await ActivityService(settings, request.app.state.http_client).logs(campaign_id, from_block)
