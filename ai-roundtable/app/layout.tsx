import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI 원탁",
  description: "Claude와 Gemini를 한 방에 불러 과제를 함께 푸는 채팅",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
