import { createHash, randomBytes } from "node:crypto";
import type { ApiKeyCrypto } from "../application/api-key-crypto.port.js";

export class NodeApiKeyCrypto implements ApiKeyCrypto {
    public hash(rawKey: string): string {
        // Matches prisma/seed.ts: SHA-256, lowercase hexadecimal.
        return createHash("sha256").update(rawKey, "utf8").digest("hex");
    }
    public generate(): string {
        // 256 bits of entropy. Prefix is for recognition, not security.
        return `jf_${randomBytes(32).toString("base64url")}`;
    }
}
