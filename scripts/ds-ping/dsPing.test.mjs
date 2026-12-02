import * as NodeAssert from "node:assert/strict";
import * as NodeTest from "node:test";

import { run, sendToDs } from "./dsPing.mjs";

function captureWrites() {
  const writes = [];
  return { writes, write: (text) => writes.push(text) };
}

NodeTest.test("ds 回复 '1' 时 run 输出且仅输出一次 '0'", async () => {
  const { writes, write } = captureWrites();

  const result = await run({ send: async () => "1", write });

  NodeAssert.equal(result, "0");
  NodeAssert.deepEqual(writes, ["0"]);
});

NodeTest.test("sendToDs 裁剪 ' 1\\n' 后触发 run 输出 '0'", async () => {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: " 1\n" } }] }),
    };
  };
  const { writes, write } = captureWrites();

  const result = await run({
    send: (message) => sendToDs(message, { fetchImpl, apiKey: "test-key" }),
    write,
  });

  NodeAssert.equal(result, "0");
  NodeAssert.deepEqual(writes, ["0"]);
  NodeAssert.equal(requests.length, 1);
});

NodeTest.test("ds 回复 '2' 时 run 不输出 '0' 并返回 null", async () => {
  const { writes, write } = captureWrites();

  const result = await run({ send: async () => "2", write });

  NodeAssert.equal(result, null);
  NodeAssert.deepEqual(writes, []);
});

NodeTest.test("sendToDs 发送正确的 URL、方法、Authorization 头和 messages", async () => {
  let request;
  const fetchImpl = async (url, init) => {
    request = { url, init };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "1" } }] }),
    };
  };

  const content = await sendToDs("请只回复数字 1", {
    fetchImpl,
    apiKey: "test-key",
    baseUrl: "https://example.test/v1",
  });

  NodeAssert.equal(content, "1");
  NodeAssert.equal(request.url, "https://example.test/v1/chat/completions");
  NodeAssert.equal(request.init.method, "POST");
  NodeAssert.equal(request.init.headers.Authorization, "Bearer test-key");
  NodeAssert.deepEqual(JSON.parse(request.init.body), {
    model: "deepseek-chat",
    messages: [{ role: "user", content: "请只回复数字 1" }],
  });
});

NodeTest.test("sendToDs 在 HTTP 401 时抛出包含 401 的错误", async () => {
  await NodeAssert.rejects(
    sendToDs("hi", {
      apiKey: "test-key",
      fetchImpl: async () => ({ ok: false, status: 401 }),
    }),
    /401/,
  );
});
