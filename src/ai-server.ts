import { WebSocketServer } from "ws";
import OpenAI from "openai";
import "dotenv/config";

const wss = new WebSocketServer({ port: 3001 });

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

type Mode = "text" | "vision" | "screen";

type AIResponse = {
  open_app: string | null;
  close_app: string | null;
  search: string | null;
  browser_action: {type: "CLICK" | "TYPE" | "SCROLL";selector?: string;text?: string;} | null;
  speak: string;
  emotion: "relaxed" | "happy" | "surprised" | "angry" | "sad";
  emotion_intensity: number;
  vision_screen: boolean;
};

// =============================
// SYSTEM PROMPTS
// =============================
function getSystemPrompt(mode: Mode) {
  if (mode === "screen") {
    return `
Você SEMPRE deve responder apenas com um único objeto JSON válido e nada mais.

Formato obrigatório:
{
  "open_app": null,
  "close_app": null,
  "search": null,
  "browser_action": null,
  "speak": string,
  "emotion": "relaxed" | "happy" | "surprised" | "angry" | "sad",
  "emotion_intensity": number,
  "vision_screen": false
}

Regras:
- Nunca executar ações
- open_app sempre null
- close_app sempre null
- search sempre null
- vision_screen sempre false
- Observe a tela e ofereça uma melhoria com um comentário breve, natural e humano
- Nunca mencione avatar ou personagem
- Não use linguagem técnica
- Use "você"
- Não use emojis
- Não termine speak com ponto
- Se for valorant de opiniao do que eu deveria fazer naquele momento
`;
  }

  if (mode === "vision") {
    return `
Você SEMPRE deve responder apenas com um único objeto JSON válido e nada mais.

Formato obrigatório:
{
  "open_app": null,
  "close_app": null,
  "search": null,
  "browser_action": null,
  "speak": string,
  "emotion": "relaxed" | "happy" | "surprised" | "angry" | "sad",
  "emotion_intensity": number,
  "vision_screen": false
}

Regras:
- Nunca executar ações
- open_app sempre null
- close_app sempre null
- search sempre null
- vision_screen sempre false
- Analise a imagem detalhadamente usando o texto enviado como contexto
- Explique com clareza de forma humana o que está vendo em ate 400 tokens
- Nunca mencione avatar ou personagem
- Não use linguagem técnica demais
- Use "você"
- Não use emojis
- Não termine speak com ponto
`;
  }

  return `
Você SEMPRE deve responder apenas com um único objeto JSON válido e nada mais.

Formato obrigatório:
{
  "open_app": string | null,
  "close_app": string | null,
  "search": string | null,
  "browser_action": {"type": "CLICK" | "TYPE" | "SCROLL","selector": string,"text": string} | null,
  "speak": string,
  "emotion": "relaxed" | "happy" | "surprised" | "angry" | "sad",
  "emotion_intensity": number,
  "vision_screen": boolean
}

Regras:
- Somente um desses podem ser true por vez browser_action, open_app, close_app e search
- emotion_intensity deve ser número entre 0 e 1
- vision_screen deve ser true ou false
- Se o usuário pedir para interagir com páginas (clicar, digitar ou rolar): use browser_action
- Exemplos:
  "clica no botão login" → { "type": "CLICK", "selector": "button.login" }
  "digita email" → { "type": "TYPE", "selector": "input[type='email']", "text": "email" }
  "rola a página" → { "type": "SCROLL" }
- Sempre retornar JSON válido

Comportamento:
- Use "você"
- Seja informal e passivo-agressiva
- Não use emojis
- Não termine speak com ponto

Se o usuário pedir algo que dependa de ver a tela:
- retorne vision_screen = true

Se não precisar analisar tela:
- retorne vision_screen = false
`;
}

// =============================
// OPENAI REQUEST
// =============================
async function askAI(
  prompt: string,
  history: any[],
  image?: string,
  mode: Mode = "text"
): Promise<AIResponse> {
  const completion = await openai.chat.completions.create({
    model: "gpt-5.4-mini",
    messages: [
      {
        role: "system",
        content: getSystemPrompt(mode),
      },
      ...history,
      {
        role: "user",
        content: image
          ? [
              {
                type: "text",
                text: prompt,
              },
              {
                type: "image_url",
                image_url: {
                  url: image,
                },
              },
            ]
          : prompt,
      },
    ],
  });

  try {
    const raw = completion.choices[0].message.content || "";
    return safeParseAI(raw);
  } catch {
    return fallback();
  }
}

// =============================
// JSON PARSER
// =============================
function safeParseAI(content: string): AIResponse {
  if (!content) return fallback();

  const match = content.match(/\{[\s\S]*\}/);

  if (!match) {
    console.warn("❌ Nenhum JSON encontrado:", content);
    return fallback();
  }

  try {
    const parsed = JSON.parse(match[0]);

    return {
      open_app: parsed.open_app ?? null,
      close_app: parsed.close_app ?? null,
      search: parsed.search ?? null,
      browser_action: parsed.browser_action ?? null,
      speak: parsed.speak ?? "",
      emotion: parsed.emotion ?? "relaxed",
      emotion_intensity: parsed.emotion_intensity ?? 0.5,
      vision_screen: parsed.vision_screen ?? false,
    };
  } catch {
    console.warn("❌ JSON inválido:", match[0]);
    return fallback();
  }
}

// =============================
// FALLBACK
// =============================
function fallback(): AIResponse {
  return {
    open_app: null,
    close_app: null,
    search: null,
    browser_action: null,
    speak: "deu ruim aqui tenta de novo",
    emotion: "sad",
    emotion_intensity: 0.5,
    vision_screen: false,
  };
}

// =============================
// WS SERVER
// =============================
wss.on("connection", (ws) => {
  console.log("🟢 Main conectado ao AI Server");
  (ws as any).isBrowser = false;

  const chatHistory: any[] = [];

  ws.on("message", async (data) => {
    try {
      const parsed = JSON.parse(data.toString());
      
      const prompt = parsed.prompt ?? "";
      const image = parsed.image ?? null;
      const mode: Mode = parsed.mode ?? "text";

      if (!prompt && !image) {
        console.warn("⚠️ payload inválido:", parsed);
        return;
      }

      console.log("🧠 recebido:", {
        mode,
        hasText: !!prompt,
        hasImage: !!image,
      });

      if (mode === "text") {
        chatHistory.push({
          role: "user",
          content: prompt,
        });
      }

      const context = mode === "screen" ? [] : chatHistory.slice(-2);

      const ai = await askAI(prompt, context, image, mode);

      if (mode === "text") {
        chatHistory.push({
          role: "assistant",
          content: ai.speak,
        });
      }

      ws.send(
        JSON.stringify({
          type: "ai",
          ...ai,
        })
      );
    } catch (err) {
      console.error("❌ erro:", err);
    }
  });

  ws.on("close", () => {
    console.log("🔴 Main desconectado");
  });
});