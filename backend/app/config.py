from functools import lru_cache
from pathlib import Path
from decimal import Decimal
from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")
    rpc_url: str = "http://127.0.0.1:8545"
    chain_id: int = 31337
    rpc_timeout: float = Field(default=10, gt=0)
    cors_origins: list[str] = ["http://localhost:3000", "http://localhost:5173"]
    pinata_jwt: SecretStr = SecretStr("")
    ipfs_gateway_url: str = "https://gateway.pinata.cloud/ipfs"
    # Tried in order after IPFS_GATEWAY_URL when it fails (public gateways often return HTTP 429).
    ipfs_fallback_gateways: list[str] = ["https://ipfs.io/ipfs", "https://dweb.link/ipfs"]
    gateway_timeout_seconds: float = Field(default=20, gt=0)
    gateway_retry_seconds: float = Field(default=1.5, ge=0)
    # Server-side block-explorer key for the campaign activity log (never sent to the browser).
    etherscan_api_key: SecretStr = SecretStr("")
    etherscan_api_url: str = "https://api.etherscan.io/v2/api"
    max_upload_bytes: int = Field(default=10 * 1024 * 1024, gt=0)
    max_media_bytes: int = Field(default=50 * 1024 * 1024, gt=0)
    platform_address: str = ""
    # base64-encoded 32-byte AES-256 key for access-controlled IPFS files.
    file_encryption_key: SecretStr = SecretStr("")
    auth_max_age_seconds: int = Field(default=300, gt=0)
    governance_token_address: str = ""
    diamond_nft_address: str = ""
    token_decimals: int = Field(default=18, ge=0, le=255)
    token_tier_threshold: Decimal = Field(default=Decimal("1000"), ge=0)
    abi_dir: Path = BACKEND_DIR / "abis"


@lru_cache
def get_settings() -> Settings:
    return Settings()

