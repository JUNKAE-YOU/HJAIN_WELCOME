import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 개발 서버로 매일 쓰는 앱이라 화면 구석의 Next.js 버튼과 자동 생성 파일(AGENTS.md)을 끈다.
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // 상위 폴더의 다른 프로젝트를 루트로 오인하지 않도록 고정
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
