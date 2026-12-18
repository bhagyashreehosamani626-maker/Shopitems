const CUSTOM_PUBLIC_URL_KEY = 'freshtrack_public_app_url';

export function getSavedPublicAppUrl(): string {
  try {
    return (localStorage.getItem(CUSTOM_PUBLIC_URL_KEY) || '').trim().replace(/\/$/, '');
  } catch {
    return '';
  }
}

export function savePublicAppUrl(url: string): string {
  const clean = url.trim().replace(/\/$/, '');
  try {
    if (clean) {
      localStorage.setItem(CUSTOM_PUBLIC_URL_KEY, clean);
    } else {
      localStorage.removeItem(CUSTOM_PUBLIC_URL_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return clean;
}

export function isLocalhostOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

export function isAiStudioPrivateDevOrigin(origin: string): boolean {
  return /^https:\/\/ais-dev-/i.test(origin);
}

export function resolveShareableBaseUrl(overrideUrl?: string): {
  baseUrl: string;
  derivedFromDevHost: boolean;
  isLocalOnly: boolean;
} {
  const explicit =
    (overrideUrl ?? getSavedPublicAppUrl()) ||
    (import.meta.env.VITE_PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (explicit) {
    return {
      baseUrl: explicit,
      derivedFromDevHost: false,
      isLocalOnly: isLocalhostOrigin(explicit)
    };
  }

  if (typeof window === 'undefined') {
    return { baseUrl: '', derivedFromDevHost: false, isLocalOnly: false };
  }

  const origin = window.location.origin.replace(/\/$/, '');
  if (isAiStudioPrivateDevOrigin(origin)) {
    return {
      baseUrl: origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-'),
      derivedFromDevHost: true,
      isLocalOnly: false
    };
  }

  return {
    baseUrl: origin,
    derivedFromDevHost: false,
    isLocalOnly: isLocalhostOrigin(origin)
  };
}

export function buildMemberInviteLink(inviteCode?: string, overrideBaseUrl?: string): string {
  const { baseUrl } = resolveShareableBaseUrl(overrideBaseUrl);
  if (!baseUrl) return '';
  if (!inviteCode) return baseUrl;
  return `${baseUrl}/?invite=${encodeURIComponent(inviteCode.trim().toUpperCase())}`;
}

export function buildMemberInviteMessage(
  businessName: string,
  inviteCode: string,
  overrideBaseUrl?: string
): string {
  const link = buildMemberInviteLink(inviteCode, overrideBaseUrl);
  return `Join the "${businessName}" FreshKeep Staff Inventory Workspace!\nOpen on your device: ${link}\nBusiness Staff Invite Code: ${inviteCode}`;
}
