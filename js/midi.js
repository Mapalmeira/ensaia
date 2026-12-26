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
  const listen = () => {
    const inputs = [...access.inputs.values()].filter((i) => i.state === "connected");
    for (const input of inputs) {
      input.onmidimessage = ({ data: [status, pitch, velocity] }) => {
        const kind = status & 0xf0;
        if (kind === NOTE_ON && velocity > 0) onNote(pitch, true);
        else if (kind === NOTE_OFF || kind === NOTE_ON) onNote(pitch, false);
      };
    }
    onInputs(inputs.map((i) => i.name || "MIDI device"));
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
