type Listener = (msg: any) => void;

let listeners: Listener[] = [];

// recebe da extensão
process.stdin.on("data", (data) => {
  try {
    const msg = JSON.parse(data.toString());

    listeners.forEach((l) => l(msg));

  } catch (err) {
    console.error("Erro ao ler stdin:", err);
  }
});

// envia pra extensão
export function sendToExtension(payload: any) {
  const json = JSON.stringify(payload);
  const length = Buffer.byteLength(json);

  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(length, 0);

  process.stdout.write(buffer);
  process.stdout.write(json);
}

// escutar mensagens da extensão
export function onExtensionMessage(fn: Listener) {
  listeners.push(fn);
}