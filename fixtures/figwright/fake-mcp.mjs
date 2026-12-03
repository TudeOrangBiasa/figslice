import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

function reply(payload) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...payload })}\n`);
}

rl.on("line", (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (message.method === "initialize") {
    reply({
      id: message.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "fake-figwright", version: "0.0.0" }
      }
    });
    return;
  }
  if (message.method === "notifications/initialized") return;
  if (message.method === "tools/list") {
    reply({
      id: message.id,
      result: {
        tools: [
          { name: "ping", description: "Ping the Figwright plugin", inputSchema: { type: "object", properties: {} } },
          { name: "create_frame", description: "Create a frame", inputSchema: { type: "object", properties: {} } }
        ]
      }
    });
    return;
  }
  if (message.method === "tools/call") {
    const name = message.params?.name;
    if (name === "ping") {
      reply({ id: message.id, result: { content: [{ type: "text", text: "pong" }] } });
      return;
    }
    if (name === "create_frame") {
      const args = message.params?.arguments ?? {};
      reply({
        id: message.id,
        result: {
          content: [{ type: "text", text: JSON.stringify(args) }],
          structuredContent: args
        }
      });
      return;
    }
    reply({ id: message.id, result: { content: [{ type: "text", text: `unknown tool ${name}` }], isError: true } });
    return;
  }
  reply({ id: message.id, error: { message: `unknown method ${message.method}` } });
});
