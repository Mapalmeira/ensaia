// Tests how MIDI notes are released when inputs disconnect.
import assert from "node:assert/strict";
import { test } from "node:test";
import { connectMidi } from "../js/midi.js";

function setGlobal(t, name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  });
}

async function connect(t) {
  const first = { name: "First piano", state: "connected" };
  const second = { name: "Second piano", state: "connected" };
  const access = { inputs: new Map([["first", first], ["second", second]]) };
  setGlobal(t, "isSecureContext", true);
  setGlobal(t, "navigator", { requestMIDIAccess: async () => access });
  const down = new Set();
  await connectMidi({
    onNote: (pitch, isDown) => isDown ? down.add(pitch) : down.delete(pitch),
    onInputs: () => {},
  });
  const disconnect = (input) => {
    input.state = "disconnected";
    access.onstatechange();
  };
  return { first, second, down, disconnect };
}

test("disconnecting one piano releases the notes it held", async (t) => {
  const { first, second, down, disconnect } = await connect(t);
  first.onmidimessage({ data: [0x90, 60, 80] });
  second.onmidimessage({ data: [0x90, 64, 80] });

  disconnect(first);
  assert.deepEqual([...down], [64]);
});

test("a pitch stays down if another piano still holds it", async (t) => {
  const { first, second, down, disconnect } = await connect(t);
  first.onmidimessage({ data: [0x90, 60, 80] });
  second.onmidimessage({ data: [0x90, 60, 80] });

  disconnect(first);
  assert.equal(down.has(60), true);
});
