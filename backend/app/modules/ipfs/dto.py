from pydantic import BaseModel


class UploadResponse(BaseModel):
    cid: str
    ipfs_uri: str
    gateway_url: str
    size: int
    kind: str
    encrypted: bool
    mime_type: str


class ProtectedItem(BaseModel):
    cid: str
    ipfs_uri: str
    title: str
    mime_type: str
    pinned_at: str
