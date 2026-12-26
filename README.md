# Ensaia

**[Open the page](https://mapalmeira.github.io/ensaia/)**

Ensaia is a web page for practising piano scores on a digital piano connected by USB. It opens a MusicXML file (`.musicxml`, `.xml` or `.mxl`) and shows the music as a continuous strip that slides under a fixed line. The piano reports each key pressed through MIDI, the standard protocol of electronic instruments, so the page can compare what is played with what is written. The score is never uploaded.

## Practising

A keyboard at the bottom of the page shows which keys to press, in plain blue for the right hand and striped orange for the left. When the score contains fingerings, each key also shows the finger to use; [Dedilha](https://mapalmeira.github.io/dedilha-web/) can suggest them for a score that has none.

The page opens in **Play through**, which runs the piece from start to finish and marks the notes played and missed. Since a difficult passage needs repetition rather than a full run, **Train** divides the piece into sections of a few bars and practises each one in two phases. The music first waits at every note until the right keys are pressed. The section is then repeated in time, and practice moves on only if the errors stay within a chosen limit; otherwise, the section starts again.

Either mode can be made easier by lowering the speed or by practising one hand at a time. Dragging the music moves to another place, the space bar starts and pauses, and the left and right arrow keys move between sections.

## Requirements

The page needs a browser with access to MIDI, such as a current version of Firefox, Chrome or Edge. On Android, Chrome can reach the piano through a USB adapter, whereas browsers on iPhone and iPad do not offer this access. The page itself is silent, because the sound comes from the piano.

## Running it locally

```bash
python3 -m http.server 8000
```

The page is then at <http://localhost:8000>. Opening `index.html` directly from the disk does not work, and other devices need HTTPS, since browsers allow MIDI only there and on `localhost`.

## Licence

Copyright © 2026 Matheus Palmeira Leite Rocha. The code is released under the GNU Affero General Public License, version 3; see [LICENSE](LICENSE).

The directory `vendor/verovio` contains an unmodified copy of Verovio 6.5.0, which is released under the [GNU Lesser General Public License, version 3](vendor/verovio/COPYING.LESSER). Its source code is available at [rism-digital/verovio](https://github.com/rism-digital/verovio/tree/version-6.5.0).
