import { BrowserProvider, Contract, Eip1193Provider, formatEther, Interface, Result, Signer } from "ethers";
import PlatformArtifact from "../contracts/CrowdOpsPlatform.json";
import CropsArtifact from "../contracts/GovernanceToken.json";
import DiamondArtifact from "../contracts/DiamondPatronNFT.json";
import AddressesMap from "../contracts/addresses.json";

export interface DeployedAddresses {
  network: string;
  CrowdOpsPlatform: string;
  GovernanceToken: string;
  DiamondPatronNFT: string;
  /** Block of the platform deployment; the activity log scans events from here. */
  deployBlock?: number;
}

export const CAMPAIGN_STATE_LABELS = [
  "Fundraising",
  "Successful",
  "Failed",
  "Operational",
  "Closed",
] as const;

declare global {
  interface Window {
    ethereum?: Eip1193Provider & {
      on?: (event: string, listener: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
    };
  }
}

export function getAddressesForChain(chainId: number): DeployedAddresses | null {
  const map = AddressesMap as Record<string, DeployedAddresses>;
  return map[String(chainId)] ?? null;
}

export async function connectWallet(): Promise<{
  provider: BrowserProvider;
  signer: Signer;
  address: string;
  chainId: number;
}> {
  if (!window.ethereum) {
    throw new Error("Không tìm thấy MetaMask. Vui lòng cài đặt MetaMask extension.");
  }
  const provider = new BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  const network = await provider.getNetwork();
  return { provider, signer, address, chainId: Number(network.chainId) };
}

export function getContracts(signerOrProvider: Signer | BrowserProvider, addrs: DeployedAddresses) {
  return {
    platform: new Contract(addrs.CrowdOpsPlatform, PlatformArtifact.abi, signerOrProvider),
    crops: new Contract(addrs.GovernanceToken, CropsArtifact.abi, signerOrProvider),
    diamond: new Contract(addrs.DiamondPatronNFT, DiamondArtifact.abi, signerOrProvider),
  };
}

// ------------------------------------------------------------------ contract revert decoding

const ERROR_INTERFACES = [PlatformArtifact.abi, CropsArtifact.abi, DiamondArtifact.abi].map((abi) => new Interface(abi));
const eth = (v: unknown) => `${formatEther(v as bigint)} ETH`;

/** Vietnamese explanation for each custom error the contracts can revert with. */
const CONTRACT_ERRORS: Record<string, (args: Result) => string> = {
  InvalidGoal: () => "Mục tiêu vốn phải lớn hơn 0.",
  InvalidDeadline: () => "Thời hạn chiến dịch quá ngắn (tối thiểu 1 phút).",
  EmptyString: () => "Thiếu thông tin bắt buộc (tiêu đề / mô tả / CID).",
  CampaignNotFound: () => "Chiến dịch không tồn tại.",
  CampaignNotActive: (a) =>
    `Chiến dịch đang ở trạng thái ${CAMPAIGN_STATE_LABELS[Number(a[1])] ?? a[1]} nên không cho phép thao tác này.`,
  CampaignDeadlinePassed: () => "Chiến dịch đã hết hạn, không thể đóng góp thêm.",
  CampaignStillActive: () => "Chiến dịch chưa hết hạn — chưa thể hoàn tiền.",
  ZeroContribution: () => "Số tiền đóng góp phải lớn hơn 0.",
  RefundNotAvailable: () => "Không thể hoàn tiền: chiến dịch đã đạt mục tiêu vốn.",
  NoContributionToRefund: () => "Ví này không có khoản đóng góp nào để hoàn (hoặc đã hoàn rồi).",
  Unauthorized: () => "Chỉ creator của chiến dịch mới được thực hiện thao tác này.",
  TransferFailed: () => "Chuyển ETH thất bại.",
  SpendingRequestNotFound: () => "Đề xuất chi tiêu không tồn tại.",
  RequestAlreadyCompleted: () => "Đề xuất này đã được giải ngân trước đó.",
  RequestAlreadyClosed: () =>
    "Đề xuất đã bị cộng đồng bác bỏ (≥ 50% phiếu Reject) nên bị khóa vĩnh viễn — smart contract không cho phép rút tiền.",
  AlreadyVoted: () => "Ví này đã bỏ phiếu cho đề xuất này rồi.",
  NotABacker: () => "Chỉ backer đã góp vốn vào chiến dịch mới được bỏ phiếu.",
  InsufficientRemainingFunds: (a) => `Số tiền đề xuất (${eth(a[0])}) vượt quá quỹ còn lại (${eth(a[1])}).`,
  ApprovalThresholdNotMet: (a) => {
    const total = BigInt(a[1]);
    const pct = total > 0n ? Number((BigInt(a[0]) * 10000n) / total) / 100 : 0;
    return `Chưa đủ phiếu tán thành: mới ${pct}% tổng vốn (cần > 50%) — smart contract từ chối giải ngân.`;
  },
  InvalidRecipient: () => "Địa chỉ nhận tiền không hợp lệ.",
  InvalidThreshold: () => "Ngưỡng Diamond phải lớn hơn 0.",
  OwnableUnauthorizedAccount: () => "Chỉ owner của hợp đồng mới được thực hiện thao tác này.",
  UnauthorizedMinter: () => "Chỉ CrowdOpsPlatform mới được mint token/NFT.",
  ZeroAddress: () => "Địa chỉ không được là 0x0.",
  ZeroAmount: () => "Số lượng phải lớn hơn 0.",
  ERC20InsufficientBalance: () => "Không đủ $CROPS để chuyển.",
  ERC20InvalidReceiver: () => "Địa chỉ nhận token không hợp lệ.",
};

/** Finds ABI-encoded revert data anywhere in a (possibly nested) wallet / ethers error. */
function findRevertData(value: unknown, depth = 0): string[] {
  if (depth > 6 || value == null) return [];
  if (typeof value === "string") return /^0x[0-9a-fA-F]{8}/.test(value) ? [value] : [];
  if (typeof value !== "object") return [];
  return Object.values(value as Record<string, unknown>).flatMap((v) => findRevertData(v, depth + 1));
}

export function decodeContractError(err: unknown): { name: string; args: Result } | null {
  const e = err as { revert?: { name: string; args: Result } };
  if (e?.revert?.name) return e.revert;
  for (const data of findRevertData(err)) {
    for (const iface of ERROR_INTERFACES) {
      try {
        const parsed = iface.parseError(data);
        if (parsed) return { name: parsed.name, args: parsed.args };
      } catch {
        /* not this contract's error */
      }
    }
  }
  return null;
}

export function parseWeb3Error(err: unknown): string {
  if (!err || typeof err !== "object") return "Giao dịch thất bại.";
  const e = err as { reason?: string; shortMessage?: string; message?: string; code?: string | number };
  if (e.code === "ACTION_REJECTED" || e.code === 4001) {
    return "Bạn đã từ chối ký giao dịch trên MetaMask.";
  }
  const decoded = decodeContractError(err);
  if (decoded) {
    const explain = CONTRACT_ERRORS[decoded.name];
    return `⛔ Smart contract từ chối: ${explain ? explain(decoded.args) : decoded.name} (${decoded.name})`;
  }
  if (e.code === "INSUFFICIENT_FUNDS") return "Ví không đủ ETH để trả số tiền và phí gas.";
  return e.reason || e.shortMessage || e.message || "Giao dịch thất bại.";
}

