export const BACKEND_URL = (
  process.env.NEXT_PUBLIC_BACKEND_URL || "https://crm-jobz-backend.vercel.app"
).replace(/\/$/, "");

export function backendUrl(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${BACKEND_URL}${clean}`;
}
