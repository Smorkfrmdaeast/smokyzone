import { createPublicKey, createVerify } from 'node:crypto';

const FIREBASE_PROJECT_ID = 'solid-rush-vn2tx';
const OWNER_EMAILS = new Set([
  'ifeanyinuels32@gmail.com',
  'nuelsbussiness@gmail.com',
]);
const CERT_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const ALLOWED_ORIGINS = new Set([
  'https://smokyzone.vercel.app',
  'https://smokyzone-3wix7dl85-smorkfrmdaeasts-projects.vercel.app',
  'https://smokyzone-git-supabase-migration-prep-smorkfrmdaeasts-projects.vercel.app',
]);

let certCache = { expiresAt: 0, certs: {} };

function send(res, status, body) {
  res.status(status).json(body);
}

async function getCertificates() {
  if (Date.now() < certCache.expiresAt && Object.keys(certCache.certs).length) {
    return certCache.certs;
  }
  const response = await fetch(CERT_URL, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('Firebase signing certificates are temporarily unavailable.');
  const certs = await response.json();
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/)?.[1] || 300);
  certCache = { certs, expiresAt: Date.now() + Math.min(maxAge, 3600) * 1000 };
  return certs;
}

function decodePart(value) {
  return JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
}

async function verifyFirebaseIdToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid Firebase ID token format.');
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Unsupported Firebase ID token signature.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== FIREBASE_PROJECT_ID ||
      claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      typeof claims.sub !== 'string' || !claims.sub ||
      typeof claims.exp !== 'number' || claims.exp <= now ||
      typeof claims.iat !== 'number' || claims.iat > now + 60 ||
      typeof claims.auth_time !== 'number' || claims.auth_time > now + 60) {
    throw new Error('Firebase ID token claims are invalid or expired.');
  }
  if (claims.email_verified !== true ||
      typeof claims.email !== 'string' ||
      !OWNER_EMAILS.has(claims.email.trim().toLowerCase())) {
    throw new Error('This Google account is not an approved, verified Smoky Zone owner.');
  }

  const certs = await getCertificates();
  const cert = certs[header.kid];
  if (!cert) throw new Error('Firebase signing key was not recognized.');
  const verifier = createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  if (!verifier.verify(createPublicKey(cert), Buffer.from(parts[2], 'base64url'))) {
    throw new Error('Firebase ID token signature is invalid.');
  }
  return {
    uid: claims.sub,
    email: claims.email.trim().toLowerCase(),
    emailVerified: true,
  };
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed.' });

  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return send(res, 401, { ok: false, error: 'Firebase sign-in token is required.' });

  try {
    const owner = await verifyFirebaseIdToken(token);
    return send(res, 200, { ok: true, owner });
  } catch (error) {
    return send(res, 401, {
      ok: false,
      error: error instanceof Error ? error.message : 'Owner verification failed.',
    });
  }
}
