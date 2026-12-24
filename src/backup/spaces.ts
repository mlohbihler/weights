/**
 * A minimal client for DigitalOcean Spaces (the S3 API): put, get and list objects, signed
 * in the browser with AWS Signature Version 4. The secret key signs requests and is never
 * sent.
 */

export interface SpacesAccount {
  /** The Space's own address: "my-space.nyc3.digitaloceanspaces.com". */
  host: string;
  keyId: string;
  secret: string;
}

/**
 * The host in a Space's address as pasted from the control panel: with or without https://
 * and a path, or the CDN form. Null if it isn't a Space's address.
 */
export function parseSpaceAddress(typed: string): string | null {
  const m =
    /^(?:https:\/\/)?([a-z0-9][a-z0-9-]{1,61}[a-z0-9])\.([a-z]{3}\d+)\.(?:cdn\.)?digitaloceanspaces\.com(?:\/.*)?$/i.exec(
      typed.trim(),
    );
  return m?.[1] && m[2] ? `${m[1]}.${m[2]}.digitaloceanspaces.com`.toLowerCase() : null;
}

const encoder = new TextEncoder();
const toHex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

async function hmac(key: BufferSource, text: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return crypto.subtle.sign('HMAC', k, encoder.encode(text));
}

/** Percent-encodes everything but unreserved characters, as signing requires. */
const encode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export interface SpacesRequest {
  method: 'GET' | 'PUT';
  /** The object's key; empty for the Space itself (listing). */
  key: string;
  query?: Record<string, string>;
  body?: string;
}

/** The URL and headers for a request, signed for `region` at `now`. */
export async function signRequest(
  account: SpacesAccount,
  region: string,
  { method, key, query = {}, body = '' }: SpacesRequest,
  now: Date,
): Promise<{ url: string; headers: Record<string, string> }> {
  const path = `/${key.split('/').map(encode).join('/')}`;
  const search = Object.entries(query)
    .map(([k, v]) => `${encode(k)}=${encode(v)}`)
    .sort()
    .join('&');
  const time = now.toISOString().replace(/[-:]|\.\d+/g, ''); // 20261224T180000Z
  const day = time.slice(0, 8);
  const bodyHash = await sha256(body);
  const signed = 'host;x-amz-content-sha256;x-amz-date';
  const canonical = [
    method,
    path,
    search,
    `host:${account.host}`,
    `x-amz-content-sha256:${bodyHash}`,
    `x-amz-date:${time}`,
    '',
    signed,
    bodyHash,
  ].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', time, scope, await sha256(canonical)].join('\n');
  let signingKey: BufferSource = encoder.encode(`AWS4${account.secret}`);
  for (const part of [day, region, 's3', 'aws4_request']) signingKey = await hmac(signingKey, part);
  const signature = toHex(await hmac(signingKey, toSign));
  return {
    url: `https://${account.host}${path}${search ? `?${search}` : ''}`,
    headers: {
      Authorization: `AWS4-HMAC-SHA256 Credential=${account.keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
      'x-amz-content-sha256': bodyHash,
      'x-amz-date': time,
    },
  };
}

/** What went wrong, for the user, from the error code Spaces answers with. */
function describeError(status: number, code: string | undefined): string {
  switch (code) {
    case 'InvalidAccessKeyId':
      return "Spaces doesn't know that access key.";
    case 'SignatureDoesNotMatch':
      return "The secret key doesn't match the access key.";
    case 'AccessDenied':
      return "That key isn't allowed to read and write this Space.";
    case 'NoSuchBucket':
      return "There's no Space at that address.";
    case 'RequestTimeTooSkewed':
      return "This device's clock is wrong, so Spaces refused the request.";
    default:
      return `Spaces answered with an error (${code ?? status}).`;
  }
}

const parseXml = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const textOf = (parent: Document | Element, tag: string) =>
  parent.getElementsByTagName(tag)[0]?.textContent ?? undefined;

const TIMEOUT_MS = 60_000;

/** Sends a request. Throws an Error with a message for the user if it fails. */
async function send(account: SpacesAccount, request: SpacesRequest): Promise<string> {
  const region = account.host.split('.')[1] ?? '';
  const { url, headers } = await signRequest(account, region, request, new Date());
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      method: request.method,
      headers:
        request.method === 'PUT' ? { ...headers, 'Content-Type': 'application/json' } : headers,
      ...(request.method === 'PUT' ? { body: request.body ?? '' } : {}),
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await response.text();
  } catch {
    // The browser doesn't say which: offline, no such Space, or CORS not set up.
    throw new Error(
      `Couldn't reach the Space. Check the connection, the address, and that its CORS settings allow ${location.origin}.`,
    );
  }
  if (!response.ok) throw new Error(describeError(response.status, textOf(parseXml(text), 'Code')));
  return text;
}

export async function putObject(account: SpacesAccount, key: string, body: string): Promise<void> {
  await send(account, { method: 'PUT', key, body });
}

export function getObject(account: SpacesAccount, key: string): Promise<string> {
  return send(account, { method: 'GET', key });
}

export interface SpacesObject {
  key: string;
  modified: Date;
}

/** Every object whose key starts with `prefix`, newest first. */
export async function listObjects(account: SpacesAccount, prefix: string): Promise<SpacesObject[]> {
  const found: SpacesObject[] = [];
  let token: string | undefined;
  do {
    const query: Record<string, string> = { 'list-type': '2', prefix };
    if (token) query['continuation-token'] = token;
    const page = parseXml(await send(account, { method: 'GET', key: '', query }));
    for (const item of page.getElementsByTagName('Contents')) {
      const key = textOf(item, 'Key');
      const modified = textOf(item, 'LastModified');
      if (key && modified) found.push({ key, modified: new Date(modified) });
    }
    token = textOf(page, 'IsTruncated') === 'true' ? textOf(page, 'NextContinuationToken') : '';
  } while (token);
  return found.sort((a, b) => b.modified.getTime() - a.modified.getTime());
}
