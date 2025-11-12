// pages/api/mint.ts
import type { NextApiRequest, NextApiResponse } from "next";
import "dotenv/config";

import { SuiClient, getFullnodeUrl } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { decodeSuiPrivateKey } from "@mysten/sui/cryptography";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { SuinsClient, SuinsTransaction } from "@mysten/suins";

type Data =
  | { success: true; digest: string; name: string }
  | { success: false; error: string };

const {
  PRIVATE_KEY,
  NETWORK = "mainnet",
  PARENT_NAME,
  PARENT_NFT_OBJECT_ID,
  RATE_LIMIT_PER_MIN = "10",
} = process.env;

if (!PRIVATE_KEY || !PARENT_NAME || !PARENT_NFT_OBJECT_ID) {
  console.error("Missing env vars. Ensure PRIVATE_KEY, PARENT_NAME, PARENT_NFT_OBJECT_ID are set.");
}

// --- simple in-memory rate limiter (for POC only)
const rateLimitWindowMs = 60_000; // 1 minute
const maxPerWindow = Number(RATE_LIMIT_PER_MIN || 10);
const ipStore = new Map<string, { ts: number; count: number }>();

function checkRateLimit(ip: string) {
  const now = Date.now();
  const rec = ipStore.get(ip);
  if (!rec || now - rec.ts > rateLimitWindowMs) {
    ipStore.set(ip, { ts: now, count: 1 });
    return true;
  }
  if (rec.count >= maxPerWindow) return false;
  rec.count++;
  return true;
}

function getKeypairFromEnv(): Ed25519Keypair {
  const parsed = decodeSuiPrivateKey(PRIVATE_KEY!);
  return Ed25519Keypair.fromSecretKey(parsed.secretKey);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<Data>) {
  if (req.method !== "POST") return res.status(405).json({ success: false, error: "Method not allowed" });

  const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "unknown";
  if (!checkRateLimit(ip)) {
    return res.status(429).json({ success: false, error: "Rate limit exceeded" });
  }

  const { label, receiver } = req.body ?? {};
  if (!label || !receiver) return res.status(400).json({ success: false, error: "Missing label or receiver" });

  // sanitize label (leaf subdomain)
  const CLEAN_LABEL = String(label).trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!CLEAN_LABEL || CLEAN_LABEL.length > 63) {
    return res.status(400).json({ success: false, error: "Invalid label" });
  }

  const FULL_NAME = `${CLEAN_LABEL}.${PARENT_NAME}`;

  try {
    const keypair = getKeypairFromEnv();
    const client = new SuiClient({ url: getFullnodeUrl(NETWORK as "mainnet" | "testnet") });
    const suins = new SuinsClient({ client, network: NETWORK as any });

    // Pre-check: exists?
    const existing = await suins.getNameRecord(FULL_NAME);
    if (existing?.nftId) {
      return res.status(409).json({ success: false, error: "Name already exists" });
    }

    // parent record (for expiry)
    const parent = await suins.getNameRecord(PARENT_NAME);
    const expiryMs = parent?.expirationTimestampMs ? Number(parent.expirationTimestampMs) : undefined;
    if (!parent?.nftId) {
      return res.status(500).json({ success: false, error: "Parent record not found or not indexed yet" });
    }

    // Build tx
    const tx = new Transaction();
    const stx = new SuinsTransaction(suins, tx);

    const node = stx.createSubName({
      parentNft: PARENT_NFT_OBJECT_ID,
      name: FULL_NAME,
      expirationTimestampMs: expiryMs,
      allowChildCreation: false, // LEAF subdomain
      allowTimeExtension: false,
    });

    tx.transferObjects([node], receiver);

    // Sign & send
    const result = await client.signAndExecuteTransaction({
      signer: keypair,
      transaction: tx,
      options: { showEffects: true, showEvents: true },
    });

    return res.status(200).json({ success: true, digest: result.digest, name: FULL_NAME });
  } catch (err: any) {
    console.error("Mint error:", err);
    // If the underlying contract aborts (e.g. name already exists), translate nicely
    const message = err?.message || "Unknown error";
    return res.status(500).json({ success: false, error: message });
  }
}
