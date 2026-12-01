import { createServer, type Server } from "node:http";

/**
 * A stand-in for the Gemini API during end-to-end tests (GEMINI_API_BASE points here), so tests never call
 * Google. It answers every generateContent call with one fixed "understood" registration that contains a guess.
 */
export const GEMINI_MOCK_PORT = 3299;

export const MOCK_VOICE_ANSWER = {
  heard: "Sunita ji aayi hain, battis ki hongi, number 98111 33344, dobara aayi hain, save karo",
  fullName: "Sunita Verma",
  age: "32",
  gender: "FEMALE",
  mobile: "9811133344",
  visitType: "REPEAT",
  saveRequested: true,
  assumptions: [{ field: "gender", said: "aayi hain", understood: "FEMALE" }],
};

export function startGeminiMock(): Promise<Server> {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.method !== "POST" || !req.url?.includes(":generateContent")) {
        res.statusCode = 404;
        return res.end("{}");
      }
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(MOCK_VOICE_ANSWER) }] } }] }));
    });
  });
  return new Promise((resolve) => server.listen(GEMINI_MOCK_PORT, "127.0.0.1", () => resolve(server)));
}
