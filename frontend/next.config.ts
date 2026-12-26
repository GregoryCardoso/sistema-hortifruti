import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { idDoCodigo } from './scripts/id-do-codigo.mjs';

const API = 'http://127.0.0.1:3001';

export default function nextConfig(phase: string): NextConfig {
  const base: NextConfig = {
    trailingSlash: true,
    images: { unoptimized: true },
    reactStrictMode: true,
    // O Next não deve criar arquivos de instrução para agentes na pasta do front.
    agentRules: false,
    experimental: { agentUpgrade: false },
    // Há mais de um package-lock no projeto. Sem isto, o Next pode escolher a raiz errada.
    turbopack: { root: import.meta.dirname },
  };

  if (phase === PHASE_DEVELOPMENT_SERVER) {
    return {
      ...base,
      // Sem isto, a API passaria por um redirecionamento para o endereço com barra no fim.
      skipTrailingSlashRedirect: true,
      rewrites: async () => [{ source: '/api/:path*', destination: `${API}/api/:path*` }],
    };
  }

  return { ...base, output: 'export', generateBuildId: () => idDoCodigo() };
}
