import { readFileSync } from "node:fs";
const env = readFileSync(".env.local", "utf8");
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) process.env[m[1]] = m[2];
}
const { fetchSearchConsole, fetchGa4Realtime, fetchPageSpeed, googleCredentialsAvailable, pageSpeedKeyAvailable } = await import("./src/lib/google-api.ts");
console.log("creds", googleCredentialsAvailable(), pageSpeedKeyAvailable());
try { console.log("GSC", await fetchSearchConsole("https://gaarazh.ir", 7)); } catch(e){ console.error("GSC ERR", e); }
try { console.log("GA4", await fetchGa4Realtime("488992703")); } catch(e){ console.error("GA4 ERR", e); }
try { console.log("PSI", await fetchPageSpeed("https://gaarazh.ir", "mobile")); } catch(e){ console.error("PSI ERR", e); }
