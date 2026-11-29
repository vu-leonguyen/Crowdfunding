"""Public on-chain history of a campaign, read from the block explorer's log index.

Free RPC tiers cap eth_getLogs to tiny block ranges (Alchemy: 10 blocks), so scanning the
chain from the deployment block is unreliable in the browser. Etherscan indexes every log;
the API key stays on the server. Logs are returned raw (topics + data) and decoded by the
DApp with the contract ABI, so the backend never reinterprets on-chain data.
"""
import httpx
from pydantic import BaseModel

from app.config import Settings
from app.core.errors import ServiceError

EXPLORER_CHAINS = {1, 11155111}


class ActivityLog(BaseModel):
    block_number: int
    timestamp: int
    tx_hash: str
    log_index: int
    topics: list[str]
    data: str


def _hex(value) -> int:
    """Etherscan returns hex strings ("0x1a"; "0x" means 0) and occasionally decimals."""
    text = str(value or "0").strip().lower()
    if text.startswith("0x"):
        return int(text, 16) if len(text) > 2 else 0
    return int(text)


class ActivityService:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.settings, self.client = settings, client

    async def logs(self, campaign_id: int, from_block: int) -> list[ActivityLog]:
        if self.settings.chain_id not in EXPLORER_CHAINS:
            raise ServiceError(501, "explorer_unsupported", "No block explorer for this chain; read logs via RPC.")
        key = self.settings.etherscan_api_key.get_secret_value()
        if not key:
            raise ServiceError(503, "explorer_not_configured", "ETHERSCAN_API_KEY is not configured.")
        if not self.settings.platform_address:
            raise ServiceError(503, "contract_not_configured", "PLATFORM_ADDRESS is not configured.")
        params = {
            "chainid": str(self.settings.chain_id), "module": "logs", "action": "getLogs",
            "address": self.settings.platform_address, "fromBlock": str(from_block), "toBlock": "latest",
            "topic1": "0x" + format(campaign_id, "064x"), "page": "1", "offset": "1000", "apikey": key,
        }
        try:
            response = await self.client.get(self.settings.etherscan_api_url, params=params, timeout=20)
            response.raise_for_status()
            body = response.json()
            result = body.get("result")
            if body.get("status") != "1":
                # Etherscan answers "No records found" with status 0 and an empty list.
                if isinstance(result, list):
                    return []
                raise ValueError("explorer error")
            items = [ActivityLog(block_number=_hex(r["blockNumber"]), timestamp=_hex(r["timeStamp"]),
                                 tx_hash=r["transactionHash"], log_index=_hex(r.get("logIndex")),
                                 topics=list(r["topics"]), data=r["data"]) for r in result]
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            raise ServiceError(502, "explorer_failed", "Unable to read logs from the block explorer.") from None
        return items
