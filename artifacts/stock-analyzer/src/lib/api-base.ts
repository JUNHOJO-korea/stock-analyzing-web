const explicitApiBase =
  typeof import.meta.env.VITE_API_BASE_URL === "string"
    ? import.meta.env.VITE_API_BASE_URL.trim().replace(/\/+$/, "")
    : "";

const appBase = import.meta.env.BASE_URL.replace(/\/$/, "");

export function getApiBaseUrl(): string | null {
  return explicitApiBase || appBase || null;
}

export function getApiUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}
