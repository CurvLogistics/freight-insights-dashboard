/**
 * Read a /api response as JSON. On `npm run dev` (Vite only) /api isn't running, so Vite sends back the
 * TypeScript source and res.json() fails with "Unexpected token 'i', "import { ..." — say what to do instead.
 */
export async function apiJson<T = unknown>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    if (/^\s*(import|export)\b/.test(text)) {
      throw new Error("The API isn't running. Start the app with `vercel dev` and open http://localhost:3000.");
    }
    throw new Error(`Unexpected response from ${new URL(res.url || '/', 'http://x').pathname} (status ${res.status})`);
  }
}
