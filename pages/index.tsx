// pages/index.tsx
import { useState } from "react";

export default function Home() {
  const [label, setLabel] = useState("");
  const [receiver, setReceiver] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [digest, setDigest] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Try to connect to in-browser Sui wallet (if present)
  async function connectWallet() {
    try {
      // Many Sui wallets inject `window.sui` with `requestPermissions` or connect flows.
      // This is a minimal attempt — if wallet not available, user can paste address.
      // NOTE: wallet UIs differ — for production use a wallet-adapter library.
      // Here we attempt a common `sui_getAccounts` RPC or `requestPermissions`.
      // If wallet supports `sui.getAccounts` (some) or `requestPermissions` (others)
      // we try both.
      // Fallback: ask user to paste.
      // ----- Minimal approach -----
      // @ts-ignore
      if (typeof window !== "undefined" && (window as any).sui) {
        try {
          // some wallets implement getAccounts:
          // @ts-ignore
          const accounts = await (window as any).sui.request?.({ method: "sui_getAccounts" });
          if (accounts && accounts.length) {
            setReceiver(accounts[0]);
            setStatus("Connected (read address from wallet)");
            return;
          }
        } catch (e) {
          // ignore
        }
        try {
          // another common API is requestPermissions
          // @ts-ignore
          const perm = await (window as any).sui.request?.({ method: "sui_requestAccounts" });
          if (perm && perm.length) {
            setReceiver(perm[0]);
            setStatus("Connected (requested accounts)");
            return;
          }
        } catch (e) {
          // ignore
        }
      }
      setStatus("No injected Sui wallet detected — paste your address.");
    } catch (err) {
      setStatus("Wallet connect failed — paste your address.");
    }
  }

  async function handleMint() {
    setStatus(null);
    setDigest(null);

    const CLEAN_LABEL = label.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!CLEAN_LABEL) {
      setStatus("Invalid label");
      return;
    }
    if (!receiver) {
      setStatus("Please connect your wallet or paste your address");
      return;
    }

    setLoading(true);
    setStatus("Sending mint request...");
    try {
      const res = await fetch("/api/mint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: CLEAN_LABEL, receiver }),
      });
      const data = await res.json();
      if (data?.success) {
        setDigest(data.digest);
        setStatus(`Minted ${data.name}`);
      } else {
        setStatus("Error: " + (data?.error || "unknown"));
      }
    } catch (e) {
      setStatus("Network error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ fontFamily: "Inter, system-ui, sans-serif", maxWidth: 720, margin: "4rem auto", padding: "1rem" }}>
      <h1>Mint a subdomain under p2pads.sui</h1>
      <p>Enter a subdomain label (letters, numbers, hyphen). Example: <code>alice</code> → <code>alice.p2pads.sui</code></p>

      <div style={{ marginTop: 20 }}>
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="subdomain label (e.g. alice)"
          style={{ width: "100%", padding: 12, fontSize: 16, boxSizing: "border-box" }}
        />
      </div>

      <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
        <input
          value={receiver}
          onChange={(e) => setReceiver(e.target.value)}
          placeholder="Your Sui address (or click Connect Wallet)"
          style={{ flex: 1, padding: 12, fontSize: 14 }}
        />
        <button onClick={connectWallet} style={{ padding: "12px 16px" }}>
          Connect Wallet
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        <button onClick={handleMint} disabled={loading} style={{ padding: "12px 18px", fontSize: 16 }}>
          {loading ? "Minting..." : "Mint Subdomain"}
        </button>
      </div>

      {status && <p style={{ marginTop: 12 }}>{status}</p>}
      {digest && (
        <p>
          TX digest: <code>{digest}</code><br />
          View: <a href={`https://explorer.sui.io/transaction/${digest}?network=${process.env.NEXT_PUBLIC_NETWORK ?? "mainnet"}`} target="_blank" rel="noreferrer">Sui Explorer</a>
        </p>
      )}
    </main>
  );
}

