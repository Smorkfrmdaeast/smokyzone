import { randomUUID } from 'node:crypto';

const OWNER_EMAILS = new Set(['ifeanyinuels32@gmail.com', 'nuelsbussiness@gmail.com']);
const MAX_BODY_BYTES = 16_384;

function reply(res, status, payload) {
  res.status(status).json(payload);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return reply(res, 405, { ok: false, error: 'Method not allowed.' });
  const origin = req.headers.origin || '';
  if (origin === 'https://smokyzone.vercel.app' || origin.endsWith('.vercel.app')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();

  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return reply(res, 401, { ok: false, error: 'Firebase owner token is required.' });

  const supabaseUrl = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    return reply(res, 503, { ok: false, error: 'Supabase preview environment variables are missing.' });
  }

  let claims;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Malformed token.');
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (claims.aud !== 'solid-rush-vn2tx' ||
        claims.iss !== 'https://securetoken.google.com/solid-rush-vn2tx' ||
        typeof claims.sub !== 'string' ||
        typeof claims.exp !== 'number' || claims.exp <= now ||
        claims.email_verified !== true ||
        typeof claims.email !== 'string' ||
        !OWNER_EMAILS.has(claims.email.trim().toLowerCase())) {
      throw new Error('Not an approved, verified Smoky Zone owner.');
    }
  } catch (error) {
    return reply(res, 401, { ok: false, error: error instanceof Error ? error.message : 'Owner token check failed.' });
  }

  const headers = {
    apikey: publishableKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  const id = randomUUID();
  const mediaKey = `__smokyzone_health_${id}`;
  const objectPath = `health-check/${id}.txt`;
  let objectCreated = false;
  let rowCreated = false;
  let storagePlayback = 'not_run';
  let databaseRead = 'not_run';

  try {
    const upload = await fetch(`${supabaseUrl}/storage/v1/object/smokyzone-media/${objectPath}`, {
      method: 'POST',
      headers: { ...headers, 'x-upsert': 'false', 'cache-control': '0' },
      body: 'Smoky Zone Supabase health check',
    });
    if (!upload.ok) {
      const detail = await upload.text();
      throw new Error(`Supabase Storage test failed (${upload.status}): ${detail.slice(0, 500)}`);
    }
    objectCreated = true;

    const insert = await fetch(`${supabaseUrl}/rest/v1/media_assets`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify([{
        media_key: mediaKey,
        storage_path: objectPath,
        mime_type: 'text/plain',
        byte_size: 34,
        metadata: { health_check: true, owner_uid: claims.sub },
      }]),
    });
    if (!insert.ok) {
      const detail = await insert.text();
      throw new Error(`Supabase database/RLS test failed (${insert.status}): ${detail.slice(0, 500)}`);
    }
    rowCreated = true;

    const readRow = await fetch(`${supabaseUrl}/rest/v1/media_assets?media_key=eq.${encodeURIComponent(mediaKey)}&select=media_key`, {
      method: 'GET', headers,
    });
    if (!readRow.ok) throw new Error(`Supabase database read test failed (${readRow.status}): ${(await readRow.text()).slice(0, 400)}`);
    const readRows = await readRow.json();
    if (!Array.isArray(readRows) || readRows.length !== 1) throw new Error('Supabase database read did not return the test record.');
    databaseRead = 'passed';

    const playback = await fetch(`${supabaseUrl}/storage/v1/object/public/smokyzone-media/${objectPath}`);
    if (!playback.ok || await playback.text() !== 'Smoky Zone Supabase health check') {
      throw new Error(`Supabase public media playback test failed (${playback.status}).`);
    }
    storagePlayback = 'passed';

    return reply(res, 200, {
      ok: true,
      owner: claims.email.trim().toLowerCase(),
      checks: { firebaseToken: 'verified', supabaseDatabaseInsert: 'passed', supabaseDatabaseRead: databaseRead, supabaseStorageUpload: 'passed', supabasePublicPlayback: storagePlayback },
      note: 'Temporary health-check records are being cleaned up.',
    });
  } catch (error) {
    return reply(res, 502, {
      ok: false,
      owner: claims.email.trim().toLowerCase(),
      checks: {
        firebaseToken: 'verified',
        supabaseStorageUpload: objectCreated ? 'passed' : 'failed_or_blocked',
        supabasePublicPlayback: storagePlayback,
        supabaseDatabaseInsert: rowCreated ? 'passed' : 'failed_or_blocked',
        supabaseDatabaseRead: databaseRead,
      },
      error: error instanceof Error ? error.message : 'Supabase health check failed.',
    });
  } finally {
    if (rowCreated) {
      await fetch(`${supabaseUrl}/rest/v1/media_assets?media_key=eq.${encodeURIComponent(mediaKey)}`, {
        method: 'DELETE', headers,
      }).catch(() => {});
    }
    if (objectCreated) {
      await fetch(`${supabaseUrl}/storage/v1/object/smokyzone-media`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ prefixes: [objectPath] }),
      }).catch(() => {});
    }
  }
}
