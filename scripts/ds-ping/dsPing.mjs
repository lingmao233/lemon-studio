import * as NodeURL from "node:url";

const DEFAULT_BASE_URL = "https://api.deepseek.com";

export async function sendToDs(
  message,
  {
    fetchImpl = globalThis.fetch,
    apiKey = process.env.DEEPSEEK_API_KEY,
    baseUrl = DEFAULT_BASE_URL,
  } = {},
) {
  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      messages: [{ role: "user", content: message }],
    }),
  });

  if (!response.ok) {
    throw new Error(`DeepSeek request failed with status ${response.status}`);
  }

  const data = await response.json();
  return String(data.choices[0].message.content).trim();
}

export async function run({
  send = sendToDs,
  write = (text) => process.stdout.write(`${text}\n`),
} = {}) {
  const reply = await send("请只回复数字 1");
  if (reply === "1") {
    write("0");
    return "0";
  }

  return null;
}

if (process.argv[1] && import.meta.url === NodeURL.pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
