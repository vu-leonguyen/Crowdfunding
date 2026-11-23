import { useEffect, useState } from "react";
import { Contract, formatEther, isAddress, parseEther, Signer } from "ethers";
import { ApiError, listExclusive, ProtectedItem, uploadFile } from "../utils/api";
import { parseWeb3Error } from "../utils/web3";
import { ProtectedFileViewer } from "./IpfsViewers";

/**
 * Token-gated exclusive content of a campaign. Files are AES-encrypted on IPFS; the backend only
 * decrypts them for the creator or for backers of this campaign who hold a Diamond Patron NFT.
 */
export function ExclusiveZone({
  campaignId,
  address,
  isCreator,
  isBacker,
  isDiamond,
  getSigner,
}: {
  campaignId: number;
  address: string;
  isCreator: boolean;
  isBacker: boolean;
  isDiamond: boolean;
  getSigner: () => Promise<Signer>;
}) {
  const [items, setItems] = useState<ProtectedItem[] | null>(null);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const eligible = isCreator || (isBacker && isDiamond);

  const refresh = async () => {
    try {
      setItems(await listExclusive(campaignId));
    } catch (err) {
      setItems([]);
      setMessage({ ok: false, text: (err as ApiError).message });
    }
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  const upload = async () => {
    if (!file) return setMessage({ ok: false, text: "Chọn file nội dung độc quyền trước." });
    setBusy(true);
    setMessage(null);
    try {
      await uploadFile(await getSigner(), "exclusive", file, campaignId, { title: title.trim() });
      setTitle("");
      setFile(null);
      setInputKey((k) => k + 1);
      setMessage({ ok: true, text: "Đã mã hóa & upload nội dung độc quyền lên IPFS." });
      await refresh();
    } catch (err) {
      setMessage({ ok: false, text: (err as ApiError).message || "Upload thất bại." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="exclusive-zone">
      <div className="row space-between">
        <strong>💎 Khu nội dung độc quyền (Diamond Patron)</strong>
        <span className={`pill ${eligible ? "diamond" : ""}`}>
          {isCreator ? "Creator" : eligible ? "🔓 Đủ điều kiện" : "🔒 Cần là backer + giữ NFT Diamond"}
        </span>
      </div>

      {isCreator && (
        <div className="row">
          <input placeholder="Tiêu đề (vd: Video hậu trường)" value={title} maxLength={80}
            onChange={(e) => setTitle(e.target.value)} />
          <label className="file-field" key={`excl-${inputKey}`}>
            <span>File độc quyền (PDF, ảnh, MP4/WEBM — mã hóa)</span>
            <input type="file" accept="application/pdf,image/*,video/mp4,video/webm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <button className="btn primary" type="button" disabled={busy} onClick={upload}>
            {busy ? "Đang mã hóa & upload..." : "Đăng nội dung độc quyền"}
          </button>
        </div>
      )}

      {message && <div className={`alert small ${message.ok ? "success" : "error"}`}>{message.text}</div>}
      {items === null && <p className="meta">Đang tải danh sách...</p>}
      {items?.length === 0 && <p className="meta">Chưa có nội dung độc quyền.</p>}
      {items?.map((item) => (
        <div key={item.cid} className="exclusive-item">
          <div className="meta">
            {item.title || "Nội dung độc quyền"} · {item.mime_type || "file"} · <code>{item.ipfs_uri}</code>
          </div>
          <ProtectedFileViewer key={`${address}-${item.cid}`} uri={item.ipfs_uri}
            label="Mở nội dung độc quyền" getSigner={getSigner} />
        </div>
      ))}
    </div>
  );
}

/**
 * $CROPS / $DIAMOND usage: mint (automatic on contribute), transfer, and verification of any wallet's tier.
 */
export function TokenPanel({
  crops,
  diamond,
  diamondThreshold,
  cropsBalance,
  isDiamond,
  getSigner,
  onChanged,
}: {
  crops: Contract;
  diamond: Contract;
  diamondThreshold: bigint;
  cropsBalance: string;
  isDiamond: boolean;
  getSigner: () => Promise<Signer>;
  onChanged: () => Promise<void>;
}) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("100");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [checkAddr, setCheckAddr] = useState("");
  const [checkResult, setCheckResult] = useState<string>("");

  const transfer = async () => {
    setMessage(null);
    if (!isAddress(to)) return setMessage({ ok: false, text: "Địa chỉ nhận không hợp lệ." });
    setBusy(true);
    try {
      const signed = crops.connect(await getSigner()) as Contract;
      const tx = await signed.transfer(to, parseEther(amount));
      setMessage({ ok: true, text: "Đang chờ xác nhận giao dịch transfer..." });
      await tx.wait();
      setMessage({ ok: true, text: `Đã chuyển ${amount} $CROPS. Tx: ${tx.hash}` });
      await onChanged();
    } catch (err) {
      setMessage({ ok: false, text: parseWeb3Error(err) });
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setCheckResult("");
    if (!isAddress(checkAddr)) return setCheckResult("Địa chỉ không hợp lệ.");
    try {
      const [bal, vip] = await Promise.all([crops.balanceOf(checkAddr), diamond.verifyDiamondPatron(checkAddr)]);
      setCheckResult(`${Number(formatEther(bal)).toLocaleString()} $CROPS · ${vip ? "💎 Diamond Patron" : "Standard"}`);
    } catch (err) {
      setCheckResult(parseWeb3Error(err));
    }
  };

  return (
    <>
      <h2>Token & Hạng thành viên</h2>
      <ul className="meta token-rules">
        <li><b>Cấp (mint):</b> mỗi 1 ETH đóng góp → tự động nhận 1,000 $CROPS (ERC-20).</li>
        <li>
          <b>NFT Diamond Patron (ERC-721):</b> tự động mint khi tổng đóng góp vào một chiến dịch ≥{" "}
          {formatEther(diamondThreshold)} ETH; mở khóa khu nội dung độc quyền.
        </li>
        <li><b>Xác thực:</b> kiểm tra số dư token / NFT của bất kỳ ví nào ngay trên chain.</li>
      </ul>
      <p className="meta">
        Ví của bạn: <b>{cropsBalance} $CROPS</b> · {isDiamond ? "💎 Diamond Patron" : "Standard"}
      </p>

      <div className="form">
        <strong>Chuyển $CROPS</strong>
        <input placeholder="Địa chỉ nhận 0x..." value={to} onChange={(e) => setTo(e.target.value.trim())} />
        <input type="number" min="0" step="1" placeholder="Số $CROPS" value={amount}
          onChange={(e) => setAmount(e.target.value)} />
        <button className="btn primary" type="button" disabled={busy} onClick={transfer}>
          {busy ? "Đang chuyển..." : "Chuyển token"}
        </button>
        {message && <div className={`alert small ${message.ok ? "success" : "error"}`}>{message.text}</div>}
      </div>

      <div className="form">
        <strong>Kiểm tra hạng của một ví</strong>
        <input placeholder="Địa chỉ ví 0x..." value={checkAddr} onChange={(e) => setCheckAddr(e.target.value.trim())} />
        <button className="btn" type="button" onClick={verify}>Kiểm tra on-chain</button>
        {checkResult && <div className="alert success small">{checkResult}</div>}
      </div>
    </>
  );
}
