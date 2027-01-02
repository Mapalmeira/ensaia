// Listens to every MIDI input of the computer, such as a digital piano connected by USB.

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;

/** Asks the browser for access. onNote(pitch, isDown) follows the keys, and onInputs(names) the connected devices. */
export async function connectMidi({ onNote, onInputs }) {
  if (!isSecureContext) throw new Error("Browsers allow MIDI only on pages opened through HTTPS or localhost.");
  if (!navigator.requestMIDIAccess) {
    throw new Error("This browser cannot reach MIDI devices. Use Firefox, Chrome or Edge on a computer, or Chrome on Android.");
  }
  let access;
  try {
    access = await navigator.requestMIDIAccess();
  } catch {
    throw new Error("The browser denied access to MIDI devices. Allow it in the site's permissions and try again.");
  }
  const heldByInput = new Map(); // input -> channel and pitch -> pitch
  const heldCounts = new Map(); // pitch -> number of input channels holding it
  const release = (pitch) => {
    const count = heldCounts.get(pitch);
    if (count > 1) heldCounts.set(pitch, count - 1);
    else {
      heldCounts.delete(pitch);
      onNote(pitch, false);
    }
  };
  const listen = () => {
    const inputs = new Set([...access.inputs.values()].filter((input) => input.state === "connected"));
    for (const [input, held] of heldByInput) {
      if (inputs.has(input)) continue;
      input.onmidimessage = null;
      heldByInput.delete(input);
      for (const pitch of held.values()) release(pitch);
    }
    for (const input of inputs) {
      if (heldByInput.has(input)) continue;
      const held = new Map();
      heldByInput.set(input, held);
      input.onmidimessage = ({ data: [status, pitch, velocity] }) => {
        const kind = status & 0xf0;
        const key = `${status & 0x0f}:${pitch}`;
        if (kind === NOTE_ON && velocity > 0) {
          if (!held.has(key)) {
            held.set(key, pitch);
            heldCounts.set(pitch, (heldCounts.get(pitch) ?? 0) + 1);
          }
          onNote(pitch, true);
        } else if ((kind === NOTE_OFF || kind === NOTE_ON) && held.delete(key)) {
          release(pitch);
        }
      };
    }
    onInputs([...inputs].map((i) => i.name || "MIDI device"));
  };
  access.onstatechange = listen;
  listen();
}

/** Whether the user already allowed MIDI, so that the page can connect without asking. */
export async function midiAllowed() {
  try {
    return (await navigator.permissions.query({ name: "midi" })).state === "granted";
  } catch {
    return false; // the browser does not report this permission
  }
}
