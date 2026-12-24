import { describe, expect, it } from 'vitest';
import { parseSpaceAddress, signRequest } from '../../src/backup/spaces';

describe('parseSpaceAddress', () => {
  it('takes the address as the control panel shows it', () => {
    const host = 'my-space.nyc3.digitaloceanspaces.com';
    expect(parseSpaceAddress(host)).toBe(host);
    expect(parseSpaceAddress(` https://${host}/ `)).toBe(host);
    expect(parseSpaceAddress('https://My-Space.nyc3.cdn.digitaloceanspaces.com')).toBe(host);
  });

  it('refuses anything else', () => {
    for (const s of [
      '',
      'my-space',
      'nyc3.digitaloceanspaces.com',
      'http://my-space.nyc3.digitaloceanspaces.com',
      'my-space.nyc3.digitaloceanspaces.com.example.com',
      'https://example.com/my-space.nyc3.digitaloceanspaces.com',
    ]) {
      expect(parseSpaceAddress(s), s).toBeNull();
    }
  });
});

describe('signRequest', () => {
  // The worked examples in Amazon's Signature Version 4 documentation, with its example key.
  const account = {
    host: 'examplebucket.s3.amazonaws.com',
    keyId: 'AKIAIOSFODNN7EXAMPLE',
    secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  };
  const at = new Date('2013-05-24T00:00:00Z');
  const signature = async (query: Record<string, string>) => {
    const { headers } = await signRequest(
      account,
      'us-east-1',
      { method: 'GET', key: '', query },
      at,
    );
    return /Signature=(\w+)$/.exec(headers.Authorization ?? '')?.[1];
  };

  it("matches Amazon's published signatures", async () => {
    expect(await signature({ lifecycle: '' })).toBe(
      'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543',
    );
    expect(await signature({ prefix: 'J', 'max-keys': '2' })).toBe(
      '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7',
    );
  });

  it('builds the URL and never includes the secret', async () => {
    const signed = await signRequest(
      account,
      'nyc3',
      { method: 'GET', key: '', query: { prefix: 'weights/', 'list-type': '2' } },
      at,
    );
    expect(signed.url).toBe(
      'https://examplebucket.s3.amazonaws.com/?list-type=2&prefix=weights%2F',
    );
    expect(JSON.stringify(signed)).not.toContain(account.secret);
  });
});
