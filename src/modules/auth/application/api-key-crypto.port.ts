// The application depends on this abstraction rather than Node's crypto API.
export interface ApiKeyCrypto {
    hash(rawKey: string): string;
    generate(): string;
}
