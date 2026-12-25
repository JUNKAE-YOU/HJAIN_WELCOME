import { handleChat } from "@/lib/chat-route";

export const maxDuration = 800;

export const POST = (request: Request) => handleChat(request, "claude");
