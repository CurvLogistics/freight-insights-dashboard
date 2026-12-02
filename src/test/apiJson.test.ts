import { describe, it, expect } from 'vitest';
import { apiJson } from '@/lib/apiJson';

describe('apiJson', () => {
  it('parses a normal JSON response', async () => {
    await expect(apiJson(new Response('{"loads":[]}'))).resolves.toEqual({ loads: [] });
  });

  it('says to use vercel dev when /api returns source code (npm run dev)', async () => {
    await expect(apiJson(new Response("import { clerk } from './_lib/auth';"))).rejects.toThrow(/vercel dev/);
  });
});
