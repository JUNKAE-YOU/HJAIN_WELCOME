import { handleChat } from "@/lib/chat-route";

// Vercel Hobby 요금제의 최댓값(초)
export const maxDuration = 300;

export const POST = (request: Request) => handleChat(request, "gemini");
