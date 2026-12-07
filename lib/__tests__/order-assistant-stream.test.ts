import assert from "node:assert/strict";
import { test } from "node:test";
import { readOrderAssistantStream } from "../order-assistant-stream";

const encoder = new TextEncoder();

function fromChunks(...chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

test("assistant events survive split UTF-8 and CRLF boundaries", async () => {
  const delta = encoder.encode('event: delta\r\ndata: {"text":"Un peu de soleil 🍋"}\r\n\r\n');
  const split = delta.indexOf(0xf0) + 2;
  const done = encoder.encode('event: done\ndata: {"message":"Un peu de soleil 🍋","suggested_items":[]}\n\n');
  const text: string[] = [];
  const result = await readOrderAssistantStream(
    fromChunks(delta.slice(0, split), delta.slice(split, -1), delta.slice(-1), done),
    piece => text.push(piece),
  );
  assert.deepEqual(text, ["Un peu de soleil 🍋"]);
  assert.deepEqual(result, { message: "Un peu de soleil 🍋", suggested_items: [] });
});

test("partial assistant text cannot become a completed turn", async () => {
  const delta = encoder.encode('event: delta\ndata: {"text":"Une idée"}\n\n');
  const error = encoder.encode('event: error\ndata: {"code":"ai_error"}\n\n');
  await assert.rejects(readOrderAssistantStream(fromChunks(delta), () => {}), /Incomplete assistant response/);
  await assert.rejects(readOrderAssistantStream(fromChunks(delta, error), () => {}), /Assistant unavailable/);
});
