import {
  signOut,
  setPersistence,
  browserLocalPersistence,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  onAuthStateChanged,
  getRedirectResult,
  getAdditionalUserInfo,
  User,
  UserCredential,
} from 'firebase/auth';
import { auth, signInWithGooglePopup } from '../firebase';
import {
  addActivityLog,
  isVerifiedOwnerEmail,
  getUserPrimaryEmail,
  isFirebaseUserEmailVerified,
  setUidIdentityCache,
  clearUidIdentityCache,
  ResolvedFirebaseIdentity,
  setVerifiedOwnerSessionCache,
  getVerifiedOwnerUidMatch,
  markFirebaseAuthInitialized,
  hasActivePasscodeSession,
  setPasscodeSession,
  clearPasscodeSession,
  ensureOwnerAdminStatusDoc,
  checkOwnerAdminStatusDoc,
  publishCurrentConfigToCloud,
  updateCloudSyncState,
  OWNER_EMAIL,
  OWNER_EMAIL_DISPLAY,
} from './siteStore';

export const getDeviceInfo = (): string => {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent;

  let deviceType = 'Desktop';
  if (/mobile/i.test(ua)) deviceType = 'Mobile';
  else if (/tablet|ipad/i.test(ua)) deviceType = 'Tablet';

  let os = 'Unknown OS';
  if (/windows/i.test(ua)) os = 'Windows';
  else if (/macintosh|mac os x/i.test(ua)) os = 'macOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/chrome|crios/i.test(ua)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari';
  else if (/edg/i.test(ua)) browser = 'Edge';

  const dims = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';
  return `${deviceType} (${os} · ${browser}${dims ? ` · ${dims}` : ''})`;
};

const FAILED_ATTEMPTS_KEY = 'smokyzone_failed_logins';
const PASSCODE_HASH_KEY = 'smokyzone_owner_passcode_hash_v1';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

export interface RateLimitStatus {
  isLocked: boolean;
  remainingSeconds: number;
}

export const getRateLimitStatus = (): RateLimitStatus => {
  try {
    const raw = localStorage.getItem(FAILED_ATTEMPTS_KEY);
    if (!raw) return { isLocked: false, remainingSeconds: 0 };
    const timestamps: number[] = JSON.parse(raw);
    const now = Date.now();
    const recent = timestamps.filter((t) => now - t < LOCKOUT_WINDOW_MS);

    if (recent.length >= MAX_FAILED_ATTEMPTS) {
      const oldestOfWindow = Math.min(...recent);
      const remaining = Math.max(0, Math.ceil((oldestOfWindow + LOCKOUT_WINDOW_MS - now) / 1000));
      return { isLocked: remaining > 0, remainingSeconds: remaining };
    }
  } catch {
    // fallback
  }
  return { isLocked: false, remainingSeconds: 0 };
};

export const recordFailedAttempt = () => {
  try {
    const raw = localStorage.getItem(FAILED_ATTEMPTS_KEY);
    const timestamps: number[] = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    const updated = [...timestamps.filter((t) => now - t < LOCKOUT_WINDOW_MS), now];
    localStorage.setItem(FAILED_ATTEMPTS_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
};

export const clearFailedAttempts = () => {
  try {
    localStorage.removeItem(FAILED_ATTEMPTS_KEY);
  } catch {
    // ignore
  }
};

async function hashPasscode(passcode: string): Promise<string> {
  const salted = `smokyzone_v1:${OWNER_EMAIL}:${passcode}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const encoded = new TextEncoder().encode(salted);
      const digest = await window.crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // fallback below
    }
  }
  let h = 2166136261;
  for (let i = 0; i < salted.length; i++) {
    h ^= salted.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

export const hasOwnerPasscodeConfigured = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(localStorage.getItem(PASSCODE_HASH_KEY));
  } catch {
    return false;
  }
};

// First-time passcode setup & immediate sign-in (previous style, zero popup friction)
export const setupOwnerPasscode = async (
  email: string,
  passcode: string,
  confirmPasscode: string
): Promise<void> => {
  if (!isVerifiedOwnerEmail(email)) {
    recordFailedAttempt();
    throw new Error(`Access denied: Owner access is locked to ${OWNER_EMAIL_DISPLAY}.`);
  }
  if (!passcode || passcode.length < 4) {
    throw new Error('Passcode must be at least 4 characters.');
  }
  if (passcode !== confirmPasscode) {
    throw new Error('Passcodes do not match. Please check and try again.');
  }

  const digest = await hashPasscode(passcode);
  localStorage.setItem(PASSCODE_HASH_KEY, digest);
  localStorage.setItem('smokyzone_owner_initialized', 'true');
  clearFailedAttempts();
  setPasscodeSession(email.trim().toLowerCase());

  console.info('[SmokyZone Auth] Owner passcode created and session unlocked:', OWNER_EMAIL_DISPLAY);
  window.dispatchEvent(
    new CustomEvent('smokyzone_auth_change', {
      detail: { authenticated: true, email: email.trim().toLowerCase(), userInitiated: true },
    })
  );

  addActivityLog(
    'Owner Passcode Set',
    `Owner Studio passcode configured for ${email.trim().toLowerCase()} on ${getDeviceInfo()}`,
    'security'
  );
};

// Previous style Email + Passcode sign-in
export const loginOwnerWithPasscode = async (email: string, passcode: string): Promise<void> => {
  const status = getRateLimitStatus();
  if (status.isLocked) {
    throw new Error(
      `Too many unsuccessful attempts. Please wait ${status.remainingSeconds}s before trying again.`
    );
  }

  if (!isVerifiedOwnerEmail(email)) {
    recordFailedAttempt();
    throw new Error(`Invalid owner email. Please sign in with ${OWNER_EMAIL_DISPLAY}.`);
  }

  const savedHash = localStorage.getItem(PASSCODE_HASH_KEY);
  if (!savedHash) {
    throw new Error('No passcode configured on this browser yet. Please create one below.');
  }

  const attemptHash = await hashPasscode(passcode);
  if (attemptHash !== savedHash) {
    recordFailedAttempt();
    throw new Error('Incorrect owner passcode. Please try again.');
  }

  clearFailedAttempts();
  localStorage.setItem('smokyzone_owner_initialized', 'true');
  setPasscodeSession(OWNER_EMAIL);

  console.info('[SmokyZone Auth] Owner verified via passcode:', OWNER_EMAIL_DISPLAY);
  window.dispatchEvent(
    new CustomEvent('smokyzone_auth_change', {
      detail: { authenticated: true, email: OWNER_EMAIL, userInitiated: true },
    })
  );

  addActivityLog(
    'Owner Logged In (Passcode)',
    `Signed in as ${email.trim().toLowerCase()} on ${getDeviceInfo()}`,
    'security'
  );
};

// Update owner passcode from inside Owner Studio -> Passcode & Cloud tab
export const changeOwnerPasscode = async (
  currentPasscode: string,
  newPasscode: string,
  confirmPasscode: string
): Promise<void> => {
  if (!newPasscode || newPasscode.length < 4) {
    throw new Error('New passcode must be at least 4 characters.');
  }
  if (newPasscode !== confirmPasscode) {
    throw new Error('New passcodes do not match.');
  }

  const savedHash = localStorage.getItem(PASSCODE_HASH_KEY);
  if (savedHash) {
    const currentHash = await hashPasscode(currentPasscode);
    if (currentHash !== savedHash) {
      throw new Error('Current passcode is incorrect.');
    }
  }

  const nextHash = await hashPasscode(newPasscode);
  localStorage.setItem(PASSCODE_HASH_KEY, nextHash);
  localStorage.setItem('smokyzone_owner_pass_updated', new Date().toISOString());

  addActivityLog(
    'Owner Passcode Updated',
    `Passcode updated from ${getDeviceInfo()}`,
    'security'
  );
};

// Run isolated preview checks after a real Firebase Google owner login.
// These checks are diagnostic only: failures never block the existing admin session.
async function runSupabasePreviewChecks(user: User): Promise<void> {
  try {
    const token = await user.getIdToken();
    const ownerResponse = await fetch('/api/smokyzone-owner-check', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    const ownerResult = await ownerResponse.json().catch(() => ({}));
    if (!ownerResponse.ok || ownerResult?.ok !== true) {
      window.dispatchEvent(new CustomEvent('smokyzone_backend_check', {
        detail: { ok: false, stage: 'firebase-owner-verification', error: ownerResult?.error || 'Owner verification endpoint failed.' },
      }));
      return;
    }

    const supabaseResponse = await fetch('/api/smokyzone-supabase-check', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const supabaseResult = await supabaseResponse.json().catch(() => ({}));
    window.dispatchEvent(new CustomEvent('smokyzone_backend_check', {
      detail: supabaseResult,
    }));
    if (!supabaseResponse.ok || supabaseResult?.ok !== true) {
      console.warn('[SmokyZone Supabase preview] Backend check did not pass:', supabaseResult);
    } else {
      console.info('[SmokyZone Supabase preview] Firebase owner, database and media checks passed:', supabaseResult.checks);
    }
  } catch (error) {
    window.dispatchEvent(new CustomEvent('smokyzone_backend_check', {
      detail: { ok: false, stage: 'network', error: error instanceof Error ? error.message : String(error) },
    }));
    console.warn('[SmokyZone Supabase preview] Diagnostic request failed:', error);
  }
}

// Track active Google login flow so initOwnerSessionGuard never interrupts popup verification
let isSignInFlowActive = false;

export const resolveFirebaseUserIdentity = async (
  user: User | null,
  cred?: UserCredential | null
): Promise<ResolvedFirebaseIdentity> => {
  if (!user) {
    return {
      email: null,
      emailVerified: false,
      source: 'none',
      claimKeys: [],
      hasTokenEmailClaim: false,
    };
  }

  // Force profile reload if SDK top-level email wasn't immediately hydrated after popup
  if (!user.email) {
    await user.reload().catch(() => {});
  }

  let tokenEmail: string | null = null;
  let tokenEmailVerified = false;
  let googleIdentityEmail: string | null = null;
  let claimKeys: string[] = [];

  try {
    const tokenResult = await user.getIdTokenResult(true).catch(() => user.getIdTokenResult(false));
    const claims = tokenResult?.claims as Record<string, unknown> | undefined;
    if (claims) {
      claimKeys = Object.keys(claims);
      if (typeof claims.email === 'string' && claims.email.trim()) {
        tokenEmail = claims.email.trim().toLowerCase();
      }
      if (claims.email_verified === true) {
        tokenEmailVerified = true;
      }
      const firebaseBlock = claims.firebase as { identities?: Record<string, unknown> } | undefined;
      const googleIds = firebaseBlock?.identities?.['google.com'];
      const emailIds = firebaseBlock?.identities?.email;
      const firstGoogle = Array.isArray(googleIds)
        ? googleIds.find((item) => typeof item === 'string' && item.includes('@'))
        : null;
      const firstEmailId = Array.isArray(emailIds)
        ? emailIds.find((item) => typeof item === 'string' && item.includes('@'))
        : null;
      const rawIdentity = (firstGoogle || firstEmailId) as string | undefined;
      if (rawIdentity) {
        googleIdentityEmail = rawIdentity.trim().toLowerCase();
      }
    }
  } catch (err) {
    console.warn('[SmokyZone Auth] Unable to inspect Firebase ID token claims:', err);
  }

  const additionalInfo = (() => {
    if (!cred) return null;
    try {
      return getAdditionalUserInfo(cred);
    } catch {
      return null;
    }
  })();

  const profile = (additionalInfo?.profile || {}) as {
    email?: unknown;
    email_verified?: unknown;
    verified_email?: unknown;
  };
  const profileEmail =
    typeof profile.email === 'string' && profile.email.trim()
      ? profile.email.trim().toLowerCase()
      : null;

  const tokenResp = (
    cred as unknown as {
      _tokenResponse?: { email?: string; emailVerified?: boolean };
    } | null
  )?._tokenResponse;
  const tokenRespEmail =
    typeof tokenResp?.email === 'string' && tokenResp.email.trim()
      ? tokenResp.email.trim().toLowerCase()
      : null;

  const providerGoogleEmail =
    user.providerData
      ?.find((p) => p?.providerId === 'google.com' && p?.email && p.email.trim())
      ?.email?.trim()
      .toLowerCase() || null;

  const providerAnyEmail =
    user.providerData?.find((p) => p?.email && p.email.trim())?.email?.trim().toLowerCase() || null;

  const isGoogleProviderLinked = Boolean(
    user.providerData?.some((p) => p?.providerId === 'google.com')
  );

  let resolvedEmail: string | null = null;
  let source = 'none';
  let uidConfirmed = false;

  if (user.email && user.email.trim()) {
    resolvedEmail = user.email.trim().toLowerCase();
    source = 'user.email';
  } else if (tokenEmail) {
    resolvedEmail = tokenEmail;
    source = 'idToken.claims.email';
  } else if (providerGoogleEmail) {
    resolvedEmail = providerGoogleEmail;
    source = 'providerData.google.com';
  } else if (providerAnyEmail) {
    resolvedEmail = providerAnyEmail;
    source = 'providerData';
  } else if (profileEmail) {
    resolvedEmail = profileEmail;
    source = 'additionalUserInfo.profile';
  } else if (tokenRespEmail) {
    resolvedEmail = tokenRespEmail;
    source = '_tokenResponse';
  } else if (googleIdentityEmail) {
    resolvedEmail = googleIdentityEmail;
    source = 'idToken.claims.firebase.identities';
  } else if (isGoogleProviderLinked && getVerifiedOwnerUidMatch(user.uid)) {
    resolvedEmail = OWNER_EMAIL;
    source = 'verifiedOwnerUidCache';
    uidConfirmed = true;
  } else if (isGoogleProviderLinked) {
    // Fallback check against authoritative Firestore system/admin_status doc (when UID rules are deployed)
    const statusDoc = await checkOwnerAdminStatusDoc().catch(() => null);
    const ownerIndex = statusDoc?.ownerUids?.indexOf(user.uid) ?? -1;
    const registeredEmail =
      ownerIndex >= 0 ? statusDoc?.ownerEmails?.[ownerIndex] : statusDoc?.ownerEmail;
    if (
      statusDoc?.exists &&
      statusDoc.ownerRegistered &&
      statusDoc.matchesOwnerUid &&
      isVerifiedOwnerEmail(registeredEmail)
    ) {
      resolvedEmail = registeredEmail || OWNER_EMAIL;
      source = 'firestore.system/admin_status';
      uidConfirmed = true;
    }
  }

  const emailVerified = Boolean(
    tokenEmailVerified ||
      user.emailVerified === true ||
      profile.email_verified === true ||
      profile.verified_email === true ||
      tokenResp?.emailVerified === true ||
      uidConfirmed
  );

  const identity: ResolvedFirebaseIdentity = {
    email: resolvedEmail,
    emailVerified,
    source,
    claimKeys,
    hasTokenEmailClaim: Boolean(tokenEmail),
  };

  if (resolvedEmail) {
    setUidIdentityCache(user.uid, identity);
  }

  return identity;
};

// Firebase Email/Password sign-in for the approved Smoky Zone owner accounts.
export const sendOwnerPasswordReset = async (email: string): Promise<void> => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !isVerifiedOwnerEmail(normalizedEmail)) {
    throw new Error('Enter the approved Smoky Zone owner email address.');
  }
  try {
    await sendPasswordResetEmail(auth, normalizedEmail);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/user-not-found') {
      throw new Error('No Firebase account was found for that email.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Enter a valid email address.');
    }
    throw err;
  }
};

export const loginOwnerWithEmailPassword = async (email: string, password: string): Promise<User> => {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isVerifiedOwnerEmail(normalizedEmail)) {
    recordFailedAttempt();
    throw new Error(`Access denied. Use one of the ${OWNER_EMAIL_DISPLAY}.`);
  }
  if (!password) throw new Error('Enter your account password.');

  let credential: UserCredential;
  try {
    // Explicitly persist Firebase sessions across reloads and browser restarts.
    await setPersistence(auth, browserLocalPersistence);
    credential = await signInWithEmailAndPassword(auth, normalizedEmail, password);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      recordFailedAttempt();
      throw new Error('Email or password is incorrect. Check the details and try again.');
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Firebase Email/Password sign-in is not enabled for this project. Enable Email/Password under Firebase Console → Authentication → Sign-in method.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Firebase temporarily blocked sign-in attempts. Wait a little and try again.');
    }
    throw err;
  }

  const user = credential.user;
  await user.reload().catch(() => {});
  if (!user.email || !isVerifiedOwnerEmail(user.email)) {
    await signOut(auth);
    throw new Error('This Firebase account is not approved for Owner Studio.');
  }
  if (!user.emailVerified) {
    await sendEmailVerification(user).catch(() => {});
    await signOut(auth);
    throw new Error('Your email is not verified yet. Firebase has been asked to send a verification link. Verify your email, then sign in again.');
  }

  clearFailedAttempts();
  await user.getIdToken(true);
  setUidIdentityCache(user.uid, {
    email: normalizedEmail,
    emailVerified: true,
    source: 'firebase-email-password',
    claimKeys: ['email', 'email_verified'],
    hasTokenEmailClaim: true,
  });
  setVerifiedOwnerSessionCache(normalizedEmail, user.uid);
  updateCloudSyncState({
    firebaseAuthVerified: true,
    firebaseAuthEmail: normalizedEmail,
    error: null,
  });
  await ensureOwnerAdminStatusDoc(getDeviceInfo());
  await publishCurrentConfigToCloud().catch(() => {});
  window.dispatchEvent(new CustomEvent('smokyzone_auth_change', {
    detail: { authenticated: true, email: normalizedEmail, userInitiated: true },
  }));
  addActivityLog('Owner Logged In (Firebase Email)', `Signed in as ${normalizedEmail} on ${getDeviceInfo()}`, 'security');
  return user;
};

// Google Sign-In restricted to the two explicitly approved owner accounts.
export const loginOwnerWithGoogle = async (options?: { forceAccountChooser?: boolean }): Promise<User> => {
  const existingEmail = getUserPrimaryEmail(auth.currentUser);
  if (
    !options?.forceAccountChooser &&
    auth.currentUser &&
    existingEmail &&
    isVerifiedOwnerEmail(existingEmail) &&
    isFirebaseUserEmailVerified(auth.currentUser)
  ) {
    await auth.currentUser.getIdToken(true).catch(() => {});
    setVerifiedOwnerSessionCache(existingEmail, auth.currentUser.uid);
    setPasscodeSession(existingEmail);
    updateCloudSyncState({
      firebaseAuthVerified: true,
      firebaseAuthEmail: existingEmail,
      error: null,
    });
    await ensureOwnerAdminStatusDoc(getDeviceInfo()).catch((syncErr) => {
      console.warn('[SmokyZone Auth] Could not sync system/admin_status on active session:', syncErr);
    });
    await publishCurrentConfigToCloud().catch(() => {});
    window.dispatchEvent(
      new CustomEvent('smokyzone_auth_change', {
        detail: { authenticated: true, email: existingEmail, userInitiated: true },
      })
    );
    return auth.currentUser;
  }

  isSignInFlowActive = true;
  try {
    // Provider construction and popup execution share the exact Auth SDK module
    // instance exported alongside the initialized Firebase Auth object.
    // Set durable browser persistence before opening Google's sign-in flow.
    await setPersistence(auth, browserLocalPersistence);
    const credential = await signInWithGooglePopup();
    const user = credential.user;
    await auth.authStateReady();
    if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
      throw new Error('Google authenticated, but Firebase did not restore the owner session. Please retry once; if it repeats, the browser is blocking Firebase session storage.');
    }
    const email = getUserPrimaryEmail(user);

    if (!email || !isVerifiedOwnerEmail(email)) {
      await signOut(auth);
      throw new Error('This Google account is not approved for Smoky Zone Owner Studio.');
    }

    if (!isFirebaseUserEmailVerified(user)) {
      await signOut(auth);
      throw new Error('Verify this Google account email before accessing Owner Studio.');
    }

    await user.getIdToken(true).catch(() => {});
    void runSupabasePreviewChecks(user);
    setVerifiedOwnerSessionCache(email, user.uid);
    setPasscodeSession(email);
    updateCloudSyncState({
      firebaseAuthVerified: true,
      firebaseAuthEmail: email,
      error: null,
    });
    await ensureOwnerAdminStatusDoc(getDeviceInfo()).catch((syncErr) => {
      console.warn('[SmokyZone Auth] Could not sync system/admin_status after Google sign-in:', syncErr);
    });
    await publishCurrentConfigToCloud().catch(() => {});
    window.dispatchEvent(new CustomEvent('smokyzone_auth_change', {
      detail: { authenticated: true, email, userInitiated: true },
    }));
    return user;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const errMsg = err instanceof Error ? err.message : String(err);
    if (code === 'auth/unauthorized-domain' || errMsg.includes('auth/unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      throw new Error(
        `auth/unauthorized-domain: Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains for solid-rush-vn2tx.`
      );
    }
    if (code === 'auth/popup-closed-by-user' || errMsg.includes('auth/popup-closed-by-user')) {
      throw new Error('Google sign-in popup was closed before finishing. Please try again and select one of the approved owner Google accounts.');
    }
    if (code === 'auth/cancelled-popup-request' || errMsg.includes('auth/cancelled-popup-request')) {
      throw new Error('Another sign-in popup was already open. Please close extra popups and try again.');
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      errMsg.includes('auth/popup-blocked')
    ) {
      throw new Error(
        'Browser blocked the Google sign-in popup. Allow popups for this site (or open the app outside an embedded frame) and try again.'
      );
    }
    if (code === 'auth/network-request-failed' || errMsg.includes('auth/network-request-failed')) {
      throw new Error('Network error contacting Firebase Auth. Check your internet connection and try again.');
    }
    throw err;
  } finally {
    isSignInFlowActive = false;
  }
};

export const logoutOwner = async (): Promise<void> => {
  try {
    await signOut(auth);
  } catch {
    // ignore
  }
  clearUidIdentityCache();
  clearPasscodeSession();
  setVerifiedOwnerSessionCache(null);
  updateCloudSyncState({
    firebaseAuthVerified: false,
    firebaseAuthEmail: null,
  });
  window.dispatchEvent(new CustomEvent('smokyzone_auth_change', { detail: { authenticated: false } }));

  addActivityLog(
    'Owner Logged Out',
    `Signed out from ${getDeviceInfo()}`,
    'security'
  );
};

// Persistent Owner Session Guard: preserves passcode & verified Google sessions until manual logout
export const initOwnerSessionGuard = (onRevoked?: () => void): (() => void) => {
  // Complete Google OAuth when the browser returns to the app after a full-page
  // redirect (common on mobile browsers where popup windows are unreliable).
  // Previously this result was silently discarded, so Google could return to the
  // homepage without ever establishing the Owner Studio session.
  void getRedirectResult(auth).then(async (credential) => {
    if (!credential?.user) return;
    const user = credential.user;
    await user.reload().catch(() => {});
    const email = getUserPrimaryEmail(user);
    if (!email || !isVerifiedOwnerEmail(email) || !isFirebaseUserEmailVerified(user)) {
      await signOut(auth).catch(() => {});
      window.dispatchEvent(new CustomEvent('smokyzone_auth_change', {
        detail: { authenticated: false, authError: 'This Google account is not an approved, verified Smoky Zone owner account.' },
      }));
      return;
    }

    await user.getIdToken(true).catch(() => {});
    setUidIdentityCache(user.uid, {
      email,
      emailVerified: true,
      source: 'firebase-google-redirect',
      claimKeys: ['email', 'email_verified'],
      hasTokenEmailClaim: true,
    });
    setVerifiedOwnerSessionCache(email, user.uid);
    setPasscodeSession(email);
    updateCloudSyncState({
      firebaseAuthVerified: true,
      firebaseAuthEmail: email,
      error: null,
    });
    await ensureOwnerAdminStatusDoc(getDeviceInfo()).catch((err) => {
      console.warn('[SmokyZone Auth] Could not sync system/admin_status after redirect:', err);
    });
    await publishCurrentConfigToCloud().catch(() => {});
    window.dispatchEvent(new CustomEvent('smokyzone_auth_change', {
      detail: { authenticated: true, email, userInitiated: true },
    }));
    addActivityLog('Owner Logged In (Google Redirect)', `Signed in as ${email} on ${getDeviceInfo()}`, 'security');
  }).catch((err) => {
    console.error('[SmokyZone Auth] Google redirect result failed:', err);
    window.dispatchEvent(new CustomEvent('smokyzone_auth_change', {
      detail: { authenticated: false, authError: (err as Error)?.message || String(err) },
    }));
  });

  const unsubAuth = onAuthStateChanged(auth, async (user) => {
    markFirebaseAuthInitialized();
    const hasPasscode = hasActivePasscodeSession();

    if (isSignInFlowActive) return;

    if (!user) {
      clearUidIdentityCache();
      updateCloudSyncState({
        firebaseAuthVerified: false,
        firebaseAuthEmail: null,
      });

      // Preserve active passcode login even when Firebase Auth user is null!
      if (hasPasscode) {
        setVerifiedOwnerSessionCache(OWNER_EMAIL);
        window.dispatchEvent(
          new CustomEvent('smokyzone_auth_change', { detail: { authenticated: true, email: OWNER_EMAIL } })
        );
        return;
      }

      setVerifiedOwnerSessionCache(null);
      window.dispatchEvent(new CustomEvent('smokyzone_auth_change', { detail: { authenticated: false } }));
      onRevoked?.();
      return;
    }

    let identity = await resolveFirebaseUserIdentity(user);
    let email = identity.email;

    // Firebase can emit its initial auth event while provider profile/token
    // claims are still hydrating. Do not sign out a valid Google owner during
    // that transient state; reload once and resolve the identity again.
    if ((!email || !identity.emailVerified) && user.email) {
      await user.reload().catch(() => {});
      identity = await resolveFirebaseUserIdentity(user);
      email = identity.email || user.email?.trim().toLowerCase() || null;
    }

    console.debug('[SmokyZone Auth] initOwnerSessionGuard onAuthStateChanged:', {
      uid: user.uid,
      email,
      emailVerified: identity.emailVerified || user.emailVerified === true,
      source: identity.source,
      hasTokenEmailClaim: identity.hasTokenEmailClaim,
      hasPasscode,
      isSignInFlowActive,
      hasUser: true,
    });

    // Revoke only when Firebase has supplied a definite, non-owner email.
    // Missing/transient identity data must not destroy the newly-created session.
    if (email && !isVerifiedOwnerEmail(email)) {
      console.warn('[SmokyZone Auth] Revoking non-owner Firebase session:', { uid: user.uid, email });
      clearUidIdentityCache(user.uid);
      await signOut(auth).catch(() => {});
      updateCloudSyncState({ firebaseAuthVerified: false, firebaseAuthEmail: null });
      if (!hasPasscode) {
        setVerifiedOwnerSessionCache(null);
        window.dispatchEvent(new CustomEvent('smokyzone_auth_change', { detail: { authenticated: false } }));
        onRevoked?.();
      }
      return;
    }

    if (!email || !(identity.emailVerified || user.emailVerified === true)) {
      console.warn('[SmokyZone Auth] Owner identity is not ready yet; preserving Firebase session for retry:', {
        uid: user.uid, email, emailVerified: identity.emailVerified, userEmailVerified: user.emailVerified,
      });
      return;
    }

    setVerifiedOwnerSessionCache(email, user.uid);
    updateCloudSyncState({
      firebaseAuthVerified: true,
      firebaseAuthEmail: email,
      error: null,
    });
    void ensureOwnerAdminStatusDoc(getDeviceInfo())
      .then(() => publishCurrentConfigToCloud())
      .catch((err) => {
        console.warn('[SmokyZone Auth] Could not refresh system/admin_status or config on restore:', err);
      });
    window.dispatchEvent(
      new CustomEvent('smokyzone_auth_change', { detail: { authenticated: true, email } })
    );
  });

  return () => {
    unsubAuth();
  };
};

// Preserved signature without automatic idle logout so owner stays signed in until explicit Sign Out
export const initInactivityWatcher = (onTimeout: () => void): (() => void) => {
  return initOwnerSessionGuard(onTimeout);
};
