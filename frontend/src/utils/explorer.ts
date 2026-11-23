/** Block explorer helpers. Local Hardhat (31337) has no public explorer. */
const EXPLORERS: Record<number, string> = {
  11155111: "https://sepolia.etherscan.io",
  1: "https://etherscan.io",
};

export const SEPOLIA_CHAIN_ID = 11155111;

export function explorerBase(chainId: number): string | null {
  return EXPLORERS[chainId] ?? null;
}

export function txUrl(chainId: number, hash: string): string | null {
  const base = explorerBase(chainId);
  return base ? `${base}/tx/${hash}` : null;
}

export function addressUrl(chainId: number, address: string, verifiedCode = false): string | null {
  const base = explorerBase(chainId);
  return base ? `${base}/address/${address}${verifiedCode ? "#code" : ""}` : null;
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** Ask MetaMask to switch to (or add) Sepolia. */
export async function switchToSepolia(): Promise<void> {
  if (!window.ethereum) throw new Error("Không tìm thấy MetaMask.");
  const chainIdHex = "0xaa36a7";
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
  } catch (err) {
    if ((err as { code?: number }).code !== 4902) throw err;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: chainIdHex,
          chainName: "Sepolia",
          nativeCurrency: { name: "Sepolia ETH", symbol: "SepoliaETH", decimals: 18 },
          rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
          blockExplorerUrls: ["https://sepolia.etherscan.io"],
        },
      ],
    });
  }
}
