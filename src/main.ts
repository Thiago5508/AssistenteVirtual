import path from 'path';
import { fileURLToPath } from 'url';
import {app,BrowserWindow,globalShortcut,ipcMain,session,} from 'electron';
import { desktopCapturer } from "electron";
import {executeCommands } from "./comands/aiComands.js";
import WebSocket from "ws";
import { spawn, ChildProcessWithoutNullStreams} from "child_process";
import { WebSocketServer } from 'ws';


export type AIAction = {
  open_app: string | null;
  close_app: string | null;
  search: string | null;
  browser_action: {type: "CLICK" | "TYPE" | "SCROLL";selector?: string;text?: string;} | null;
  speak: string;
  emotion: "relaxed" | "happy" | "surprised" | "angry" | "sad" | "neutral";
  emotion_intensity:number;
  vision_screen: boolean,

};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let ws: WebSocket | null = null;
let whisperProcess: ChildProcessWithoutNullStreams | null = null;
let whisperStarting = false;
let screenLoopTimeout: NodeJS.Timeout | null = null;

// WINDOW
function getMainWindow(): BrowserWindow {
  if (!mainWindow) throw new Error("Main window não inicializada");
  return mainWindow;
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    x: 1130,
    y: 410,
    width: 400,
    height: 400,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    }
  });

  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  await mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.webContents.openDevTools({ mode: 'detach' });

  mainWindow.webContents.once('did-finish-load', () => {
    getMainWindow().webContents.send('window-ready');
  });
}

// -----------------------------
// WS → AI SERVER (NODE :3001)
// -----------------------------
function createWS() {
  if (ws) return;

  ws = new WebSocket("ws://localhost:3001");

  ws.on("open", () => {
    console.log("🟢 Conectado ao AI SERVER (3001)");
  });

  ws.on("message", (msg) => {
    try {
      const data = JSON.parse(msg.toString());

      // 🔥 proteção de tipo (resolve seu erro TS)
      const safeData: AIAction = {
        open_app: data.open_app ?? null,
        close_app: data.close_app ?? null,
        search: data.search ?? null,
        browser_action: data.browser_action ?? null,
        speak: data.speak ?? "",
        emotion: data.emotion ?? "neutral",
        emotion_intensity:data.emotion_intensity?? 0.5,
        vision_screen: data.vision_screen,
      };

      handleAIAction(safeData);

    } catch (err) {
      console.error("WS parse error:", err);
    }
  });

  ws.on("close", () => {
    ws = null;
    setTimeout(createWS, 2000);
  });
}



// CONFIG

const PYTHON_PATH = "D:/avatar-overlay/venv/Scripts/python.exe";
const TTS_SCRIPT = path.join(__dirname, "tts.py");
const WHISPER = path.join (__dirname, "whisper.py")


// STATE

let ttsProcess: ChildProcessWithoutNullStreams | null = null;
let streamBuffer = Buffer.alloc(0);
let currentSampleRate = 22050;
const ttsQueue: string[] = [];
let isSpeaking = false;


// AI ACTIONS
let actionCount = 0;
let lastUserPrompt = "";

// Extensao chrome

const extensionWSS = new WebSocketServer({ port: 3002 });
let extensionClient: WebSocket | null = null;
extensionWSS.on("connection", (ws) => {
  console.log("🌐 extensão conectou na 3002");

  extensionClient = ws;

  ws.on("message", (msg) => {
    try {
      const data = JSON.parse(msg.toString());
      console.log("📥 da extensão:", data);
    } catch (err) {
      console.error("❌ erro parse:", err);
    }
  });

ws.on("close", () => {
  console.log("❌ extensão desconectou");
  extensionClient = null;

  setTimeout(() => {
    console.log("🔁 tentando reconectar extensão...");
  }, 2000);
  });
});


function handleAIAction(data: AIAction) {
  startScreenLoop();
  console.log("ACTION COUNT:", actionCount);
  console.log("🤖 AI ACTION RECEBIDA:", data);

    if (data.vision_screen) {
    sendScreenVision(lastUserPrompt);
    return;
  }

  executeCommands(data);

  if (data.emotion) {
    getMainWindow().webContents.send("avatar:update", {
      expression: data.emotion
    });
  }

  if (data.speak) {
    enqueueTTS(data.speak);

    getMainWindow().webContents.send("avatar:update", {
      expression: data.emotion
    });
  }
if (data.browser_action && extensionClient) {
  extensionClient.send(JSON.stringify({
    type: "browser_action",
    payload: data.browser_action
  }));
}
}





// TTS QUEUE

function enqueueTTS(text: string) {
  const clean = sanitizeText(text);
  ttsQueue.push(clean);
  processQueue();
}

function processQueue() {
  if (isSpeaking) return;
  if (ttsQueue.length === 0) return;

  const text = ttsQueue.shift()!;

  isSpeaking = true;

  runTTS(text).catch(err => {
    console.error("❌ ERRO TTS:", err);
    isSpeaking = false;
    processQueue();
  });
}

// START PYTHON TTS

function startTTS() {
  if (ttsProcess) return;

  console.log("🚀 INICIANDO PYTHON TTS...");

  ttsProcess = spawn(PYTHON_PATH, [TTS_SCRIPT], {
    env: {
      ...process.env,
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8"
    }
  });

  ttsProcess.stdout.on("data", (chunk: Buffer) => {

    streamBuffer = Buffer.concat([streamBuffer, chunk]);

    while (streamBuffer.length >= 4) {
      const size = streamBuffer.readUInt32LE(0);

      
      if (size === 0) {

        streamBuffer = streamBuffer.slice(4);

        isSpeaking = false;

        processQueue();
        return;
      }

      if (size <= 0 || size > 10_000_000) {
        console.error("🚨 SIZE INVÁLIDO:", size);
        streamBuffer = Buffer.alloc(0);
        return;
      }

      if (streamBuffer.length < 4 + size) return;

      const packet = streamBuffer.slice(4, 4 + size);
      streamBuffer = streamBuffer.slice(4 + size);

      // =========================
      // META
      // =========================
      if (packet[0] === 123) { // '{'
        const text = packet.toString().trim();
        try {
          const meta = JSON.parse(text);

          if (meta.sample_rate) {
            currentSampleRate = meta.sample_rate;
          }

        } catch (e) {
          console.error("❌ ERRO META:", e);
          console.warn("⚠️ JSON inválido ignorado:", text);
        }
        continue;
      }

      getMainWindow().webContents.send("audio:play-float32", {
        buffer: packet,
        sampleRate: currentSampleRate
      });
    }
  });

  ttsProcess.stderr.on("data", (data) => {
    console.error("🐍 PYTHON STDERR:", data.toString());
  });

  ttsProcess.on("close", () => {
    console.log("🔴 PYTHON FECHOU");
    ttsProcess = null;
    setTimeout(startTTS, 1000);
  });
}

// =============================
// RUN TTS
// =============================
function runTTS(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!ttsProcess) startTTS();
    if (!ttsProcess) return reject("TTS não iniciado");

    try {
      streamBuffer = Buffer.alloc(0); // 🔥 reset por fala
      ttsProcess.stdin.write(text + "\n", "utf-8");
      resolve();
    } catch (err) {
      reject(err);
    }
  });
}

// =============================
// SANITIZER
// =============================
function sanitizeText(text: string) {
  return text
    .normalize("NFC")
    .replace(/\p{Extended_Pictographic}/gu, "")
}

function startWhisper(): Promise<void> {
  if (whisperProcess || whisperStarting) {
    console.log("🟡 Whisper já está iniciado ou iniciando");
    return Promise.resolve();
  }

  whisperStarting = true;

  return new Promise((resolve, reject) => {
    whisperProcess = spawn(PYTHON_PATH, [WHISPER], {
      env: {
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8"
      }
    });


    let started = false;

    const timeout = setTimeout(() => {
      if (!started && whisperProcess) {
        console.log("⏰ Timeout: matando Whisper...");
        whisperProcess.kill();
        whisperProcess = null;
        whisperStarting = false;
        reject("⏰ Whisper demorou demais pra iniciar");
      }
    }, 7000);

    whisperProcess.stdout.on("data", (data: Buffer) => {
      const text = data.toString();
      console.log("🐍 whisper:", text);

      if (!started && text.includes("READY")) {
        started = true;
        clearTimeout(timeout);
        whisperStarting = false;

        console.log("✅ Whisper pronto");
        resolve();
      }
    });

    whisperProcess.stderr.on("data", (data: Buffer) => {
      console.error("❌ whisper erro:", data.toString());
    });

    whisperProcess.on("error", (err) => {
      clearTimeout(timeout);
      whisperProcess = null;
      whisperStarting = false;
      reject(err);
    });

    whisperProcess.on("close", () => {
      console.log("🔴 Whisper caiu");
      whisperProcess = null;
      whisperStarting = false;

      setTimeout(() => {
        startWhisper().catch(console.error);
      }, 1000);
    });
  });
}

// -----------------------------
// IPC
// -----------------------------
ipcMain.on("avatar:update", (_, data) => {
  getMainWindow().webContents.send("avatar:update", data);
});

ipcMain.on("ai:prompt", (_, prompt: string) => {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      prompt,
      mode: "text"
    }));
  }
});

const uiState = {
  mouseBlocked: true,
};

function toggleMouse() {
  const win = getMainWindow();

  uiState.mouseBlocked = !uiState.mouseBlocked;

  win.setIgnoreMouseEvents(uiState.mouseBlocked);

  win.webContents.send("mouse-mode", uiState.mouseBlocked);

  console.log(
    uiState.mouseBlocked ? "🔒 bloqueado" : "🟢 interativo"
  );
}







async function captureScreenBase64(): Promise<string> {
    const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: {
    width: 1280,
    height: 720
  }
  });

  const screen = sources[0];

  return screen.thumbnail.toJPEG(75).toString("base64");
}


function getRandomInterval() {
  return Math.floor(Math.random() * (400000 - 350000 + 1)) + 350000;
}

async function sendScreen() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  const base64 = await captureScreenBase64();

    ws.send(JSON.stringify({
    mode: "screen",
    prompt: "observe a tela",
    image: `data:image/png;base64,${base64}`
  }));
}

async function sendScreenVision(prompt: string) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  const base64 = await captureScreenBase64();

  ws.send(JSON.stringify({
    mode: "vision",
    prompt,
    image: `data:image/jpeg;base64,${base64}`
  }));
}


function startScreenLoop() {
  if (screenLoopTimeout) {
    clearTimeout(screenLoopTimeout);
    screenLoopTimeout = null;
  }

  const delay = getRandomInterval();

  console.log(`📸 próxima captura em ${Math.floor(delay / 1000)}s`);

  screenLoopTimeout = setTimeout(async function loop() {
    try {
      await sendScreen();
    } catch (err) {
      console.error("❌ screen error:", err);
    }

    startScreenLoop(); // agenda o próximo ciclo
  }, delay);
}

// -----------------------------
// APP START
// -----------------------------
app.whenReady().then(async () => {

  session.defaultSession.setPermissionRequestHandler((_, permission, callback) => {
    if (permission === "media") {
      console.log("🔎 microfone liberado");
      callback(true);
    } else {
      callback(false);
    }
  });

  
  try {
    console.log("🧠 iniciando Whisper...");
    await startWhisper();   // 🔥 BLOQUEIA até ficar pronto

    console.log("🖥️ iniciando UI...");
    await createWindow();

    console.log("🌐 conectando WS...");
    createWS();
    runTTS("oi, oque vamos fazer hoje?")
    startScreenLoop()

  } catch (err) {
    console.error("💥 erro ao iniciar Whisper:", err);
    runTTS("oi, oque vamos fazer hoje?")
    startScreenLoop()

    // fallback: ainda abre a UI
    await createWindow();
    createWS();
  }

  globalShortcut.register("CommandOrControl+1", () => {
    toggleMouse();
  });

  globalShortcut.register("Control+2", () => {
      getMainWindow().webContents.send("toggle-volume-control");
    });
  
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});



