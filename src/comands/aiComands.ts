import { shell } from "electron";
import { exec } from "child_process";
import { AIAction } from "../main.js";

type RegisteredCommand = {
  aliases: string[];
  action: "open_app" | "close_app" | "search";
  type?: "app" | "site";
  value?: string;
};

export const commands: RegisteredCommand[] = [
  {
    aliases: ["chrome", "google chrome", "navegador"],
    action: "open_app",
    type: "app",
    value: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
  },
  {
    aliases: ["youtube"],
    action: "open_app",
    type: "site",
    value: "https://www.youtube.com"
  },
  {
    aliases: ["github"],
    action: "open_app",
    type: "site",
    value: "https://github.com"
  },
  {
    aliases: ["chrome"],
    action: "close_app",
    value: "chrome"
  }
];


export function executeCommands(data: AIAction) {
    if (data.open_app) {
    const target = data.open_app.toLowerCase();

    if (target.startsWith("http://") || target.startsWith("https://")) {
      console.log("🌐 Abrindo URL direta:", target);
      shell.openExternal(target);
      return;
    }

    const command = commands.find(
        c => c.action === "open_app" && c.aliases.includes(target)
    );

    if (command) {
        if (command.type === "app" && command.value) {
        console.log("🌐 Abrindo app:", command.value);
        exec(`start "" "${command.value}"`);
        return;
        }

        if (command.type === "site" && command.value) {
        console.log("🌐 Abrindo site:", command.value);
        shell.openExternal(command.value);
        return;
        }
    }

    shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(target)}`);
    }

    if (data.close_app) {
    const target = data.close_app.toLowerCase();

    const command = commands.find(
        c => c.action === "close_app" && c.aliases.includes(target)
    );

    const processName = command?.value || target;

    console.log("❌ Fechando app:", processName);

    exec(`taskkill /IM ${processName}.exe /F`, (err) => {
        if (err) console.error("Erro ao fechar:", err);
    });
    }

    if (data.search) {
    const query = encodeURIComponent(data.search);

    console.log("🔎 Buscando:", data.search);
    shell.openExternal(`https://www.google.com/search?q=${query}`);
    }
}