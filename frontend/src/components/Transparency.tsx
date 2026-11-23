import { useEffect, useState } from "react";
import { BrowserProvider, Contract, formatEther, Log, toBeHex, zeroPadValue } from "ethers";
import { CAMPAIGN_STATE_LABELS, DeployedAddresses } from "../utils/web3";
import { addressUrl, shortAddress, txUrl } from "../utils/explorer";
import { getCampaignActivity } from "../utils/api";

/** Address shown in full on hover, with a copy button and an explorer link (anti-phishing). */
export function AddressLink({ address, chainId, label }: { address: string; chainId: number; label?: string }) {
  const [copied, setCopied] = useState(false);
  const url = addressUrl(chainId, address);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <span className="address-link" title={address}>
      {label && <span className="address-label">{label}</span>}
      <code>{shortAddress(address)}</code>
      <button type="button" className="link" onClick={copy} title="Sao chép địa chỉ đầy đủ">
        {copied ? "✓" : "⧉"}
      </button>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" title="Xem trên Etherscan">
          ↗
        </a>
      )}
    </span>
  );
}

/** Deployed contract addresses with links to their verified source code. */
export function ContractsPanel({ addrs, chainId }: { addrs: DeployedAddresses; chainId: number }) {
  const rows: [string, string][] = [
    ["CrowdOpsPlatform (Escrow & Voting)", addrs.CrowdOpsPlatform],
    ["GovernanceToken ($CROPS, ERC-20)", addrs.GovernanceToken],
    ["DiamondPatronNFT ($DIAMOND, ERC-721)", addrs.DiamondPatronNFT],
  ];
  const hasExplorer = !!addressUrl(chainId, addrs.CrowdOpsPlatform);
  return (
    <div className="contracts-panel">
      <strong>🛡️ Xác minh hợp đồng (chống giả mạo)</strong>
      <p className="meta">
        Chỉ ký giao dịch khi MetaMask hiển thị đúng các địa chỉ dưới đây.{" "}
        {hasExplorer
          ? "Mã nguồn đã được verify công khai trên Etherscan."
          : "Mạng local không có Etherscan; khi demo hãy dùng Sepolia."}
      </p>
      <ul>
        {rows.map(([name, address]) => (
          <li key={address}>
            <span>{name}</span>
            <code>{address}</code>
            {hasExplorer && (
              <a href={addressUrl(chainId, address, true)!} target="_blank" rel="noreferrer">
                ✅ Verified ↗
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ActivityItem {
  key: string;
  block: number;
  index: number;
  txHash: string;
  time?: number;
  icon: string;
  text: React.ReactNode;
}

const LOG_CHUNK = 5_000;
const VOTE_LABEL = ["None", "Approve", "Reject"];

interface RawLog {
  blockNumber: number;
  index: number;
  transactionHash: string;
  topics: readonly string[];
  data: string;
  timestamp?: number;
}

/** All platform logs whose topic1 (campaignId) matches, scanned in block ranges straight from the RPC. */
async function logsViaRpc(provider: BrowserProvider, platform: string, campaignId: number, from: number): Promise<RawLog[]> {
  const latest = await provider.getBlockNumber();
  const topic = zeroPadValue(toBeHex(campaignId), 32);
  const ranges: [number, number][] = [];
  for (let start = from; start <= latest; start += LOG_CHUNK) {
    ranges.push([start, Math.min(latest, start + LOG_CHUNK - 1)]);
  }
  const chunks = await Promise.all(
    ranges.map(([fromBlock, toBlock]) => provider.getLogs({ address: platform, topics: [null, topic], fromBlock, toBlock }))
  );
  const logs: Log[] = chunks.flat();
  const times = new Map<number, number>();
  await Promise.all(
    [...new Set(logs.map((l) => l.blockNumber))].map(async (b) => {
      const block = await provider.getBlock(b);
      if (block) times.set(b, block.timestamp);
    })
  );
  return logs.map((l) => ({
    blockNumber: l.blockNumber,
    index: l.index,
    transactionHash: l.transactionHash,
    topics: l.topics,
    data: l.data,
    timestamp: times.get(l.blockNumber),
  }));
}

/**
 * Public, tamper-proof history of one campaign read straight from contract events:
 * every contribution, vote, payout and refund with a link to the transaction.
 */
export function ActivityLog({
  provider,
  platform,
  addrs,
  chainId,
  campaignId,
  refreshKey,
}: {
  provider: BrowserProvider;
  platform: Contract;
  addrs: DeployedAddresses;
  chainId: number;
  campaignId: number;
  refreshKey: number;
}) {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      setError("");
      try {
        const from = addrs.deployBlock ?? 0;
        let logs: RawLog[];
        try {
          logs = await logsViaRpc(provider, addrs.CrowdOpsPlatform, campaignId, from);
        } catch {
          // Free RPC tiers cap eth_getLogs ranges; fall back to the backend's block-explorer index.
          logs = (await getCampaignActivity(campaignId, from)).map((l) => ({
            blockNumber: l.block_number,
            index: l.log_index,
            transactionHash: l.tx_hash,
            topics: l.topics,
            data: l.data,
            timestamp: l.timestamp,
          }));
        }
        const addr = (a: string) => <AddressLink address={a} chainId={chainId} />;
        const parsed: ActivityItem[] = [];
        for (const log of logs) {
          const ev = platform.interface.parseLog({ topics: log.topics, data: log.data });
          if (!ev) continue;
          const a = ev.args;
          const base = { key: `${log.transactionHash}-${log.index}`, block: log.blockNumber, index: log.index, txHash: log.transactionHash, time: log.timestamp };
          switch (ev.name) {
            case "CampaignCreated":
              parsed.push({ ...base, icon: "🚀", text: <>Tạo chiến dịch bởi {addr(a.creator)} — mục tiêu {formatEther(a.goal)} ETH</> });
              break;
            case "FundContributed":
              parsed.push({ ...base, icon: "💰", text: <>{addr(a.backer)} góp {formatEther(a.amount)} ETH (tổng {formatEther(a.totalRaised)} ETH)</> });
              break;
            case "CampaignStateChanged":
              parsed.push({ ...base, icon: "🔄", text: <>Trạng thái → {CAMPAIGN_STATE_LABELS[Number(a.newState)] ?? a.newState}</> });
              break;
            case "SpendingRequestCreated":
              parsed.push({ ...base, icon: "📝", text: <>Đề xuất giải ngân #{a.requestId.toString()}: {formatEther(a.amount)} ETH → {addr(a.recipient)}</> });
              break;
            case "VoteCast":
              parsed.push({ ...base, icon: Number(a.vote) === 1 ? "👍" : "👎", text: <>{addr(a.backer)} bỏ phiếu {VOTE_LABEL[Number(a.vote)]} đề xuất #{a.requestId.toString()} (trọng số {formatEther(a.weight)} ETH)</> });
              break;
            case "SpendingFinalized":
              parsed.push({ ...base, icon: "✅", text: <>Giải ngân đề xuất #{a.requestId.toString()}: {formatEther(a.amount)} ETH → {addr(a.recipient)}</> });
              break;
            case "SpendingRejected":
              parsed.push({ ...base, icon: "⛔", text: <>Đề xuất #{a.requestId.toString()} bị cộng đồng bác bỏ (≥ 50% Reject) — khóa vĩnh viễn</> });
              break;
            case "RefundClaimed":
              parsed.push({ ...base, icon: "↩️", text: <>{addr(a.backer)} nhận hoàn tiền {formatEther(a.amount)} ETH</> });
              break;
          }
        }
        parsed.sort((x, y) => y.block - x.block || y.index - x.index);
        if (alive) setItems(parsed);
      } catch (err) {
        console.error(err);
        if (alive) setError("Không đọc được lịch sử on-chain (RPC giới hạn truy vấn log và backend/Etherscan không phản hồi). Thử lại sau.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [provider, platform, addrs, chainId, campaignId, refreshKey]);

  if (error) return <div className="alert error small">{error}</div>;
  if (!items) return <p className="meta">Đang đọc sự kiện on-chain...</p>;
  if (items.length === 0) return <p className="meta">Chưa có sự kiện nào.</p>;
  return (
    <ul className="activity-log">
      {items.map((it) => {
        const url = txUrl(chainId, it.txHash);
        return (
          <li key={it.key}>
            <span className="activity-icon">{it.icon}</span>
            <span className="activity-text">{it.text}</span>
            <span className="activity-meta">
              {it.time ? new Date(it.time * 1000).toLocaleString("vi-VN") : ""} · block {it.block} ·{" "}
              {url ? (
                <a href={url} target="_blank" rel="noreferrer" title={it.txHash}>
                  tx ↗
                </a>
              ) : (
                <code title={it.txHash}>{it.txHash.slice(0, 10)}…</code>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
