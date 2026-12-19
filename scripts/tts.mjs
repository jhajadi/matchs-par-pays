// Génère la voix off des fichiers voix/*.txt avec Gemini TTS (clé : secret GEMINI_API_KEY).
// Pour chaque voix/NOM.txt sans voix/NOM.wav : appelle l'API et écrit NOM.wav.
// 1re ligne du .txt facultative : "VOIX: Puck" pour choisir la voix.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const KEY = process.env.GEMINI_API_KEY;
if (!KEY) { console.error("Secret GEMINI_API_KEY manquant"); process.exit(1); }
const MODELS = ["gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];

const files = (await readdir("voix")).filter(f => f.endsWith(".txt"));
for (const f of files) {
  const base = "voix/" + f.replace(/\.txt$/, "");
  if (existsSync(base + ".wav")) continue;
  let text = await readFile("voix/" + f, "utf8");
  let voice = "Puck";
  const m = text.match(/^VOIX:\s*(\S+)\s*\n/);
  if (m) { voice = m[1]; text = text.slice(m[0].length); }
  let audio = null;
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } }
        }
      })
    });
    const j = await r.json().catch(() => ({}));
    const data = j?.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData?.data;
    if (data) { audio = Buffer.from(data, "base64"); console.log(`${f} : voix ${voice}, modèle ${model}`); break; }
    console.warn(`${model} : ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  }
  if (!audio) { console.error("Échec pour " + f); process.exitCode = 1; continue; }
  await writeFile(base + ".pcm", audio); // PCM 16 bits, 24 kHz, mono
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", base + ".pcm", base + ".wav"]);
  execFileSync("rm", [base + ".pcm"]);
  console.log("écrit :", base + ".wav");
}
